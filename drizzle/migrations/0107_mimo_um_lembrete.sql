-- Um lembrete só por silêncio, 1 hora depois da última mensagem do lead (plano de 21/12/2026, ação 5:
-- nenhuma venda em 469 conversas com 2 ou mais lembretes). Antes eram 5 (1 h, 3 h, 2, 4 e 7 dias).
-- Uma nova mensagem do lead continua abrindo um ciclo novo, e 10 dias de silêncio continuam
-- encerrando o lead. Lembrete que já estava na fila ainda sai.
-- A função no ar é alterada por substituição exata; se algum trecho não for encontrado exatamente
-- uma vez, a migração falha inteira e nada muda. Aplicar não envia nada.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  d text := pg_get_functiondef('public.mimo_agente_followup_agendar'::regproc);
  troca text[];
  n int;
BEGIN
  FOREACH troca SLICE 1 IN ARRAY ARRAY[
    ['AND ciclo.n<5 AND', 'AND ciclo.n<1 AND'],
    ['IF passo>5 OR', 'IF passo>1 OR']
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
