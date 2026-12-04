-- Prepared only. Verify the backup and apply through the official migrator before relying on it.
-- Requires the applied agent base (0031, 0055, 0061, 0068) and the team handoff notice
-- (mimo-agente-encaminhamento-grupo.sql, already in production: mimo_agente_alertas.encaminhamento_fila_id).
-- Idempotent: running it twice changes nothing.
--
-- A contact paused after the official representative form (motivo 'representacao') who writes again
-- with real content (not just "ok"/"obrigado"/emojis):
--  * keeps the conversation paused and the lead disqualified (sem_perfil); nothing is sent to the contact;
--  * produces ONE team notice in the existing handoff group, linked to the queue row that sent the form,
--    with the contact's message. Later messages after the same form do not repeat the notice.
-- Without this SQL the behaviour is unchanged (the message is only recorded, no notice).
-- Do NOT apply mimo-agente-retomada-apos-formulario.sql together with this one.

CREATE OR REPLACE FUNCTION public.mimo_agente_avisar_representante(_conversa uuid,_evento uuid,_texto text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE cv public.mimo_agente_conversas; cfg public.mimo_agente_observacao_config; f public.mimo_agente_fila; aviso uuid;
BEGIN
 SELECT * INTO cv FROM public.mimo_agente_conversas WHERE id=_conversa;
 IF cv.id IS NULL OR cv.piloto OR cv.lead_id IS NULL OR cv.estado<>'pausada' OR cv.motivo IS DISTINCT FROM 'representacao' THEN RETURN NULL; END IF;
 -- Same destination rule as the AI handoff notice: only the confirmed group of the agent's own number.
 SELECT * INTO cfg FROM public.mimo_agente_observacao_config WHERE empresa_id=cv.empresa_id AND ativo FOR SHARE;
 IF cfg.empresa_id IS NULL OR cfg.grupo_jid IS NULL OR cfg.grupo_jid IS DISTINCT FROM cfg.destino
  OR cv.vinculo_id IS DISTINCT FROM cfg.vinculo_id THEN RETURN NULL; END IF;
 SELECT * INTO f FROM public.mimo_agente_fila WHERE conversa_id=cv.id AND empresa_id=cv.empresa_id
  AND estado='enviada' AND message_id IS NOT NULL AND solicitado_por IS NULL
  AND resultado->>'estado'='pausada' AND resultado->>'motivo'='representacao'
  ORDER BY sequencia DESC LIMIT 1;
 IF f.id IS NULL THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(cv.empresa_id::text||':'||cv.lead_id::text,0));
 -- One notice per form sent (encaminhamento_fila_id is unique); -sequencia of a paused row is never
 -- used by the handoff notice, which only links rows whose result is 'humano'.
 INSERT INTO public.mimo_agente_alertas(empresa_id,lead_id,tipo,config_versao,sequencia,destino,vinculo_id,encaminhamento_fila_id,encaminhamento)
 VALUES(cv.empresa_id,cv.lead_id,'lead',cfg.versao,-f.sequencia,cfg.destino,cfg.vinculo_id,f.id,
  jsonb_build_object('quente',false,'motivos',jsonb_build_array('representante_retorno'),
   'evidencias',jsonb_build_array(jsonb_build_object('evento',_evento::text,'trecho',left(coalesce(_texto,''),220)))))
 ON CONFLICT DO NOTHING RETURNING id INTO aviso;
 IF aviso IS NOT NULL THEN
  INSERT INTO public.mimo_agente_historico(empresa_id,conversa_id,acao,dados)
  VALUES(cv.empresa_id,cv.id,'representante_retorno_aviso',jsonb_build_object('evento',_evento,'fila',f.id,'alerta',aviso));
 END IF;
 RETURN aviso;
END $$;
REVOKE ALL ON FUNCTION public.mimo_agente_avisar_representante(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

DO $patch$
DECLARE
  entrada text := pg_get_functiondef('public.mimo_agente_enfileirar(uuid,uuid,text,text,text)'::regprocedure);
  quentes text := pg_get_functiondef('public.mimo_quentes_operar(text,jsonb)'::regprocedure);
  ancora constant text := $m$IF c.estado<>'agente' OR cfg.modo='desativado' OR v IS NULL THEN RETURN; END IF;$m$;
  autorizar constant text := $m$AND f.estado='enviada' AND f.message_id IS NOT NULL AND f.solicitado_por IS NULL AND f.resultado->>'estado'='humano')$m$;
  autorizar_novo constant text := $m$AND f.estado='enviada' AND f.message_id IS NOT NULL AND f.solicitado_por IS NULL AND (f.resultado->>'estado'='humano'
      OR (n.encaminhamento->'motivos' ? 'representante_retorno' AND f.resultado->>'estado'='pausada' AND f.resultado->>'motivo'='representacao'
       AND cv.estado='pausada' AND cv.motivo='representacao')))$m$;
BEGIN
  -- 1) Inbound message on a conversation paused by the representative form: notice only, still paused.
  IF position('mimo_agente_avisar_representante' IN entrada) = 0 THEN
    IF (length(entrada)-length(replace(entrada,ancora,''))) <> length(ancora) THEN
      RAISE EXCEPTION 'Definição de mimo_agente_enfileirar incompatível com o aviso de representante';
    END IF;
    EXECUTE replace(entrada,ancora,$new$IF c.estado='pausada' AND c.motivo='representacao' AND NOT c.piloto
   AND btrim(regexp_replace(lower(coalesce(_texto,'')),'[^a-z0-9áàâãéêíóôõúç ]+',' ','g')) !~
     '^((ok|okay|obrigad[oa]s?|obg|brigad[oa]|valeu|vlw|blz|beleza|certo|ta|tá|bom|boa|show|perfeito|entendi|combinado|joia|jóia|sim|muito|grat[oa]|disponha|tchau|abraços?|deus|abençoe|amém|amem)\s*)*$' THEN
  PERFORM public.mimo_agente_avisar_representante(c.id,_evento,_texto);
 END IF;
 $new$||ancora);
  END IF;

  -- 2) The notice worker accepts that notice while the conversation is still paused by the form.
  IF position('representante_retorno' IN quentes) = 0 THEN
    IF (length(quentes)-length(replace(quentes,autorizar,''))) <> length(autorizar) THEN
      RAISE EXCEPTION 'Definição de mimo_quentes_operar incompatível com o aviso de representante';
    END IF;
    EXECUTE replace(quentes,autorizar,autorizar_novo);
  END IF;
END $patch$;
