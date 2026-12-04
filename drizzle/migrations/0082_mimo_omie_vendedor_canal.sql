-- Apply after a verified backup. Not applied by publishing; without it the page shows the Omie channels as
-- "falta aplicar a migração 0082" and keeps counting only the panel's Tele vendas.
-- Run once, as a whole (single transaction). Idempotent.
-- MiMo: canal de venda de cada vendedor do Omie (decisão de 04/12/2026: o Omie não tem campo de canal, então
-- Venda direta e Venda indireta saem do vendedor da NF). 'tele_vendas' = pedidos que já entram pelo painel e
-- não somam de novo; 'ignorar' = vendedor fora destes canais. Vendedor sem linha aqui fica "Sem canal".
-- Escrita só pela RPC abaixo (administrador/gestor ativo); toda mudança entra no histórico append-only.

CREATE TABLE IF NOT EXISTS public.mimo_omie_vendedor_canal (
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  vendedor_codigo bigint NOT NULL CHECK (vendedor_codigo > 0),
  vendedor_nome text NOT NULL DEFAULT '' CHECK (length(vendedor_nome) <= 200),
  canal text NOT NULL CHECK (canal IN ('venda_direta','venda_indireta','tele_vendas','ignorar')),
  atualizado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, vendedor_codigo)
);

CREATE TABLE IF NOT EXISTS public.mimo_omie_vendedor_canal_historico (
  id bigserial PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  vendedor_codigo bigint NOT NULL,
  canal text,
  alterado_por uuid,
  alterado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.mimo_omie_vendedor_canal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_omie_vendedor_canal_historico ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mimo_omie_vendedor_canal_ler ON public.mimo_omie_vendedor_canal;
CREATE POLICY mimo_omie_vendedor_canal_ler ON public.mimo_omie_vendedor_canal FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()), ARRAY['administrador','gestor']::public.empresa_papel[]));
DROP POLICY IF EXISTS mimo_omie_vendedor_canal_historico_ler ON public.mimo_omie_vendedor_canal_historico;
CREATE POLICY mimo_omie_vendedor_canal_historico_ler ON public.mimo_omie_vendedor_canal_historico FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()), ARRAY['administrador','gestor']::public.empresa_papel[]));

REVOKE ALL ON public.mimo_omie_vendedor_canal, public.mimo_omie_vendedor_canal_historico FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_omie_vendedor_canal, public.mimo_omie_vendedor_canal_historico TO authenticated;

-- _canal NULL remove a classificação (o vendedor volta a "Sem canal").
CREATE OR REPLACE FUNCTION public.mimo_omie_vendedor_canal_definir(
  _empresa uuid, _vendedor bigint, _nome text, _canal text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM 1 FROM public.empresas e WHERE e.id = _empresa AND e.slug = 'mimo' AND e.ativa FOR SHARE;
  IF NOT FOUND OR NOT public.tem_papel_empresa(_empresa, (SELECT auth.uid()), ARRAY['administrador','gestor']::public.empresa_papel[])
    THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501'; END IF;
  IF _vendedor IS NULL OR _vendedor <= 0 OR length(coalesce(_nome, '')) > 200
    OR (_canal IS NOT NULL AND _canal NOT IN ('venda_direta','venda_indireta','tele_vendas','ignorar'))
    THEN RAISE EXCEPTION 'Valor inválido' USING ERRCODE = '22023'; END IF;
  IF _canal IS NULL THEN
    DELETE FROM public.mimo_omie_vendedor_canal WHERE empresa_id = _empresa AND vendedor_codigo = _vendedor;
  ELSE
    INSERT INTO public.mimo_omie_vendedor_canal AS v (empresa_id, vendedor_codigo, vendedor_nome, canal, atualizado_por, atualizado_em)
    VALUES (_empresa, _vendedor, coalesce(_nome, ''), _canal, (SELECT auth.uid()), now())
    ON CONFLICT (empresa_id, vendedor_codigo) DO UPDATE SET
      vendedor_nome = EXCLUDED.vendedor_nome, canal = EXCLUDED.canal,
      atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now();
  END IF;
  INSERT INTO public.mimo_omie_vendedor_canal_historico (empresa_id, vendedor_codigo, canal, alterado_por)
  VALUES (_empresa, _vendedor, _canal, (SELECT auth.uid()));
END;
$$;

REVOKE ALL ON FUNCTION public.mimo_omie_vendedor_canal_definir(uuid,bigint,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_omie_vendedor_canal_definir(uuid,bigint,text,text) TO authenticated;
