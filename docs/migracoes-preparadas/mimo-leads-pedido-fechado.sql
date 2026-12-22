-- Preparada, não aplicada. Aplicar inteira pelo editor SQL do Lovable depois de conferir o backup.
-- Idempotente: rodar de novo não muda nada (só mexe em lead que ainda não está em pedido_fechado).
--
-- Pedido fecha o lead no CRM (21/12/2026: só 2 leads em "pedido_fechado" para 39 pedidos confirmados).
-- Daqui em diante o servidor faz isso ao salvar o pedido ou mudar o estado (fecharLeadPeloPedidoMimo);
-- este SQL acerta os pedidos que já existem, com a mesma regra:
-- - lead com pedido confirmado, faturado, enviado ou entregue que não é amostra (documento.amostra);
-- - valor = o primeiro pedido vendido, em reais (total em CENTAVOS menos o frete cobrado do cliente,
--   o mesmo valorVendido das Vendas diárias);
-- - data = primeira confirmação desse pedido (versões), nunca antes da entrada do lead;
-- - cancelados não mexem no lead. Fica no histórico do lead sem autor (escrita do sistema).
-- - lead que já tem data de conversão fica como a equipe deixou.
-- Aplicar ANTES a migração 0108, senão as tarefas automáticas de PIX e faturamento são canceladas.
-- Conferir antes quantos leads mudam: rode só o SELECT do bloco "primeiro" com count(*).

BEGIN;
SET LOCAL lock_timeout = '5s';

WITH vendidos AS (
  SELECT p.empresa_id, p.lead_id,
         p.total - CASE WHEN p.documento->>'fretePagador' = 'cliente' THEN coalesce(p.frete, 0) ELSE 0 END AS centavos,
         coalesce((SELECT min(v.created_at) FROM public.mimo_tira_versoes v
                    WHERE v.empresa_id = p.empresa_id AND v.pedido_id = p.id
                      AND v.snapshot->>'status' IN ('confirmado','faturado','enviado','entregue')),
                  p.updated_at) AS confirmado_em
    FROM public.mimo_tira_pedidos p
   WHERE p.status IN ('confirmado','faturado','enviado','entregue')
     AND coalesce(p.documento->>'amostra', '') <> 'true'
), primeiro AS (
  SELECT DISTINCT ON (empresa_id, lead_id) empresa_id, lead_id, centavos, confirmado_em
    FROM vendidos
   ORDER BY empresa_id, lead_id, confirmado_em
)
UPDATE public.mimo_leads l
   SET etapa = 'pedido_fechado',
       valor_pedido = round(greatest(f.centavos, 0) / 100.0, 2),
       conversao_em = greatest(f.confirmado_em, l.entrada_em)
  FROM primeiro f
 WHERE l.empresa_id = f.empresa_id AND l.id = f.lead_id AND l.etapa <> 'pedido_fechado'
   AND l.conversao_em IS NULL;

COMMIT;
