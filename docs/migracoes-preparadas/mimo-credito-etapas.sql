-- Preparada, não aplicada. Aplicar inteira pelo editor SQL do Lovable depois de conferir o backup.
-- O painel funciona antes dela: sem a coluna etapas, a análise segue com a decisão única da 0077.
-- Idempotente: pode rodar de novo sem efeito colateral.
--
-- Etapas de aprovação da análise de crédito (pedido do comercial em 04/12/2026: ver em que etapa a
-- análise está parada e quem aprova cada etapa, ex.: Administrativo = Vanessa -> Diretoria = Caroline).
--
-- * mimo_credito_fluxo: a sequência de etapas da empresa, cada uma com 1 a 5 aprovadores (pessoas),
--   definida só por administrador/gestor (RPC mimo_credito_fluxo_salvar, versão otimista).
-- * Cada análise registrada com o fluxo ativo guarda uma cópia dele (mimo_analises_credito.etapas):
--   mudar o fluxo depois não muda análises em andamento.
-- * Cada etapa é decidida por um aprovador dela (mimo_credito_decidir_etapa), na ordem: só a etapa
--   atual (a primeira ainda não aprovada) recebe decisão. A decisão geral da análise (view
--   mimo_analises_credito_situacao) fica "aguardando" até a última etapa aprovar; "negado" em
--   qualquer etapa nega a análise (a mesma etapa pode decidir de novo).
-- * Sem fluxo configurado (ou em análises antigas) tudo funciona como antes (decisão única).
-- Tudo continua append-only: decisões de etapa são novos eventos, nada é editado nem apagado.

CREATE TABLE IF NOT EXISTS public.mimo_credito_fluxo (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas(id),
  etapas jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(etapas) = 'array' AND jsonb_array_length(etapas) <= 5),
  versao integer NOT NULL DEFAULT 1 CHECK (versao >= 1),
  atualizado_por uuid NOT NULL,
  atualizado_por_nome text NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.mimo_credito_fluxo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_credito_fluxo FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_credito_fluxo TO authenticated, service_role;
DROP POLICY IF EXISTS mimo_credito_fluxo_leitura ON public.mimo_credito_fluxo;
CREATE POLICY mimo_credito_fluxo_leitura ON public.mimo_credito_fluxo FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()),
    ARRAY['administrador', 'gestor', 'administrativo', 'vendedor']::public.empresa_papel[]));

-- Cópia do fluxo no registro: [{"nome": "...", "aprovadores": [{"id": uuid, "nome": "..."}]}]. Null = sem etapas.
ALTER TABLE public.mimo_analises_credito ADD COLUMN IF NOT EXISTS etapas jsonb
  CHECK (etapas IS NULL OR (jsonb_typeof(etapas) = 'array' AND jsonb_array_length(etapas) BETWEEN 1 AND 5));

-- Decisão de etapa: número da etapa (1..5) e o resultado dela. A coluna decisao segue sendo a geral.
ALTER TABLE public.mimo_analises_credito_eventos ADD COLUMN IF NOT EXISTS etapa smallint
  CHECK (etapa IS NULL OR etapa BETWEEN 1 AND 5);
ALTER TABLE public.mimo_analises_credito_eventos ADD COLUMN IF NOT EXISTS etapa_resultado text
  CHECK (etapa_resultado IS NULL OR etapa_resultado IN ('aprovado', 'aprovado_com_condicao', 'negado'));
ALTER TABLE public.mimo_analises_credito_eventos DROP CONSTRAINT IF EXISTS mimo_analises_credito_eventos_etapa_coerente;
ALTER TABLE public.mimo_analises_credito_eventos ADD CONSTRAINT mimo_analises_credito_eventos_etapa_coerente CHECK (
  (etapa IS NULL AND etapa_resultado IS NULL)
  OR (tipo = 'decisao' AND etapa IS NOT NULL AND etapa_resultado IS NOT NULL
    AND (etapa_resultado <> 'aprovado_com_condicao' OR condicao IS NOT NULL)));

-- Fluxo da empresa: lista de {nome, aprovadores[]}; lista vazia desliga as etapas.
CREATE OR REPLACE FUNCTION public.mimo_credito_fluxo_salvar(
  _empresa uuid, _ator uuid, _versao integer, _etapas jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  atual public.mimo_credito_fluxo%ROWTYPE;
  etapa jsonb;
  nome_etapa text;
  ids uuid[];
  normalizadas jsonb := '[]'::jsonb;
  nomes text[] := ARRAY[]::text[];
BEGIN
  PERFORM public.mimo_credito_papel_ator(_empresa, _ator, ARRAY['administrador', 'gestor']::public.empresa_papel[]);
  IF _etapas IS NULL OR jsonb_typeof(_etapas) <> 'array' OR jsonb_array_length(_etapas) > 5 THEN
    RAISE EXCEPTION 'FLUXO_INVALIDO';
  END IF;
  FOR etapa IN SELECT value FROM jsonb_array_elements(_etapas) LOOP
    nome_etapa := btrim(COALESCE(etapa ->> 'nome', ''));
    IF length(nome_etapa) NOT BETWEEN 2 AND 40 OR lower(nome_etapa) = ANY (nomes) THEN
      RAISE EXCEPTION 'FLUXO_INVALIDO';
    END IF;
    nomes := nomes || lower(nome_etapa);
    IF jsonb_typeof(etapa -> 'aprovadores') <> 'array' THEN RAISE EXCEPTION 'FLUXO_INVALIDO'; END IF;
    SELECT array_agg(DISTINCT t.v::uuid) INTO ids FROM jsonb_array_elements_text(etapa -> 'aprovadores') AS t(v);
    IF ids IS NULL OR cardinality(ids) NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'FLUXO_INVALIDO'; END IF;
    -- Aprovador precisa poder decidir crédito: membro ativo administrador, gestor ou administrativo.
    IF EXISTS (SELECT 1 FROM unnest(ids) i WHERE NOT public.tem_papel_empresa(_empresa, i,
        ARRAY['administrador', 'gestor', 'administrativo']::public.empresa_papel[])) THEN
      RAISE EXCEPTION 'APROVADOR_INVALIDO';
    END IF;
    normalizadas := normalizadas || jsonb_build_array(jsonb_build_object('nome', nome_etapa, 'aprovadores', to_jsonb(ids)));
  END LOOP;
  SELECT * INTO atual FROM public.mimo_credito_fluxo WHERE empresa_id = _empresa FOR UPDATE;
  IF FOUND THEN
    IF atual.versao <> _versao THEN RAISE EXCEPTION 'CONFLITO_VERSAO' USING ERRCODE = '40001'; END IF;
    UPDATE public.mimo_credito_fluxo SET etapas = normalizadas, versao = versao + 1, atualizado_por = _ator,
      atualizado_por_nome = public.mimo_credito_nome_ator(_ator), atualizado_em = clock_timestamp()
    WHERE empresa_id = _empresa;
    RETURN jsonb_build_object('versao', atual.versao + 1);
  END IF;
  IF _versao <> 0 THEN RAISE EXCEPTION 'CONFLITO_VERSAO' USING ERRCODE = '40001'; END IF;
  INSERT INTO public.mimo_credito_fluxo (empresa_id, etapas, atualizado_por, atualizado_por_nome)
  VALUES (_empresa, normalizadas, _ator, public.mimo_credito_nome_ator(_ator));
  RETURN jsonb_build_object('versao', 1);
END $$;
REVOKE ALL ON FUNCTION public.mimo_credito_fluxo_salvar(uuid, uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_credito_fluxo_salvar(uuid, uuid, integer, jsonb) TO service_role;

-- Cópia do fluxo vigente, com os nomes dos aprovadores, para gravar na análise. Null = sem etapas.
CREATE OR REPLACE FUNCTION public.mimo_credito_fluxo_copia(_empresa uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN f.etapas IS NULL OR jsonb_array_length(f.etapas) = 0 THEN NULL ELSE (
    SELECT jsonb_agg(jsonb_build_object('nome', e.value ->> 'nome', 'aprovadores', (
      SELECT jsonb_agg(jsonb_build_object('id', a.value, 'nome', public.mimo_credito_nome_ator(a.value::uuid)) ORDER BY a.ordinality)
      FROM jsonb_array_elements_text(e.value -> 'aprovadores') WITH ORDINALITY a
    )) ORDER BY e.ordinality)
    FROM jsonb_array_elements(f.etapas) WITH ORDINALITY e
  ) END
  FROM (SELECT (SELECT etapas FROM public.mimo_credito_fluxo WHERE empresa_id = _empresa) AS etapas) f
$$;
REVOKE ALL ON FUNCTION public.mimo_credito_fluxo_copia(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_credito_fluxo_copia(uuid) TO service_role;

-- Registro: igual ao da 0077, mas com fluxo ativo a análise nasce "aguardando" e guarda a cópia das etapas.
CREATE OR REPLACE FUNCTION public.mimo_credito_registrar(
  _empresa uuid, _ator uuid, _id uuid, _documento text, _cliente_nome text, _arquivo_nome text,
  _mime text, _tamanho integer, _observacao text, _decisao text, _limite bigint, _condicao text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  papel_ator text;
  caminho text;
  tamanho_real bigint;
  nome_ator text;
  decisao_final text := COALESCE(_decisao, 'aguardando_decisao');
  copia jsonb;
BEGIN
  papel_ator := public.mimo_credito_papel_ator(_empresa, _ator,
    ARRAY['administrador', 'gestor', 'administrativo', 'vendedor']::public.empresa_papel[]);
  IF papel_ator = 'vendedor' AND (decisao_final <> 'aguardando_decisao' OR _limite IS NOT NULL OR _condicao IS NOT NULL) THEN
    RAISE EXCEPTION 'DECISAO_NAO_PERMITIDA' USING ERRCODE = '42501';
  END IF;
  copia := public.mimo_credito_fluxo_copia(_empresa);
  IF copia IS NOT NULL AND (decisao_final <> 'aguardando_decisao' OR _limite IS NOT NULL OR _condicao IS NOT NULL) THEN
    RAISE EXCEPTION 'DECISAO_POR_ETAPAS';
  END IF;
  IF NOT public.mimo_documento_valido(_documento) THEN RAISE EXCEPTION 'DOCUMENTO_INVALIDO'; END IF;
  IF _mime NOT IN ('application/pdf', 'image/jpeg', 'image/png') THEN RAISE EXCEPTION 'ARQUIVO_INVALIDO'; END IF;
  caminho := _empresa::text || '/' || _documento || '/' || _id::text
    || CASE _mime WHEN 'application/pdf' THEN '.pdf' WHEN 'image/png' THEN '.png' ELSE '.jpg' END;
  SELECT (o.metadata ->> 'size')::bigint INTO tamanho_real
  FROM storage.objects o WHERE o.bucket_id = 'mimo-analise-credito' AND o.name = caminho;
  IF NOT FOUND OR (tamanho_real IS NOT NULL AND tamanho_real <> _tamanho) THEN
    RAISE EXCEPTION 'ARQUIVO_INVALIDO';
  END IF;
  nome_ator := public.mimo_credito_nome_ator(_ator);
  INSERT INTO public.mimo_analises_credito (id, empresa_id, documento, cliente_nome, arquivo_path, arquivo_nome,
    arquivo_mime, arquivo_tamanho, observacao, registrado_por, registrado_por_nome, etapas)
  VALUES (_id, _empresa, _documento, btrim(_cliente_nome), caminho, btrim(_arquivo_nome), _mime, _tamanho,
    nullif(btrim(_observacao), ''), _ator, nome_ator, copia);
  INSERT INTO public.mimo_analises_credito_eventos (empresa_id, analise_id, versao, tipo, decisao, limite_centavos,
    condicao, ator_id, ator_nome, ator_papel)
  VALUES (_empresa, _id, 1, 'registro', decisao_final, _limite, nullif(btrim(_condicao), ''), _ator, nome_ator, papel_ator);
  RETURN jsonb_build_object('id', _id, 'versao', 1);
END $$;

-- Decisão única (0077) fica só para análises sem etapas.
CREATE OR REPLACE FUNCTION public.mimo_credito_decidir(
  _empresa uuid, _ator uuid, _id uuid, _versao integer, _decisao text, _limite bigint, _condicao text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  papel_ator text;
  analise public.mimo_analises_credito%ROWTYPE;
BEGIN
  papel_ator := public.mimo_credito_papel_ator(_empresa, _ator,
    ARRAY['administrador', 'gestor', 'administrativo']::public.empresa_papel[]);
  SELECT * INTO analise FROM public.mimo_analises_credito WHERE id = _id AND empresa_id = _empresa FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ANALISE_INEXISTENTE'; END IF;
  IF analise.etapas IS NOT NULL THEN RAISE EXCEPTION 'DECISAO_POR_ETAPAS'; END IF;
  IF analise.versao <> _versao THEN RAISE EXCEPTION 'CONFLITO_VERSAO' USING ERRCODE = '40001'; END IF;
  IF EXISTS (SELECT 1 FROM public.mimo_analises_credito_eventos WHERE analise_id = _id AND tipo = 'anulacao') THEN
    RAISE EXCEPTION 'ANALISE_ANULADA';
  END IF;
  UPDATE public.mimo_analises_credito SET versao = versao + 1 WHERE id = _id;
  INSERT INTO public.mimo_analises_credito_eventos (empresa_id, analise_id, versao, tipo, decisao, limite_centavos,
    condicao, ator_id, ator_nome, ator_papel)
  VALUES (_empresa, _id, _versao + 1, 'decisao', _decisao, _limite, nullif(btrim(_condicao), ''), _ator,
    public.mimo_credito_nome_ator(_ator), papel_ator);
  RETURN jsonb_build_object('id', _id, 'versao', _versao + 1);
END $$;

-- Decisão de uma etapa, só por um aprovador dela e só na etapa atual (primeira ainda não aprovada).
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
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(analise.etapas -> (_etapa - 1) -> 'aprovadores') a
      WHERE (a.value ->> 'id')::uuid = _ator) THEN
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

-- A view passa a expor a cópia das etapas e a etapa atual (colunas novas no fim; as demais não mudam).
CREATE OR REPLACE VIEW public.mimo_analises_credito_situacao WITH (security_invoker = true) AS
SELECT a.id, a.empresa_id, a.documento, a.cliente_nome, a.arquivo_nome, a.arquivo_mime, a.arquivo_tamanho,
  a.observacao, a.registrado_por, a.registrado_por_nome, a.registrado_em, a.versao,
  d.decisao, d.limite_centavos, d.condicao,
  CASE WHEN d.decisao <> 'aguardando_decisao' THEN d.ator_id END AS decidido_por,
  CASE WHEN d.decisao <> 'aguardando_decisao' THEN d.ator_nome END AS decidido_por_nome,
  CASE WHEN d.decisao <> 'aguardando_decisao' THEN d.criado_em END AS decidido_em,
  n.motivo AS anulada_motivo, n.ator_nome AS anulada_por_nome, n.criado_em AS anulada_em,
  a.etapas,
  -- Etapa em que a análise está parada: a primeira sem aprovação (null sem etapas ou com todas aprovadas).
  (SELECT min(i.n)::integer FROM generate_series(1, jsonb_array_length(a.etapas)) AS i(n)
    WHERE COALESCE((SELECT e.etapa_resultado FROM public.mimo_analises_credito_eventos e
      WHERE e.analise_id = a.id AND e.etapa = i.n ORDER BY e.versao DESC LIMIT 1), 'negado') = 'negado') AS etapa_atual
FROM public.mimo_analises_credito a
JOIN LATERAL (
  SELECT e.decisao, e.limite_centavos, e.condicao, e.ator_id, e.ator_nome, e.criado_em
  FROM public.mimo_analises_credito_eventos e
  WHERE e.analise_id = a.id AND e.tipo IN ('registro', 'decisao')
  ORDER BY e.versao DESC LIMIT 1
) d ON true
LEFT JOIN LATERAL (
  SELECT e.motivo, e.ator_nome, e.criado_em
  FROM public.mimo_analises_credito_eventos e
  WHERE e.analise_id = a.id AND e.tipo = 'anulacao'
  ORDER BY e.versao DESC LIMIT 1
) n ON true;
REVOKE ALL ON public.mimo_analises_credito_situacao FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_analises_credito_situacao TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
