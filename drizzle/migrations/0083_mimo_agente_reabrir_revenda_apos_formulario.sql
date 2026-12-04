-- A lead that got the representative (or influencer) form and then taps a resale button
-- ("Distribuidor(a)" or "Revendedor(a)") is a resale lead after all (case 04/12/2026: the agent
-- went silent because the form had paused the conversation and marked the lead as lost).
-- Reopen before the agent reads the message (the trigger name sorts before mimo_agente_receber).
CREATE OR REPLACE FUNCTION public.mimo_agente_reabrir_revenda_apos_formulario()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c public.mimo_agente_conversas;
BEGIN
 IF NEW.lead_id IS NULL OR OLD.lead_id IS NOT NULL OR NEW.direcao<>'recebida' THEN RETURN NEW; END IF;
 -- Only the exact answers of the resale buttons, never free text.
 IF lower(regexp_replace(btrim(coalesce(NEW.texto,'')),'[!.]+$','')) NOT IN ('quero distribuir','quero revender') THEN
  RETURN NEW;
 END IF;
 SELECT * INTO c FROM public.mimo_agente_conversas WHERE empresa_id=NEW.empresa_id AND lead_id=NEW.lead_id
  AND estado='pausada' AND motivo IN ('representacao','parceria_influencia') FOR UPDATE;
 IF c.id IS NULL THEN RETURN NEW; END IF;
 UPDATE public.mimo_leads SET etapa='contato_realizado',qualificacao='pendente',motivo_perda_codigo=NULL
  WHERE empresa_id=NEW.empresa_id AND id=NEW.lead_id AND etapa='perdido' AND qualificacao='nao_qualificado'
   AND motivo_perda_codigo='sem_perfil';
 -- Someone already changed the lead by hand: the team decides, the conversation stays paused.
 IF NOT FOUND THEN RETURN NEW; END IF;
 UPDATE public.mimo_agente_conversas SET estado='agente',motivo='retomada_lead',followup_bloqueado=false,updated_at=clock_timestamp()
  WHERE id=c.id;
 INSERT INTO public.mimo_agente_historico(empresa_id,conversa_id,acao,dados)
  VALUES(c.empresa_id,c.id,'reabrir_revenda',jsonb_build_object('evento',NEW.id,'motivoAnterior',c.motivo));
 RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.mimo_agente_reabrir_revenda_apos_formulario() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS mimo_agente_reabrir_revenda_apos_formulario ON public.mimo_whatsapp_eventos;
CREATE TRIGGER mimo_agente_reabrir_revenda_apos_formulario AFTER UPDATE OF lead_id ON public.mimo_whatsapp_eventos
 FOR EACH ROW EXECUTE FUNCTION public.mimo_agente_reabrir_revenda_apos_formulario();
