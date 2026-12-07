-- DRE: only Gestor and Líder de marketing (stored as 'gestor' since 0075). Requires 0084. Idempotent.
DROP POLICY IF EXISTS mimo_dre_planilha_ler ON public.mimo_dre_planilha;
CREATE POLICY mimo_dre_planilha_ler ON public.mimo_dre_planilha FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()), ARRAY['gestor']::public.empresa_papel[]));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.mimo_dre_planilha_salvar(_empresa uuid, _ano integer, _dados jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM 1 FROM public.empresas e WHERE e.id = _empresa AND e.slug = 'mimo' AND e.ativa FOR SHARE;
  IF NOT FOUND OR NOT public.tem_papel_empresa(_empresa, (SELECT auth.uid()), ARRAY['gestor']::public.empresa_papel[])
    THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.mimo_dre_planilha AS d (empresa_id, ano, dados, atualizado_por, atualizado_em)
  VALUES (_empresa, _ano, _dados, (SELECT auth.uid()), now())
  ON CONFLICT (empresa_id, ano) DO UPDATE SET
    dados = EXCLUDED.dados, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now();
END;
$$;
REVOKE ALL ON FUNCTION public.mimo_dre_planilha_salvar(uuid,integer,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_dre_planilha_salvar(uuid,integer,jsonb) TO authenticated;
