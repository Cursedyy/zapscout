-- Preparada, não aplicada. Aplicar inteira pelo editor SQL do Lovable depois de conferir o backup.
-- Depende de mimo-credito-etapas.sql. Idempotente.
--
-- Aprovadores em vigor (21/12/2026: a análise ficava "Aguardando Vanessa", que saiu da empresa, e
-- ninguém mais podia decidir a etapa). A cópia do fluxo gravada na análise continua imutável; quando o
-- fluxo atual tem o mesmo número de etapas, os aprovadores de cada etapa são os do fluxo atual. Assim,
-- trocar a pessoa em "Etapas de aprovação" vale também para as análises em andamento. Com outro
-- número de etapas vale a cópia, porque as decisões já dadas apontam para o número da etapa.
-- O painel mostra os mesmos aprovadores (comAprovadoresVigentes).

CREATE OR REPLACE FUNCTION public.mimo_credito_decidir_etapa(
  _empresa uuid, _ator uuid, _id uuid, _versao integer, _etapa integer, _resultado text, _limite bigint, _condicao text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  papel_ator text;
  analise public.mimo_analises_credito%ROWTYPE;
  total integer;
  atual integer := NULL;
  i integer;
  ultimo text;
  geral text;
  vigentes jsonb;
BEGIN
  papel_ator := public.mimo_credito_papel_ator(_empresa, _ator,
    ARRAY['administrador', 'gestor', 'administrativo']::public.empresa_papel[]);
  IF _resultado NOT IN ('aprovado', 'aprovado_com_condicao', 'negado') THEN RAISE EXCEPTION 'DECISAO_INVALIDA'; END IF;
  IF _resultado = 'aprovado_com_condicao' AND nullif(btrim(_condicao), '') IS NULL THEN RAISE EXCEPTION 'DECISAO_INVALIDA'; END IF;
  SELECT * INTO analise FROM public.mimo_analises_credito WHERE id = _id AND empresa_id = _empresa FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ANALISE_INEXISTENTE'; END IF;
  IF analise.etapas IS NULL THEN RAISE EXCEPTION 'SEM_ETAPAS'; END IF;
  IF analise.versao <> _versao THEN RAISE EXCEPTION 'CONFLITO_VERSAO' USING ERRCODE = '40001'; END IF;
  IF EXISTS (SELECT 1 FROM public.mimo_analises_credito_eventos WHERE analise_id = _id AND tipo = 'anulacao') THEN
    RAISE EXCEPTION 'ANALISE_ANULADA';
  END IF;
  total := jsonb_array_length(analise.etapas);
  IF _etapa IS NULL OR _etapa < 1 OR _etapa > total THEN RAISE EXCEPTION 'ETAPA_INVALIDA'; END IF;
  -- Aprovadores em vigor: os do fluxo atual quando ele tem o mesmo número de etapas; senão os da cópia.
  SELECT f.etapas -> (_etapa - 1) -> 'aprovadores' INTO vigentes FROM public.mimo_credito_fluxo f
  WHERE f.empresa_id = _empresa AND jsonb_array_length(f.etapas) = total;
  IF vigentes IS NULL THEN
    SELECT coalesce(jsonb_agg(a.value ->> 'id'), '[]'::jsonb) INTO vigentes
    FROM jsonb_array_elements(analise.etapas -> (_etapa - 1) -> 'aprovadores') a;
  END IF;
  IF NOT vigentes ? _ator::text THEN
    RAISE EXCEPTION 'NAO_E_APROVADOR' USING ERRCODE = '42501';
  END IF;
  FOR i IN 1..total LOOP
    SELECT e.etapa_resultado INTO ultimo FROM public.mimo_analises_credito_eventos e
    WHERE e.analise_id = _id AND e.etapa = i ORDER BY e.versao DESC LIMIT 1;
    IF ultimo IS NULL OR ultimo = 'negado' THEN atual := i; EXIT; END IF;
  END LOOP;
  -- Todas aprovadas: só a última etapa pode rever a decisão (ex.: mudar o limite).
  IF atual IS NULL THEN atual := total; END IF;
  IF atual <> _etapa THEN RAISE EXCEPTION 'ETAPA_FORA_DE_ORDEM'; END IF;
  geral := CASE WHEN _resultado = 'negado' THEN 'negado'
    WHEN _etapa = total THEN _resultado ELSE 'aguardando_decisao' END;
  IF _limite IS NOT NULL AND geral NOT IN ('aprovado', 'aprovado_com_condicao') THEN RAISE EXCEPTION 'LIMITE_SO_NA_ULTIMA'; END IF;
  UPDATE public.mimo_analises_credito SET versao = versao + 1 WHERE id = _id;
  INSERT INTO public.mimo_analises_credito_eventos (empresa_id, analise_id, versao, tipo, decisao, limite_centavos,
    condicao, ator_id, ator_nome, ator_papel, etapa, etapa_resultado)
  VALUES (_empresa, _id, _versao + 1, 'decisao', geral, _limite, nullif(btrim(_condicao), ''), _ator,
    public.mimo_credito_nome_ator(_ator), papel_ator, _etapa, _resultado);
  RETURN jsonb_build_object('id', _id, 'versao', _versao + 1, 'decisao', geral);
END $$;
REVOKE ALL ON FUNCTION public.mimo_credito_decidir_etapa(uuid, uuid, uuid, integer, integer, text, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_credito_decidir_etapa(uuid, uuid, uuid, integer, integer, text, bigint, text)
  TO service_role;

NOTIFY pgrst, 'reload schema';
