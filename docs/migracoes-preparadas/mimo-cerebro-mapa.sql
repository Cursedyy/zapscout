-- Mapa do cérebro do agente no painel (/mimo/mapa-cerebro), pedido do responsável em 10/12/2026.
-- Guarda a estrutura do cofre do Obsidian (nomes das notas, área de cada uma e ligações) para a
-- página desenhar o mapa "Caderno". Os nomes incluem perguntas reais de leads: a tabela é só do
-- servidor (sem acesso para anon/authenticated); as funções do painel conferem o cargo e leem/gravam
-- com a chave de serviço. Uma linha por empresa; enviar de novo substitui.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.mimo_cerebro_mapa (
  empresa_id uuid PRIMARY KEY REFERENCES public.empresas(id) ON DELETE CASCADE,
  dados jsonb NOT NULL CHECK (jsonb_typeof(dados) = 'object' AND jsonb_typeof(dados->'notas') = 'array'
    AND jsonb_typeof(dados->'arestas') = 'array' AND pg_column_size(dados) < 1000000),
  gerado_em text NOT NULL DEFAULT '' CHECK (length(gerado_em) <= 40),
  atualizado_por uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.mimo_cerebro_mapa ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_cerebro_mapa FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.mimo_cerebro_mapa TO service_role;

COMMIT;
NOTIFY pgrst, 'reload schema';
