-- Lembretes do agente MiMo só das 8h às 20h, horário de Brasília (decisão do responsável, 10/12/2026).
-- Antes o lembrete seguia só o prazo (1 h, 3 h, 2, 4 e 7 dias) e saía de madrugada (00h10, 02h13, 05h26...).
-- Agora:
--  * fora das 8h-20h nenhum lembrete é agendado; o que venceu à noite sai a partir das 8h
--    (as janelas de validade de 24 h ou mais continuam valendo);
--  * um lembrete seguinte espera ao menos 90 minutos depois do anterior, para que dois que venceram
--    durante a noite não saiam um atrás do outro às 8h.
-- A desqualificação por silêncio de 10 dias não envia mensagem e não muda.
-- A função no ar é alterada por substituição exata de um trecho; se ele não for encontrado
-- exatamente uma vez, a migração falha inteira e nada muda.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  d text := pg_get_functiondef('public.mimo_agente_followup_agendar'::regproc);
  de constant text := $t$IF f.id IS NULL OR (passo>=2 AND f.id IS DISTINCT FROM anterior.fila_id) THEN CONTINUE; END IF;$t$;
  n int;
BEGIN
  n := (length(d) - length(replace(d, de, ''))) / length(de);
  IF n <> 1 THEN RAISE EXCEPTION 'Trecho do agendador encontrado % vez(es), esperado 1', n; END IF;
  d := replace(d, de, de || $t$
  -- Reminders only from 8h to 20h (Brasília); a later stage waits 90 minutes after the previous one.
  IF extract(hour FROM clock_timestamp() AT TIME ZONE 'America/Sao_Paulo') NOT BETWEEN 8 AND 19 THEN CONTINUE; END IF;
  IF passo>=2 AND f.updated_at>clock_timestamp()-interval '90 minutes' THEN CONTINUE; END IF;$t$);
  EXECUTE d;
END
$migration$;

COMMIT;
NOTIFY pgrst, 'reload schema';
