-- Memória do Gerador de criativos (pedido do usuário, 23/12/2026): "sempre ir aprendendo com as variações novas".
-- Guarda só a receita de cada arte (texto, cena, produtos), nunca a imagem. Nada muda nas outras telas.
--  * usado_em: alguém baixou a arte; é o que o time aprova.
--  * ajuste: a arte veio de um pedido de correção; o texto dele ensina o que o time costuma mudar.
-- Sem esta migração o gerador funciona igual, mas não lembra do que já fez.
CREATE TABLE IF NOT EXISTS public.mimo_criativos (
 id uuid PRIMARY KEY,
 empresa_id uuid NOT NULL REFERENCES public.empresas(id),
 pedido text NOT NULL CHECK (length(pedido) BETWEEN 1 AND 1000),
 ajuste boolean NOT NULL DEFAULT false,
 criativo jsonb NOT NULL CHECK (jsonb_typeof(criativo) = 'object' AND length(criativo::text) <= 8000),
 usado_em timestamptz,
 created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mimo_criativos_recentes ON public.mimo_criativos (empresa_id, created_at DESC);

ALTER TABLE public.mimo_criativos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_criativos FROM anon, authenticated;
GRANT SELECT ON public.mimo_criativos TO authenticated;
GRANT INSERT (id, empresa_id, pedido, ajuste, criativo) ON public.mimo_criativos TO authenticated;
GRANT UPDATE (usado_em) ON public.mimo_criativos TO authenticated;

-- Os mesmos cargos que podem abrir o gerador.
DROP POLICY IF EXISTS mimo_criativos_equipe ON public.mimo_criativos;
CREATE POLICY mimo_criativos_equipe ON public.mimo_criativos FOR ALL TO authenticated
USING (public.tem_papel_empresa(empresa_id, auth.uid(), ARRAY['administrador','gestor','marketing','lider_marketing']::public.empresa_papel[]))
WITH CHECK (public.tem_papel_empresa(empresa_id, auth.uid(), ARRAY['administrador','gestor','marketing','lider_marketing']::public.empresa_papel[]));
