-- A auditoria devolve ao agente todo lead ainda sem definição (decisão do responsável, 22/12/2026: nenhum
-- lead fica sem ser qualificado ou desqualificado). Aplicar não envia nada: só a auditoria do painel chama.
--  * Última mensagem do lead: turno normal, o agente responde e segue a qualificação.
--  * Lead calado há 24 h ou mais: lembrete com a pergunta que ficou pendente.
--  * Uma retomada por mensagem do lead, das 8h às 20h (Brasília), uma a cada 2 minutos.
--  * Ficam fora: contato bloqueado, número excluído, lead já encaminhado, tarefa manual da equipe pendente,
--    envio incerto, limite de mensagens atingido, pausa manual. Conversa que a equipe assumiu só volta ao
--    agente quando o lead espera resposta há 24 h ou mais.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- A retomada também libera os lembretes e o desfecho de 10 dias (conversa devolvida ficava bloqueada).
CREATE OR REPLACE FUNCTION public.mimo_agente_followup_bloquear() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.estado='agente' AND NOT NEW.followup_bloqueado
  AND ((OLD.estado<>'agente' AND NEW.motivo='retomada_lead')
   OR (NEW.motivo='retomada_auditoria' AND NEW.sequencia>OLD.sequencia)) THEN RETURN NEW; END IF;
 NEW.followup_bloqueado := NEW.followup_bloqueado OR coalesce(OLD.followup_bloqueado,false) OR NEW.estado<>'agente';
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.mimo_agente_auditoria_retomar(_empresa uuid,_ator uuid,_conversas uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE cfg public.mimo_agente_config; c public.mimo_agente_conversas; entrada public.mimo_whatsapp_eventos;
 agora timestamptz:=clock_timestamp(); espera interval; limite integer; lembrete boolean; respondida boolean;
 quando timestamptz; hora timestamp; novo uuid; saida jsonb:='[]';
BEGIN
 IF coalesce(cardinality(_conversas),0)>20 THEN RAISE EXCEPTION 'Itens inválidos'; END IF;
 PERFORM 1 FROM public.empresas WHERE id=_empresa AND slug='mimo' AND ativa FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Empresa inválida'; END IF;
 PERFORM 1 FROM public.empresa_membros
  WHERE empresa_id=_empresa AND user_id=_ator AND ativo AND papel IN ('administrador','gestor') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Acesso negado'; END IF;
 -- Same lock order as the agent (config first).
 SELECT * INTO cfg FROM public.mimo_agente_config WHERE empresa_id=_empresa AND modo='ativo' AND publicada IS NOT NULL FOR UPDATE;
 IF cfg.empresa_id IS NULL THEN RETURN saida; END IF;
 SELECT coalesce((config->>'maxMensagens')::int,16) INTO limite FROM public.mimo_agente_versoes
  WHERE empresa_id=_empresa AND versao=cfg.publicada;

 FOR c IN SELECT x.* FROM public.mimo_agente_conversas x
  WHERE x.empresa_id=_empresa AND x.id=ANY(_conversas) AND NOT x.piloto AND x.vinculo_id=cfg.vinculo_id
   AND (x.estado='agente'
    OR (x.estado='pausada' AND x.motivo IN ('publicar','pausar_geral'))
    OR (x.estado='humano' AND x.motivo IN ('limite_de_uso','processamento_interrompido','envio_em_transito',
     'falha_processamento','sem_resposta_apos_followup','mensagem_manual','resposta_manual','assumir')))
   AND NOT public.mimo_agente_telefone_excluido(x.empresa_id,x.telefone)
   AND EXISTS(SELECT 1 FROM public.mimo_leads l WHERE l.empresa_id=x.empresa_id AND l.id=x.lead_id
    AND l.etapa IN ('novo','contato_realizado') AND l.qualificacao='pendente')
   AND NOT EXISTS(SELECT 1 FROM public.mimo_agente_fila q WHERE q.conversa_id=x.id
    AND q.estado IN ('pendente','reservada','enviando','incerta'))
   AND NOT EXISTS(SELECT 1 FROM public.mimo_agente_alertas a WHERE a.empresa_id=x.empresa_id AND a.lead_id=x.lead_id
    AND a.tipo='lead' AND a.estado IN ('pendente','reservada','enviando'))
   AND NOT EXISTS(SELECT 1 FROM public.mimo_lead_followups t WHERE t.empresa_id=x.empresa_id AND t.lead_id=x.lead_id
    AND t.estado='pendente' AND to_jsonb(t)->>'origem' IS DISTINCT FROM 'ia')
   AND (SELECT coalesce(sum(q.geracoes),0) FROM public.mimo_agente_fila q WHERE q.conversa_id=x.id
    AND NOT EXISTS(SELECT 1 FROM public.mimo_agente_followup_envios s WHERE s.fila_id=q.id))<limite
  ORDER BY array_position(_conversas,x.id) FOR UPDATE OF x
 LOOP
  SELECT * INTO entrada FROM public.mimo_whatsapp_eventos
   WHERE empresa_id=c.empresa_id AND lead_id=c.lead_id AND vinculo_id=c.vinculo_id AND direcao='recebida'
   ORDER BY created_at DESC,id DESC LIMIT 1;
  IF entrada.id IS NULL OR EXISTS(SELECT 1 FROM public.mimo_agente_historico h WHERE h.conversa_id=c.id
   AND h.acao='retomada_auditoria' AND h.dados->>'entrada'=entrada.id::text) THEN CONTINUE; END IF;
  espera:=agora-entrada.created_at;
  respondida:=EXISTS(SELECT 1 FROM public.mimo_whatsapp_eventos e WHERE e.empresa_id=c.empresa_id
   AND e.lead_id=c.lead_id AND e.direcao='enviada' AND e.created_at>=entrada.created_at);
  -- Someone from the team is in this conversation: only when the lead has waited a whole day.
  IF c.estado='humano' AND c.motivo IN ('mensagem_manual','resposta_manual','assumir')
   AND (respondida OR espera<interval '24 hours') THEN CONTINUE; END IF;
  -- Nothing went out because the reply would repeat the question on screen: also a reminder.
  lembrete:=respondida OR EXISTS(SELECT 1 FROM public.mimo_agente_fila q WHERE q.conversa_id=c.id
   AND q.sequencia=c.sequencia AND q.estado='cancelada' AND q.motivo='repeticao');
  IF espera<(CASE WHEN lembrete THEN interval '24 hours' ELSE interval '10 minutes' END) THEN CONTINUE; END IF;
  IF lembrete AND (EXISTS(SELECT 1 FROM public.mimo_agente_followup_envios s WHERE s.conversa_id=c.id
    AND s.entrada_id=entrada.id AND s.etapa>1)
   OR entrada.texto ~* '(sem interesse|n[ãa]o tenho (mais )?interesse|n[ãa]o quero)') THEN CONTINUE; END IF;

  SELECT greatest(agora,max(executar_em)+interval '2 minutes') INTO quando FROM public.mimo_agente_fila
   WHERE empresa_id=_empresa AND estado='pendente' AND motivo='retomada_auditoria';
  hora:=quando AT TIME ZONE 'America/Sao_Paulo';
  IF extract(hour FROM hora)>=20 THEN hora:=date_trunc('day',hora)+interval '1 day 8 hours';
  ELSIF extract(hour FROM hora)<8 THEN hora:=date_trunc('day',hora)+interval '8 hours'; END IF;
  quando:=hora AT TIME ZONE 'America/Sao_Paulo';

  UPDATE public.mimo_agente_conversas SET estado='agente',motivo='retomada_auditoria',followup_bloqueado=false,
   sequencia=sequencia+1,updated_at=agora WHERE id=c.id;
  INSERT INTO public.mimo_agente_fila(empresa_id,conversa_id,sequencia,versao,executar_em,motivo)
   VALUES(_empresa,c.id,c.sequencia+1,cfg.publicada,quando,'retomada_auditoria') RETURNING id INTO novo;
  -- The reminder row is what tells the worker to repeat the pending question (followupEtapa).
  IF lembrete THEN
   INSERT INTO public.mimo_agente_followup_envios(conversa_id,empresa_id,fila_id,origem_id,etapa,entrada_id,silencio_em)
    VALUES(c.id,_empresa,novo,novo,CASE WHEN espera>=interval '48 hours' THEN 3 ELSE 2 END,entrada.id,entrada.created_at);
  END IF;
  INSERT INTO public.mimo_agente_historico(empresa_id,conversa_id,ator_id,acao,dados)
   VALUES(_empresa,c.id,_ator,'retomada_auditoria',jsonb_build_object('fila',novo,'entrada',entrada.id,
    'lembrete',lembrete,'estadoAnterior',c.estado,'motivoAnterior',c.motivo));
  saida:=saida||jsonb_build_object('conversa',c.id,'em',quando);
 END LOOP;
 RETURN saida;
END $$;
REVOKE ALL ON FUNCTION public.mimo_agente_auditoria_retomar(uuid,uuid,uuid[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_agente_auditoria_retomar(uuid,uuid,uuid[]) TO service_role;

-- Lead retomado tem 3 dias para responder antes da desqualificação por 10 dias de silêncio.
DO $migration$
DECLARE
  d text := pg_get_functiondef('public.mimo_agente_followup_agendar'::regproc);
  de constant text := $t$AND NOT EXISTS(SELECT 1 FROM public.mimo_agente_fila q WHERE q.conversa_id=x.id AND q.estado IN ('pendente','reservada','enviando','incerta'))$t$;
  n int := (length(d) - length(replace(d, de, ''))) / length(de);
BEGIN
  IF position('retomada_auditoria' IN d)>0 THEN RETURN; END IF;
  IF n <> 1 THEN RAISE EXCEPTION 'Trecho do agendador encontrado % vez(es), esperado 1', n; END IF;
  EXECUTE replace(d, de, de || $t$
 AND NOT EXISTS(SELECT 1 FROM public.mimo_agente_fila q JOIN public.mimo_agente_historico h ON h.conversa_id=q.conversa_id
   AND h.acao='retomada_auditoria' AND h.dados->>'fila'=q.id::text
   WHERE q.conversa_id=x.id AND q.executar_em>clock_timestamp()-interval '3 days')$t$);
END
$migration$;

-- Áudio de lead retomado ainda pode ser transcrito: antes só valia até 24 h depois de recebido.
DO $migration$
DECLARE
  d text := pg_get_functiondef('public.mimo_agente_audio(jsonb)'::regprocedure);
  de constant text := $t$interval '24 hours'$t$;
  n int := (length(d) - length(replace(d, de, ''))) / length(de);
BEGIN
  IF n = 0 AND position($t$interval '7 days'$t$ IN d)>0 THEN RETURN; END IF;
  IF n <> 2 THEN RAISE EXCEPTION 'Prazo do áudio encontrado % vez(es), esperado 2', n; END IF;
  EXECUTE replace(d, de, $t$interval '7 days'$t$);
END
$migration$;

COMMIT;
NOTIFY pgrst, 'reload schema';
