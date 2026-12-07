-- #81: adia (nunca conclui) a análise de lead quente enquanto o agente ainda qualifica a conversa.
-- O worker só chama 'adiar_analise' depois de conferir que o agente atende a conversa agora
-- (modo ativo, mesmo número, conversa em 'agente', fila viva das últimas 24 h). A análise volta a
-- 'pendente' para daqui a 10 minutos, com a mesma sequência: uma mensagem nova continua reagendando
-- pelo gatilho existente, e a reserva/sequência impedem que um worker atrasado mexa em outra análise.
-- Depois de 24 h da mensagem analisada o adiamento é recusado e o detector roda normalmente.
-- Sem este SQL a chamada falha e o worker roda o detector como antes (nenhum sinal é descartado).
-- Pré-requisito: mimo_quentes_operar das migrações preparadas de observação/encaminhamento.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- O service_role não lia estas tabelas (REVOKE na 0031): o worker não via que o agente estava atendendo.
GRANT SELECT ON public.mimo_agente_conversas, public.mimo_agente_fila, public.mimo_agente_config TO service_role;

DO $migration$
DECLARE
  _definicao text := pg_catalog.pg_get_functiondef('public.mimo_quentes_operar(text,jsonb)'::regprocedure);
  _antes text := $antes$ ELSIF _acao='registrar_sinal' THEN$antes$;
  _depois text := $depois$ ELSIF _acao='adiar_analise' THEN
  SELECT * INTO c FROM public.mimo_agente_observacao_config WHERE empresa_id=(_p->>'empresa_id')::uuid AND ativo FOR SHARE;
  IF c.empresa_id IS NULL THEN RETURN 'false'::jsonb; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(c.empresa_id::text||':'||(_p->>'lead_id'),0));
  SELECT * INTO a FROM public.mimo_agente_analises WHERE empresa_id=c.empresa_id AND lead_id=(_p->>'lead_id')::uuid FOR UPDATE;
  IF a.lead_id IS NULL OR a.reserva IS DISTINCT FROM (_p->>'reserva')::uuid OR a.sequencia IS DISTINCT FROM (_p->>'sequencia')::int OR a.estado<>'reservada'
   OR NOT EXISTS(SELECT 1 FROM public.mimo_whatsapp_eventos e WHERE e.id=a.evento_id AND e.empresa_id=a.empresa_id AND e.contato_em>clock_timestamp()-interval '24 hours')
  THEN RETURN 'false'::jsonb; END IF;
  UPDATE public.mimo_agente_analises SET estado='pendente',reserva=NULL,reservada_em=NULL,executar_em=clock_timestamp()+interval '10 minutes'
  WHERE empresa_id=a.empresa_id AND lead_id=a.lead_id;
  RETURN 'true'::jsonb;
 ELSIF _acao='registrar_sinal' THEN$depois$;
BEGIN
  IF strpos(_definicao, $marca$_acao='adiar_analise'$marca$) > 0 THEN
    RETURN;
  END IF;
  IF strpos(_definicao, _antes) = 0 OR
     length(_definicao) - length(replace(_definicao, _antes, '')) <> length(_antes) THEN
    RAISE EXCEPTION 'A ação registrar_sinal mudou. Revise o adiamento da análise antes de aplicar.';
  END IF;
  EXECUTE replace(_definicao, _antes, _depois);
END;
$migration$;

COMMIT;
