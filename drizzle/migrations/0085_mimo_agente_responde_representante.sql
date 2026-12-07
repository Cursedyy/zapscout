-- Owner's rule (07/12/2026): a representative who writes again after the form gets an answer from the
-- agent; the team is no longer notified. Publish the application BEFORE applying this migration.
-- The lead stays lost (sem_perfil) and gets no reminders. Each turn: paused -> agente/representante_duvida
-- -> reply sent -> paused/representacao again. Idempotent.
CREATE OR REPLACE FUNCTION public.mimo_agente_retomar_representante()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $function$
DECLARE c public.mimo_agente_conversas;
BEGIN
 IF NEW.lead_id IS NULL OR OLD.lead_id IS NOT NULL OR NEW.direcao<>'recebida' THEN RETURN NEW; END IF;
 -- Plain thanks and emojis need no answer.
 IF btrim(regexp_replace(lower(coalesce(NEW.texto,'')),'[^a-z0-9áàâãéêíóôõúç ]+',' ','g')) ~
  '^((ok|okay|obrigad[oa]s?|obg|brigad[oa]|valeu|vlw|blz|beleza|certo|ta|tá|bom|boa|show|perfeito|entendi|combinado|joia|jóia|sim|muito|grat[oa]|disponha|tchau|abraços?|deus|abençoe|amém|amem)\s*)*$' THEN RETURN NEW; END IF;
 -- Same lock order as the agent (config first).
 PERFORM 1 FROM public.mimo_agente_config WHERE empresa_id=NEW.empresa_id AND modo<>'desativado' FOR UPDATE;
 IF NOT FOUND THEN RETURN NEW; END IF;
 SELECT * INTO c FROM public.mimo_agente_conversas WHERE empresa_id=NEW.empresa_id AND lead_id=NEW.lead_id
  AND estado='pausada' AND motivo='representacao' AND NOT piloto FOR UPDATE;
 IF c.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.mimo_leads WHERE empresa_id=NEW.empresa_id AND id=NEW.lead_id
  AND etapa='perdido' AND qualificacao='nao_qualificado' AND motivo_perda_codigo='sem_perfil') THEN RETURN NEW; END IF;
 UPDATE public.mimo_agente_conversas SET estado='agente',motivo='representante_duvida',followup_bloqueado=true,
  updated_at=clock_timestamp() WHERE id=c.id;
 INSERT INTO public.mimo_agente_historico(empresa_id,conversa_id,acao,dados)
  VALUES(c.empresa_id,c.id,'representante_duvida',jsonb_build_object('evento',NEW.id));
 RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.mimo_agente_retomar_representante() FROM PUBLIC,anon,authenticated;
-- The name sorts after the resale reopening (0083) and before mimo_agente_receber, which queues the reply.
DROP TRIGGER IF EXISTS mimo_agente_reabrir_z_representante ON public.mimo_whatsapp_eventos;
CREATE TRIGGER mimo_agente_reabrir_z_representante AFTER UPDATE OF lead_id ON public.mimo_whatsapp_eventos
 FOR EACH ROW EXECUTE FUNCTION public.mimo_agente_retomar_representante();

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.mimo_agente_repausar_representante()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public','pg_temp'
AS $function$
BEGIN
 NEW.estado:='pausada'; NEW.motivo:='representacao';
 RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS mimo_agente_repausar_representante ON public.mimo_agente_conversas;
CREATE TRIGGER mimo_agente_repausar_representante BEFORE UPDATE ON public.mimo_agente_conversas FOR EACH ROW
 WHEN (OLD.motivo='representante_duvida' AND NEW.estado='agente' AND NEW.motivo='representante_respondido')
 EXECUTE FUNCTION public.mimo_agente_repausar_representante();

--> statement-breakpoint
-- The notice is over: the function stays (older code calls it) but never creates one.
CREATE OR REPLACE FUNCTION public.mimo_agente_avisar_representante(_conversa uuid,_evento uuid,_texto text)
RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$SELECT NULL::uuid$$;
REVOKE ALL ON FUNCTION public.mimo_agente_avisar_representante(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

--> statement-breakpoint
-- The worker may answer this lost lead only while the question is open.
DO $patch$
DECLARE
  worker text := pg_get_functiondef('public.mimo_agente_worker(text,jsonb)'::regprocedure);
  ancora constant text := $m$AND (c.piloto OR EXISTS(SELECT 1 FROM public.mimo_leads WHERE id=c.lead_id AND empresa_id=c.empresa_id AND etapa IN ('novo','contato_realizado') AND qualificacao='pendente'))$m$;
BEGIN
  IF position('representante_duvida' IN worker)>0 THEN RETURN; END IF;
  IF length(worker)-length(replace(worker,ancora,'')) <> length(ancora) THEN
    RAISE EXCEPTION 'Definição do worker incompatível com a resposta ao representante';
  END IF;
  EXECUTE replace(worker,ancora,$m$AND (c.piloto OR EXISTS(SELECT 1 FROM public.mimo_leads WHERE id=c.lead_id AND empresa_id=c.empresa_id AND ((etapa IN ('novo','contato_realizado') AND qualificacao='pendente')
   OR (c.motivo='representante_duvida' AND etapa='perdido' AND qualificacao='nao_qualificado' AND motivo_perda_codigo='sem_perfil'))))$m$);
END $patch$;
