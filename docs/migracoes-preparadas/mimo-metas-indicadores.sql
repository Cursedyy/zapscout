-- PREPARADA, NÃO APLICADA. Aplicar inteira pelo editor SQL do Lovable depois de conferir o backup.
-- Idempotente: pode rodar de novo sem efeito colateral. Publicar o painel não aplica este arquivo.
--
-- MiMo: metas (orçado) dos indicadores dos dashboards, uma linha por mês. Sem ela os painéis mostram só o
-- realizado e avisam que falta aplicar esta migração. Os valores nunca ficam no repositório, que é público.
--
-- `metas` é um objeto plano chave → número (dinheiro em centavos, contagens inteiras). Cada painel grava só
-- as próprias chaves (tv_* Tele Vendas, ads_* Meta Ads, site_* Site); a gravação junta com o que já existe e
-- uma chave enviada como null é apagada. Leitura: administrador, gestor, marketing e líder de marketing.
-- Escrita só pela RPC: administrador, gestor e líder de marketing, com versão otimista.

CREATE TABLE IF NOT EXISTS public.mimo_metas_indicadores (
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  competencia date NOT NULL CHECK (extract(day FROM competencia) = 1),
  metas jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metas) = 'object' AND length(metas::text) < 60000),
  versao integer NOT NULL DEFAULT 1,
  atualizado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, competencia)
);

ALTER TABLE public.mimo_metas_indicadores ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mimo_metas_indicadores_ler ON public.mimo_metas_indicadores;
CREATE POLICY mimo_metas_indicadores_ler ON public.mimo_metas_indicadores FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()),
    ARRAY['administrador','gestor','marketing','lider_marketing']::public.empresa_papel[]));
REVOKE ALL ON public.mimo_metas_indicadores FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_metas_indicadores TO authenticated;

CREATE OR REPLACE FUNCTION public.mimo_metas_indicadores_salvar(
  _empresa uuid, _competencia date, _versao integer, _metas jsonb
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  atual integer;
  nova integer;
BEGIN
  PERFORM 1 FROM public.empresas e WHERE e.id = _empresa AND e.slug = 'mimo' AND e.ativa FOR SHARE;
  IF NOT FOUND OR NOT public.tem_papel_empresa(_empresa, (SELECT auth.uid()),
    ARRAY['administrador','gestor','lider_marketing']::public.empresa_papel[])
    THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501'; END IF;
  IF _competencia IS NULL OR extract(day FROM _competencia) <> 1
    OR _metas IS NULL OR jsonb_typeof(_metas) <> 'object'
    OR EXISTS (
      SELECT 1 FROM jsonb_each(_metas) AS m(chave, valor)
      WHERE m.chave !~ '^[a-z][a-z0-9_]{1,40}(:[0-9]{4}-[0-9]{2}-[0-9]{2})?$'
        OR jsonb_typeof(m.valor) NOT IN ('number', 'null')
        OR (jsonb_typeof(m.valor) = 'number'
          AND ((m.valor #>> '{}')::numeric < 0 OR (m.valor #>> '{}')::numeric > 9999999999999))
    )
    THEN RAISE EXCEPTION 'Metas inválidas' USING ERRCODE = '22023'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('mimo_metas_indicadores:' || _empresa::text || ':' || _competencia::text));
  SELECT m.versao INTO atual FROM public.mimo_metas_indicadores m
    WHERE m.empresa_id = _empresa AND m.competencia = _competencia FOR UPDATE;
  IF coalesce(atual, 0) <> coalesce(_versao, 0)
    THEN RAISE EXCEPTION 'Alterado por outra pessoa' USING ERRCODE = '40001'; END IF;

  INSERT INTO public.mimo_metas_indicadores AS m (empresa_id, competencia, metas, versao, atualizado_por, atualizado_em)
  VALUES (_empresa, _competencia, jsonb_strip_nulls(_metas), 1, (SELECT auth.uid()), now())
  ON CONFLICT (empresa_id, competencia) DO UPDATE SET
    metas = jsonb_strip_nulls(m.metas || _metas), -- o null de _metas apaga a chave

    versao = m.versao + 1,
    atualizado_por = EXCLUDED.atualizado_por,
    atualizado_em = now()
  RETURNING m.versao INTO nova;
  RETURN nova;
END;
$$;
REVOKE ALL ON FUNCTION public.mimo_metas_indicadores_salvar(uuid, date, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_metas_indicadores_salvar(uuid, date, integer, jsonb) TO authenticated;
