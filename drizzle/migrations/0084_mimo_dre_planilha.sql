-- Apply after a verified backup. Not applied by publishing; without it /mimo/dre shows "falta aplicar a migração 0084".
-- Run once, as a whole (single transaction). Idempotent.
-- MiMo: DRE gerencial importada da planilha (guia Histórico), um registro por ano. Os valores nunca ficam no
-- repositório, que é público. Leitura e escrita só para administrador/gestor ativo; escrita só pela RPC.

CREATE TABLE IF NOT EXISTS public.mimo_dre_planilha (
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  ano integer NOT NULL CHECK (ano BETWEEN 2020 AND 2100),
  dados jsonb NOT NULL CHECK (jsonb_typeof(dados) = 'object' AND length(dados::text) < 200000),
  atualizado_por uuid,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, ano)
);

ALTER TABLE public.mimo_dre_planilha ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mimo_dre_planilha_ler ON public.mimo_dre_planilha;
CREATE POLICY mimo_dre_planilha_ler ON public.mimo_dre_planilha FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()), ARRAY['administrador','gestor']::public.empresa_papel[]));
REVOKE ALL ON public.mimo_dre_planilha FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_dre_planilha TO authenticated;

CREATE OR REPLACE FUNCTION public.mimo_dre_planilha_salvar(_empresa uuid, _ano integer, _dados jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM 1 FROM public.empresas e WHERE e.id = _empresa AND e.slug = 'mimo' AND e.ativa FOR SHARE;
  IF NOT FOUND OR NOT public.tem_papel_empresa(_empresa, (SELECT auth.uid()), ARRAY['administrador','gestor']::public.empresa_papel[])
    THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.mimo_dre_planilha AS d (empresa_id, ano, dados, atualizado_por, atualizado_em)
  VALUES (_empresa, _ano, _dados, (SELECT auth.uid()), now())
  ON CONFLICT (empresa_id, ano) DO UPDATE SET
    dados = EXCLUDED.dados, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now();
END;
$$;
REVOKE ALL ON FUNCTION public.mimo_dre_planilha_salvar(uuid,integer,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_dre_planilha_salvar(uuid,integer,jsonb) TO authenticated;
