-- Lead reaberto volta a receber os lembretes do agente (1 h, 3 h, 2, 4 e 7 dias).
-- As reaberturas (0081 'sem_resposta' e 0083 'quero revender' depois do formulário) gravam
-- followup_bloqueado=false, mas o gatilho mimo_agente_followup_bloquear repunha o valor antigo (true)
-- e o lead que voltava a falar ficava sem lembrete para sempre.
-- Só a reabertura pelo próprio lead (motivo 'retomada_lead') desbloqueia; conversa devolvida pela
-- equipe e as demais continuam bloqueadas como antes. Aplicar não envia nada nem altera conversas.
CREATE OR REPLACE FUNCTION public.mimo_agente_followup_bloquear() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.estado<>'agente' AND NEW.estado='agente' AND NEW.motivo='retomada_lead'
  AND NOT NEW.followup_bloqueado THEN RETURN NEW; END IF;
 NEW.followup_bloqueado := NEW.followup_bloqueado OR coalesce(OLD.followup_bloqueado,false) OR NEW.estado<>'agente';
 RETURN NEW;
END $$;
