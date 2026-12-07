-- PREPARADO, NÃO APLICADO. Aplicar no editor SQL do Lovable após backup. Idempotente.
-- Campanhas do Meta cuja captação de dados foi desativada no painel. Sem linha = captação ativa.
-- Não apaga nenhuma métrica já gravada: o painel apenas deixa de buscar e de somar a campanha.
BEGIN;
CREATE TABLE IF NOT EXISTS public.mimo_meta_campanhas_desativadas (
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  campanha_id text NOT NULL CHECK (campanha_id ~ '^[0-9]{1,40}$'),
  nome text NOT NULL DEFAULT '' CHECK (length(nome) <= 300),
  desativada_por uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, campanha_id)
);
REVOKE ALL ON public.mimo_meta_campanhas_desativadas FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.mimo_meta_campanhas_desativadas TO authenticated;
GRANT ALL ON public.mimo_meta_campanhas_desativadas TO service_role;
ALTER TABLE public.mimo_meta_campanhas_desativadas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mimo_meta_desativadas_ler ON public.mimo_meta_campanhas_desativadas;
CREATE POLICY mimo_meta_desativadas_ler ON public.mimo_meta_campanhas_desativadas FOR SELECT TO authenticated
  USING (public.is_membro_empresa(empresa_id, auth.uid()));
DROP POLICY IF EXISTS mimo_meta_desativadas_criar ON public.mimo_meta_campanhas_desativadas;
CREATE POLICY mimo_meta_desativadas_criar ON public.mimo_meta_campanhas_desativadas FOR INSERT TO authenticated
  WITH CHECK (desativada_por = auth.uid() AND public.tem_papel_empresa(empresa_id, auth.uid(), ARRAY['administrador','gestor','marketing','lider_marketing']::public.empresa_papel[]));
DROP POLICY IF EXISTS mimo_meta_desativadas_remover ON public.mimo_meta_campanhas_desativadas;
CREATE POLICY mimo_meta_desativadas_remover ON public.mimo_meta_campanhas_desativadas FOR DELETE TO authenticated
  USING (public.tem_papel_empresa(empresa_id, auth.uid(), ARRAY['administrador','gestor','marketing','lider_marketing']::public.empresa_papel[]));
NOTIFY pgrst, 'reload schema';
COMMIT;
