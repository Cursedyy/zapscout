-- O robô não responde quando a resposta seria a pergunta que acabou de sair (motivo 'repeticao' na fila) ou
-- quando chega a mensagem automática de ausência do lead. O agendador só olhava a tarefa da última
-- mensagem, que nesses casos é a cancelada: a conversa ficava sem lembrete e o lead era perdido em 10 dias.
-- Agora, depois de um cancelamento por repetição, vale a última resposta que saiu, e o lembrete é contado
-- da última mensagem do lead. Qualquer outro cancelamento continua sem lembrete.
-- Funciona antes ou depois da 0107 e antes ou depois da publicação: sem o código novo não há 'repeticao'.
-- Troca exata sobre a função no ar: se um trecho não aparecer uma única vez, falha inteira. Não envia nada.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $migration$
DECLARE
  d text := pg_get_functiondef('public.mimo_agente_followup_agendar'::regproc);
  -- A sequência da última resposta enviada, quando a tarefa atual foi cancelada por repetição.
  enviada constant text := $t$coalesce((SELECT max(e.sequencia) FROM public.mimo_agente_fila s JOIN public.mimo_agente_fila e ON e.conversa_id=s.conversa_id AND e.estado='enviada' WHERE s.conversa_id=x.id AND s.sequencia=x.sequencia AND s.estado='cancelada' AND s.motivo='repeticao'),x.sequencia)$t$;
  troca text[];
  n int;
BEGIN
  FOREACH troca SLICE 1 IN ARRAY ARRAY[
    ['q.sequencia=x.sequencia', 'q.sequencia=' || enviada],
    [$a$WHERE conversa_id=c.id AND sequencia=c.sequencia AND estado='enviada'$a$,
     'WHERE conversa_id=c.id AND sequencia=' || replace(enviada, 'x.', 'c.') || $b$ AND estado='enviada'$b$],
    -- A última mensagem do histórico tem de ser essa resposta; depois da repetição, sem contar as do lead.
    [$a$lead_id=c.lead_id ORDER BY created_at DESC,id DESC LIMIT 1) IS DISTINCT FROM f.message_id$a$,
     $b$lead_id=c.lead_id AND (direcao='enviada' OR f.sequencia=c.sequencia) ORDER BY created_at DESC,id DESC LIMIT 1) IS DISTINCT FROM f.message_id$b$]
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
