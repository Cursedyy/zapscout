-- Apply after a verified backup. Not applied by publishing; the code works without it (default rates, no goals, read-only).
-- Run once, as a whole (single transaction). Idempotent.
-- MiMo: comissão do time comercial interno (responsáveis por pedidos do Tira-pedido), por forma de pagamento.
-- Taxas (bps por forma: base e para quem bateu a meta do mês) e metas mensais por vendedor valem a partir de um mês
-- (vigente_desde, sempre dia 1); cada mês usa a linha mais recente com vigente_desde <= mês. Escrita só pelas
-- RPCs abaixo (administrador/gestor ativo, versão otimista); todo valor gravado entra no histórico append-only.

CREATE TABLE IF NOT EXISTS public.mimo_comissao_time_taxas (
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  vigente_desde date NOT NULL CHECK (extract(day FROM vigente_desde) = 1),
  pix_bps integer NOT NULL CHECK (pix_bps BETWEEN 0 AND 5000),
  cartao_bps integer NOT NULL CHECK (cartao_bps BETWEEN 0 AND 5000),
  boleto_bps integer NOT NULL CHECK (boleto_bps BETWEEN 0 AND 5000),
  pix_meta_bps integer NOT NULL CHECK (pix_meta_bps BETWEEN 0 AND 5000),
  cartao_meta_bps integer NOT NULL CHECK (cartao_meta_bps BETWEEN 0 AND 5000),
  boleto_meta_bps integer NOT NULL CHECK (boleto_meta_bps BETWEEN 0 AND 5000),
  versao integer NOT NULL DEFAULT 1 CHECK (versao > 0),
  atualizado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, vigente_desde)
);

CREATE TABLE IF NOT EXISTS public.mimo_comissao_time_metas (
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  vendedor_id uuid NOT NULL,
  vigente_desde date NOT NULL CHECK (extract(day FROM vigente_desde) = 1),
  meta_centavos bigint CHECK (meta_centavos IS NULL OR meta_centavos BETWEEN 1 AND 99999999999),
  versao integer NOT NULL DEFAULT 1 CHECK (versao > 0),
  atualizado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, vendedor_id, vigente_desde)
);

CREATE TABLE IF NOT EXISTS public.mimo_comissao_time_historico (
  id bigserial PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  tipo text NOT NULL CHECK (tipo IN ('taxas','meta')),
  vendedor_id uuid,
  vigente_desde date NOT NULL,
  versao integer NOT NULL,
  dados jsonb NOT NULL,
  alterado_por uuid,
  alterado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.mimo_comissao_time_taxas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_comissao_time_metas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_comissao_time_historico ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mimo_comissao_time_taxas_ler ON public.mimo_comissao_time_taxas;
CREATE POLICY mimo_comissao_time_taxas_ler ON public.mimo_comissao_time_taxas FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()), ARRAY['administrador','gestor','administrativo']::public.empresa_papel[]));
DROP POLICY IF EXISTS mimo_comissao_time_metas_ler ON public.mimo_comissao_time_metas;
CREATE POLICY mimo_comissao_time_metas_ler ON public.mimo_comissao_time_metas FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()), ARRAY['administrador','gestor','administrativo']::public.empresa_papel[]));
DROP POLICY IF EXISTS mimo_comissao_time_historico_ler ON public.mimo_comissao_time_historico;
CREATE POLICY mimo_comissao_time_historico_ler ON public.mimo_comissao_time_historico FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()), ARRAY['administrador','gestor']::public.empresa_papel[]));

REVOKE ALL ON public.mimo_comissao_time_taxas, public.mimo_comissao_time_metas, public.mimo_comissao_time_historico FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_comissao_time_taxas, public.mimo_comissao_time_metas, public.mimo_comissao_time_historico TO authenticated;

-- Valores combinados com a gestão: base boleto 2%, Pix e cartão 3%; com a meta do mês batida boleto 4%, Pix e cartão 5%.
INSERT INTO public.mimo_comissao_time_taxas (empresa_id, vigente_desde, pix_bps, cartao_bps, boleto_bps, pix_meta_bps, cartao_meta_bps, boleto_meta_bps)
SELECT e.id, DATE '2000-01-01', 300, 300, 200, 500, 500, 400 FROM public.empresas e WHERE e.slug = 'mimo'
ON CONFLICT DO NOTHING;
INSERT INTO public.mimo_comissao_time_historico (empresa_id, tipo, vigente_desde, versao, dados)
SELECT t.empresa_id, 'taxas', t.vigente_desde, t.versao,
  jsonb_build_object('pix_bps', t.pix_bps, 'cartao_bps', t.cartao_bps, 'boleto_bps', t.boleto_bps,
    'pix_meta_bps', t.pix_meta_bps, 'cartao_meta_bps', t.cartao_meta_bps, 'boleto_meta_bps', t.boleto_meta_bps)
FROM public.mimo_comissao_time_taxas t
WHERE NOT EXISTS (SELECT 1 FROM public.mimo_comissao_time_historico h WHERE h.empresa_id = t.empresa_id AND h.tipo = 'taxas');

CREATE OR REPLACE FUNCTION public.mimo_comissao_time_definir_taxas(
  _empresa uuid, _vigente_desde date, _versao integer,
  _pix_bps integer, _cartao_bps integer, _boleto_bps integer,
  _pix_meta_bps integer, _cartao_meta_bps integer, _boleto_meta_bps integer
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  atual integer;
  nova integer;
BEGIN
  PERFORM 1 FROM public.empresas e WHERE e.id = _empresa AND e.slug = 'mimo' AND e.ativa FOR SHARE;
  IF NOT FOUND OR NOT public.tem_papel_empresa(_empresa, (SELECT auth.uid()), ARRAY['administrador','gestor']::public.empresa_papel[])
    THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501'; END IF;
  IF _vigente_desde IS NULL OR extract(day FROM _vigente_desde) <> 1
    OR _pix_bps IS NULL OR _pix_bps NOT BETWEEN 0 AND 5000
    OR _cartao_bps IS NULL OR _cartao_bps NOT BETWEEN 0 AND 5000
    OR _boleto_bps IS NULL OR _boleto_bps NOT BETWEEN 0 AND 5000
    OR _pix_meta_bps IS NULL OR _pix_meta_bps NOT BETWEEN 0 AND 5000
    OR _cartao_meta_bps IS NULL OR _cartao_meta_bps NOT BETWEEN 0 AND 5000
    OR _boleto_meta_bps IS NULL OR _boleto_meta_bps NOT BETWEEN 0 AND 5000
    OR _versao IS NULL OR _versao < 0
    THEN RAISE EXCEPTION 'Valor inválido' USING ERRCODE = '22023'; END IF;
  -- Serializa gravações concorrentes da mesma empresa/mês, inclusive a primeira (linha ainda inexistente).
  PERFORM pg_advisory_xact_lock(hashtext('mimo_comissao_taxas:' || _empresa::text || ':' || _vigente_desde::text));
  SELECT versao INTO atual FROM public.mimo_comissao_time_taxas
    WHERE empresa_id = _empresa AND vigente_desde = _vigente_desde FOR UPDATE;
  IF coalesce(atual, 0) <> _versao THEN RAISE EXCEPTION 'Alterado por outra pessoa' USING ERRCODE = '40001'; END IF;
  INSERT INTO public.mimo_comissao_time_taxas AS t
    (empresa_id, vigente_desde, pix_bps, cartao_bps, boleto_bps, pix_meta_bps, cartao_meta_bps, boleto_meta_bps, versao, atualizado_por, atualizado_em)
  VALUES (_empresa, _vigente_desde, _pix_bps, _cartao_bps, _boleto_bps, _pix_meta_bps, _cartao_meta_bps, _boleto_meta_bps, 1, (SELECT auth.uid()), now())
  ON CONFLICT (empresa_id, vigente_desde) DO UPDATE SET
    pix_bps = EXCLUDED.pix_bps, cartao_bps = EXCLUDED.cartao_bps, boleto_bps = EXCLUDED.boleto_bps,
    pix_meta_bps = EXCLUDED.pix_meta_bps, cartao_meta_bps = EXCLUDED.cartao_meta_bps, boleto_meta_bps = EXCLUDED.boleto_meta_bps,
    versao = t.versao + 1,
    atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()
  RETURNING versao INTO nova;
  INSERT INTO public.mimo_comissao_time_historico (empresa_id, tipo, vigente_desde, versao, dados, alterado_por)
  VALUES (_empresa, 'taxas', _vigente_desde, nova,
    jsonb_build_object('pix_bps', _pix_bps, 'cartao_bps', _cartao_bps, 'boleto_bps', _boleto_bps,
      'pix_meta_bps', _pix_meta_bps, 'cartao_meta_bps', _cartao_meta_bps, 'boleto_meta_bps', _boleto_meta_bps),
    (SELECT auth.uid()));
  RETURN nova;
END;
$$;

CREATE OR REPLACE FUNCTION public.mimo_comissao_time_definir_meta(
  _empresa uuid, _vendedor uuid, _vigente_desde date, _versao integer, _meta_centavos bigint
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  atual integer;
  nova integer;
BEGIN
  PERFORM 1 FROM public.empresas e WHERE e.id = _empresa AND e.slug = 'mimo' AND e.ativa FOR SHARE;
  IF NOT FOUND OR NOT public.tem_papel_empresa(_empresa, (SELECT auth.uid()), ARRAY['administrador','gestor']::public.empresa_papel[])
    THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501'; END IF;
  IF _vigente_desde IS NULL OR extract(day FROM _vigente_desde) <> 1 OR _versao IS NULL OR _versao < 0
    OR (_meta_centavos IS NOT NULL AND _meta_centavos NOT BETWEEN 1 AND 99999999999)
    THEN RAISE EXCEPTION 'Valor inválido' USING ERRCODE = '22023'; END IF;
  -- Meta só para quem pode ser responsável por pedido (membro ativo administrador/gestor/vendedor).
  IF _vendedor IS NULL OR NOT public.tem_papel_empresa(_empresa, _vendedor, ARRAY['administrador','gestor','vendedor']::public.empresa_papel[])
    THEN RAISE EXCEPTION 'Vendedor inválido' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('mimo_comissao_meta:' || _empresa::text || ':' || _vendedor::text || ':' || _vigente_desde::text));
  SELECT versao INTO atual FROM public.mimo_comissao_time_metas
    WHERE empresa_id = _empresa AND vendedor_id = _vendedor AND vigente_desde = _vigente_desde FOR UPDATE;
  IF coalesce(atual, 0) <> _versao THEN RAISE EXCEPTION 'Alterado por outra pessoa' USING ERRCODE = '40001'; END IF;
  INSERT INTO public.mimo_comissao_time_metas AS m
    (empresa_id, vendedor_id, vigente_desde, meta_centavos, versao, atualizado_por, atualizado_em)
  VALUES (_empresa, _vendedor, _vigente_desde, _meta_centavos, 1, (SELECT auth.uid()), now())
  ON CONFLICT (empresa_id, vendedor_id, vigente_desde) DO UPDATE SET
    meta_centavos = EXCLUDED.meta_centavos, versao = m.versao + 1,
    atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()
  RETURNING versao INTO nova;
  INSERT INTO public.mimo_comissao_time_historico (empresa_id, tipo, vendedor_id, vigente_desde, versao, dados, alterado_por)
  VALUES (_empresa, 'meta', _vendedor, _vigente_desde, nova, jsonb_build_object('meta_centavos', _meta_centavos), (SELECT auth.uid()));
  RETURN nova;
END;
$$;

REVOKE ALL ON FUNCTION public.mimo_comissao_time_definir_taxas(uuid,date,integer,integer,integer,integer,integer,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_comissao_time_definir_taxas(uuid,date,integer,integer,integer,integer,integer,integer,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.mimo_comissao_time_definir_meta(uuid,uuid,date,integer,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_comissao_time_definir_meta(uuid,uuid,date,integer,bigint) TO authenticated;
