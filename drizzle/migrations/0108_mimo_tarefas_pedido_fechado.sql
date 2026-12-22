-- Aplicar ANTES de publicar a #417 e antes de mimo-leads-pedido-fechado.sql.
-- Desde a #417 o pedido confirmado leva o lead a pedido_fechado, e as tarefas automáticas do painel
-- (acompanhar PIX, faturamento e recompra em aberto) eram canceladas e não voltavam a ser criadas.
-- Agora só o fechamento manual, sem pedido, encerra a tarefa; pedido faturado, enviado, entregue ou
-- cancelado continua encerrando, como antes. Troca exata: se um trecho mudar, a migração falha inteira.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  d text := pg_get_functiondef('public.mimo_followups_ia_agendar()'::regprocedure);
  troca text[];
  n int;
BEGIN
  FOREACH troca SLICE 1 IN ARRAY ARRAY[
    [$a$(l.etapa IN ('perdido', 'pedido_fechado') OR l.qualificacao$a$,
     $b$(l.etapa = 'perdido' OR (l.etapa = 'pedido_fechado' AND NOT EXISTS (SELECT 1 FROM public.mimo_tira_pedidos p WHERE p.empresa_id = l.empresa_id AND p.lead_id = l.id)) OR l.qualificacao$b$],
    [$a$AND l.etapa IN ('novo', 'contato_realizado', 'em_negociacao')$a$,
     $b$AND (l.etapa IN ('novo', 'contato_realizado', 'em_negociacao') OR (l.etapa = 'pedido_fechado' AND p.status IN ('rascunho', 'aguardando_pagamento', 'confirmado')))$b$]
  ] LOOP
    n := (length(d) - length(replace(d, troca[1], ''))) / length(troca[1]);
    IF n <> 1 THEN RAISE EXCEPTION 'Trecho "%" encontrado % vez(es), esperado 1', troca[1], n; END IF;
    d := replace(d, troca[1], troca[2]);
  END LOOP;
  EXECUTE d;
END
$migration$;

COMMIT;
NOTIFY pgrst, 'reload schema';
