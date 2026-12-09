-- Prepared only. Verify backup and apply through the official migrator before publishing.
-- Simulator limit (owner's request 2026-12-09): 30 reservations per hour blocked a 27-question test
-- round for hours. The ceiling goes to 1000 per hour, which no manual or scripted test reaches but
-- still stops a runaway loop from draining the AI quota the production agent shares.
-- Patches only that comparison in the live definition, so earlier patches to the function survive.
DO $patch$
DECLARE
  operar text := pg_get_functiondef('public.mimo_agente_operar(uuid,uuid,text,jsonb)'::regprocedure);
  antes constant text := $m$acao='simulacao_reservar' AND created_at>clock_timestamp()-interval '1 hour')>=30$m$;
  depois constant text := $m$acao='simulacao_reservar' AND created_at>clock_timestamp()-interval '1 hour')>=1000$m$;
BEGIN
  IF position(depois IN operar) > 0 THEN RETURN; END IF;
  IF (length(operar)-length(replace(operar,antes,''))) <> length(antes) THEN
    RAISE EXCEPTION 'Definição de mimo_agente_operar incompatível com o novo limite do simulador';
  END IF;
  EXECUTE replace(operar,antes,depois);
END $patch$;
