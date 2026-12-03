-- Apply after a verified backup, AFTER publishing the code of the same PR (the worker must know
-- stages 4 and 5). Applying this file sends nothing by itself.
-- Owner's rule (03/12/2026): the agent takes every lead to one of two outcomes, qualified and handed
-- to the team, or disqualified, and keeps following up until one of them happens.
--  * Reminders 1h, 3h, 2 days (as before) plus 4 days and 7 days (the 7th-day one announces the end),
--    all measured from the lead's last message.
--  * A new message from the lead starts a new cycle (before, one cycle per conversation, ever).
--  * 10 days of silence after the lead's last message: the lead is disqualified
--    (perdido / nao_qualificado / sem_resposta) and the conversation is paused. Only for silences that
--    started after this migration, or whose 7-day reminder went out: the backlog is not touched.
--  * Not disqualified while a handoff alert is open, a message is queued or in transit, or a person
--    has a pending manual task for the lead.
--  * If a lead disqualified this way writes again, the lead and the conversation reopen and the agent
--    answers as usual.
--  * Reminders no longer count toward the per-conversation message limit (maxMensagens).

-- 1) Several cycles per conversation: one row per (conversation, lead's message, stage).
ALTER TABLE public.mimo_agente_followup_envios ADD COLUMN IF NOT EXISTS id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE public.mimo_agente_followup_envios DROP CONSTRAINT IF EXISTS mimo_agente_followup_envios_pkey;
ALTER TABLE public.mimo_agente_followup_envios ADD CONSTRAINT mimo_agente_followup_envios_pkey PRIMARY KEY (id);
CREATE UNIQUE INDEX IF NOT EXISTS mimo_agente_followup_envios_ciclo
 ON public.mimo_agente_followup_envios(conversa_id,entrada_id,etapa) WHERE entrada_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mimo_agente_followup_envios_fila ON public.mimo_agente_followup_envios(fila_id);
DO $chk$
DECLARE r record;
BEGIN
 FOR r IN SELECT conname FROM pg_constraint
  WHERE conrelid='public.mimo_agente_followup_envios'::regclass AND contype='c'
    AND pg_get_constraintdef(oid) ~ 'etapa'
 LOOP
  EXECUTE format('ALTER TABLE public.mimo_agente_followup_envios DROP CONSTRAINT %I', r.conname);
 END LOOP;
END $chk$;
ALTER TABLE public.mimo_agente_followup_envios
 ADD CONSTRAINT mimo_agente_followup_envios_etapa_check CHECK (etapa BETWEEN 1 AND 5);

-- Silences that start from now on can end in automatic disqualification.
ALTER TABLE public.mimo_agente_followup_config
 ADD COLUMN IF NOT EXISTS desfecho_desde timestamptz NOT NULL DEFAULT clock_timestamp();

--> statement-breakpoint
-- 2) Scheduler: up to 5 reminders per cycle, then the disqualification after 10 days of silence.
CREATE OR REPLACE FUNCTION public.mimo_agente_followup_agendar()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE cfg public.mimo_agente_config; fc public.mimo_agente_followup_config; c public.mimo_agente_conversas;
 f public.mimo_agente_fila; anterior public.mimo_agente_followup_envios; entrada public.mimo_whatsapp_eventos;
 novo uuid; passo integer; feitos integer; prazo interval; janela interval; total integer:=0; encerrados integer:=0;
BEGIN
 SELECT a.* INTO cfg FROM public.mimo_agente_config a JOIN public.mimo_agente_followup_config x USING(empresa_id)
 WHERE a.modo='ativo' AND x.ativo ORDER BY a.empresa_id LIMIT 1 FOR UPDATE OF a SKIP LOCKED;
 IF cfg.empresa_id IS NULL THEN RETURN 0; END IF;
 SELECT * INTO fc FROM public.mimo_agente_followup_config WHERE empresa_id=cfg.empresa_id AND ativo FOR SHARE;
 IF fc.empresa_id IS NULL THEN RETURN 0; END IF;

 FOR c IN SELECT x.* FROM public.mimo_agente_conversas x
 CROSS JOIN LATERAL (SELECT ev.id,ev.created_at FROM public.mimo_whatsapp_eventos ev
   WHERE ev.empresa_id=x.empresa_id AND ev.lead_id=x.lead_id AND ev.vinculo_id=x.vinculo_id AND ev.direcao='recebida'
   ORDER BY ev.created_at DESC,ev.id DESC LIMIT 1) ultima
 CROSS JOIN LATERAL (SELECT count(*)::int n FROM public.mimo_agente_followup_envios s
   WHERE s.conversa_id=x.id AND s.entrada_id=ultima.id) ciclo
 WHERE x.empresa_id=cfg.empresa_id AND x.estado='agente' AND NOT x.piloto AND NOT x.followup_bloqueado
 AND x.vinculo_id=cfg.vinculo_id AND ciclo.n<5 AND ultima.created_at>=fc.inicio_em
 -- Only conversations whose next stage is due now (same thresholds and windows as below).
 AND ultima.created_at<=clock_timestamp()-(CASE ciclo.n WHEN 0 THEN interval '1 hour' WHEN 1 THEN interval '3 hours'
   WHEN 2 THEN interval '48 hours' WHEN 3 THEN interval '96 hours' ELSE interval '168 hours' END)
 AND ultima.created_at>=clock_timestamp()-(CASE ciclo.n WHEN 0 THEN interval '24 hours' WHEN 1 THEN interval '24 hours'
   WHEN 2 THEN interval '72 hours' WHEN 3 THEN interval '120 hours' ELSE interval '192 hours' END)
 AND EXISTS(SELECT 1 FROM public.mimo_agente_fila q WHERE q.conversa_id=x.id AND q.sequencia=x.sequencia
   AND q.estado='enviada' AND q.solicitado_por IS NULL AND q.versao=cfg.publicada AND q.resultado->>'estado'='agente')
 ORDER BY x.created_at LIMIT 200 FOR UPDATE OF x SKIP LOCKED LOOP
  SELECT * INTO entrada FROM public.mimo_whatsapp_eventos
   WHERE empresa_id=c.empresa_id AND lead_id=c.lead_id AND vinculo_id=c.vinculo_id AND direcao='recebida'
   ORDER BY created_at DESC,id DESC LIMIT 1;
  IF entrada.id IS NULL THEN CONTINUE; END IF;
  -- The current cycle is the set of reminders anchored on the lead's last message.
  SELECT count(*),coalesce(max(etapa),0)+1 INTO feitos,passo FROM public.mimo_agente_followup_envios
   WHERE conversa_id=c.id AND entrada_id=entrada.id;
  IF passo>5 OR feitos<>passo-1 THEN CONTINUE; END IF;
  prazo:=CASE passo WHEN 1 THEN interval '1 hour' WHEN 2 THEN interval '3 hours' WHEN 3 THEN interval '48 hours'
   WHEN 4 THEN interval '96 hours' ELSE interval '168 hours' END;
  -- Freshness: a reminder delayed by an outage is skipped instead of going out late.
  janela:=CASE passo WHEN 1 THEN interval '24 hours' WHEN 2 THEN interval '24 hours' WHEN 3 THEN interval '72 hours'
   WHEN 4 THEN interval '120 hours' ELSE interval '192 hours' END;
  IF entrada.created_at<clock_timestamp()-janela OR entrada.created_at<fc.inicio_em
   OR entrada.created_at>clock_timestamp()-prazo THEN CONTINUE; END IF;
  SELECT * INTO anterior FROM public.mimo_agente_followup_envios
   WHERE conversa_id=c.id AND entrada_id=entrada.id AND etapa=passo-1;
  SELECT * INTO f FROM public.mimo_agente_fila WHERE conversa_id=c.id AND sequencia=c.sequencia AND estado='enviada'
   AND solicitado_por IS NULL AND versao=cfg.publicada AND resultado->>'estado'='agente' AND message_id IS NOT NULL;
  -- Stage 1 answers the agent's reply; each later stage needs the previous reminder sent and still last.
  IF f.id IS NULL OR (passo>=2 AND f.id IS DISTINCT FROM anterior.fila_id) THEN CONTINUE; END IF;
  IF EXISTS(SELECT 1 FROM public.mimo_agente_alertas WHERE empresa_id=c.empresa_id AND lead_id=c.lead_id AND tipo='lead' AND estado IN ('pendente','reservada','enviando','aceita','incerta')) THEN CONTINUE; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.mimo_leads WHERE empresa_id=c.empresa_id AND id=c.lead_id AND etapa IN ('novo','contato_realizado') AND qualificacao='pendente') THEN CONTINUE; END IF;
  IF (SELECT message_id FROM public.mimo_whatsapp_eventos WHERE empresa_id=c.empresa_id AND lead_id=c.lead_id ORDER BY created_at DESC,id DESC LIMIT 1) IS DISTINCT FROM f.message_id THEN CONTINUE; END IF;
  UPDATE public.mimo_agente_conversas SET sequencia=sequencia+1 WHERE id=c.id;
  -- Keep the legacy queue discriminator so the deployed worker treats it as a reminder.
  INSERT INTO public.mimo_agente_fila(empresa_id,conversa_id,sequencia,versao,executar_em,motivo)
   VALUES(c.empresa_id,c.id,c.sequencia+1,cfg.publicada,clock_timestamp(),'followup_2h') RETURNING id INTO novo;
  INSERT INTO public.mimo_agente_followup_envios(conversa_id,empresa_id,fila_id,origem_id,etapa,entrada_id,silencio_em)
   VALUES(c.id,c.empresa_id,novo,f.id,passo,entrada.id,entrada.created_at);
  INSERT INTO public.mimo_agente_historico(empresa_id,conversa_id,acao,dados)
   VALUES(c.empresa_id,c.id,'followup_agendado',jsonb_build_object('fila',novo,'origem',f.id,'etapa',passo,'silencio_em',entrada.created_at));
  total:=total+1;
  EXIT WHEN total>=10;
 END LOOP;

 -- Outcome after 10 days of silence: disqualified for lack of answer (reversible, see the trigger below).
 FOR c IN SELECT x.* FROM public.mimo_agente_conversas x
 CROSS JOIN LATERAL (SELECT ev.id,ev.created_at FROM public.mimo_whatsapp_eventos ev
   WHERE ev.empresa_id=x.empresa_id AND ev.lead_id=x.lead_id AND ev.vinculo_id=x.vinculo_id AND ev.direcao='recebida'
   ORDER BY ev.created_at DESC,ev.id DESC LIMIT 1) ultima
 WHERE x.empresa_id=cfg.empresa_id AND x.estado='agente' AND NOT x.piloto AND NOT x.followup_bloqueado
 AND x.vinculo_id=cfg.vinculo_id
 AND ultima.created_at<=clock_timestamp()-interval '10 days'
 AND (ultima.created_at>=fc.desfecho_desde OR EXISTS(SELECT 1 FROM public.mimo_agente_followup_envios s
   JOIN public.mimo_agente_fila q ON q.id=s.fila_id AND q.estado='enviada'
   WHERE s.conversa_id=x.id AND s.entrada_id=ultima.id AND s.etapa=5))
 AND EXISTS(SELECT 1 FROM public.mimo_leads l WHERE l.empresa_id=x.empresa_id AND l.id=x.lead_id
   AND l.etapa IN ('novo','contato_realizado') AND l.qualificacao='pendente')
 AND NOT EXISTS(SELECT 1 FROM public.mimo_agente_fila q WHERE q.conversa_id=x.id AND q.estado IN ('pendente','reservada','enviando','incerta'))
 AND NOT EXISTS(SELECT 1 FROM public.mimo_agente_alertas a WHERE a.empresa_id=x.empresa_id AND a.lead_id=x.lead_id
   AND a.tipo='lead' AND a.estado IN ('pendente','reservada','enviando','aceita','incerta'))
 -- A task a person scheduled for this lead means the team is on it: no automatic outcome.
 AND NOT EXISTS(SELECT 1 FROM public.mimo_lead_followups t WHERE t.empresa_id=x.empresa_id AND t.lead_id=x.lead_id
   AND t.estado='pendente' AND to_jsonb(t)->>'origem' IS DISTINCT FROM 'ia')
 ORDER BY x.created_at LIMIT 50 FOR UPDATE OF x SKIP LOCKED LOOP
  SELECT * INTO entrada FROM public.mimo_whatsapp_eventos
   WHERE empresa_id=c.empresa_id AND lead_id=c.lead_id AND direcao='recebida'
   ORDER BY created_at DESC,id DESC LIMIT 1;
  IF entrada.id IS NULL OR entrada.created_at>clock_timestamp()-interval '10 days' THEN CONTINUE; END IF;
  UPDATE public.mimo_leads SET etapa='perdido',qualificacao='nao_qualificado',motivo_perda_codigo='sem_resposta',
   motivo_perda=CASE WHEN btrim(motivo_perda)='' THEN 'Sem resposta aos lembretes do agente por 10 dias.' ELSE motivo_perda END
   WHERE empresa_id=c.empresa_id AND id=c.lead_id AND etapa IN ('novo','contato_realizado') AND qualificacao='pendente';
  IF NOT FOUND THEN CONTINUE; END IF;
  UPDATE public.mimo_agente_conversas SET estado='pausada',motivo='sem_resposta',followup_bloqueado=true,updated_at=clock_timestamp()
   WHERE id=c.id AND empresa_id=c.empresa_id;
  INSERT INTO public.mimo_agente_historico(empresa_id,conversa_id,acao,dados)
   VALUES(c.empresa_id,c.id,'desqualificar_sem_resposta',jsonb_build_object('motivo','sem_resposta','silencio_em',entrada.created_at,'entrada',entrada.id));
  encerrados:=encerrados+1;
  EXIT WHEN encerrados>=20;
 END LOOP;
 RETURN total+encerrados;
END $function$;
REVOKE ALL ON FUNCTION public.mimo_agente_followup_agendar() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_agente_followup_agendar() TO service_role;

--> statement-breakpoint
-- 3) A lead disqualified only for silence that writes again is reopened before the agent reads the
--    message (trigger name sorts before mimo_agente_receber, so it fires first).
CREATE OR REPLACE FUNCTION public.mimo_agente_reabrir_sem_resposta()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE c public.mimo_agente_conversas;
BEGIN
 IF NEW.lead_id IS NULL OR OLD.lead_id IS NOT NULL OR NEW.direcao<>'recebida' THEN RETURN NEW; END IF;
 SELECT * INTO c FROM public.mimo_agente_conversas WHERE empresa_id=NEW.empresa_id AND lead_id=NEW.lead_id
  AND estado='pausada' AND motivo='sem_resposta' FOR UPDATE;
 IF c.id IS NULL THEN RETURN NEW; END IF;
 UPDATE public.mimo_leads SET etapa='contato_realizado',qualificacao='pendente',motivo_perda_codigo=NULL,
  motivo_perda=CASE WHEN motivo_perda='Sem resposta aos lembretes do agente por 10 dias.' THEN '' ELSE motivo_perda END
  WHERE empresa_id=NEW.empresa_id AND id=NEW.lead_id AND etapa='perdido' AND qualificacao='nao_qualificado'
   AND motivo_perda_codigo='sem_resposta';
 -- Someone already changed the lead by hand: the team decides, the conversation stays paused.
 IF NOT FOUND THEN RETURN NEW; END IF;
 UPDATE public.mimo_agente_conversas SET estado='agente',motivo='retomada_lead',followup_bloqueado=false,updated_at=clock_timestamp()
  WHERE id=c.id;
 INSERT INTO public.mimo_agente_historico(empresa_id,conversa_id,acao,dados)
  VALUES(c.empresa_id,c.id,'reabrir_sem_resposta',jsonb_build_object('evento',NEW.id));
 RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.mimo_agente_reabrir_sem_resposta() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS mimo_agente_reabrir_sem_resposta ON public.mimo_whatsapp_eventos;
CREATE TRIGGER mimo_agente_reabrir_sem_resposta AFTER UPDATE OF lead_id ON public.mimo_whatsapp_eventos
 FOR EACH ROW EXECUTE FUNCTION public.mimo_agente_reabrir_sem_resposta();

--> statement-breakpoint
-- 4) Reminders do not use up the conversation's message limit (the agent's code ignores them too).
DO $patch$
DECLARE
  worker text := pg_get_functiondef('public.mimo_agente_worker(text,jsonb)'::regprocedure);
  limite constant text := $m$(SELECT coalesce(sum(geracoes),0) FROM public.mimo_agente_fila WHERE conversa_id=c.id)>=coalesce((v->>'maxMensagens')::int,16)$m$;
BEGIN
  IF position('mimo_agente_followup_envios s WHERE s.fila_id=q.id' IN worker)>0 THEN RETURN; END IF;
  IF length(worker)-length(replace(worker,limite,'')) <> length(limite) THEN
    RAISE EXCEPTION 'Limite de mensagens do agente mudou; confira a definição do worker.';
  END IF;
  EXECUTE replace(worker,limite,$m$(SELECT coalesce(sum(q.geracoes),0) FROM public.mimo_agente_fila q WHERE q.conversa_id=c.id
    AND NOT EXISTS(SELECT 1 FROM public.mimo_agente_followup_envios s WHERE s.fila_id=q.id))>=coalesce((v->>'maxMensagens')::int,16)$m$);
END $patch$;
