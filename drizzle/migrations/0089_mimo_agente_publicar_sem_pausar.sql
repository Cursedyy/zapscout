-- Publicar uma versão do agente MiMo não pausa mais as conversas (decisão do responsável, 10/12/2026).
-- Antes, 'publicar' desativava o agente, pausava toda conversa em 'agente' e cancelava a fila;
-- a equipe precisava reativar por SQL e devolver as conversas em lote (439 ficaram esquecidas desde 03/12).
-- Agora:
--  * publicar só grava a versão nova e mantém o modo atual (ativo, piloto ou desativado);
--  * conversas seguem com o agente; mensagens ainda na fila ('pendente') passam para a versão nova;
--  * uma resposta que já estava sendo gerada na versão anterior ainda pode ser enviada
--    (o envio aceita versão anterior ou igual à publicada, nunca uma futura);
--  * os lembretes continuam o ciclo em curso mesmo que a última resposta seja de uma versão anterior.
-- 'pausar_geral' continua pausando tudo, como antes.
-- As funções no ar são alteradas por substituição exata de trechos; se algum trecho não for
-- encontrado exatamente uma vez, a migração falha inteira e nada muda.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION pg_temp.mimo_trocar(_texto text, _de text, _para text, _vezes int) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE n int := (length(_texto) - length(replace(_texto, _de, ''))) / length(_de);
BEGIN
  IF n <> _vezes THEN
    RAISE EXCEPTION 'Trecho encontrado % vez(es), esperado %: %', n, _vezes, left(_de, 120);
  END IF;
  RETURN replace(_texto, _de, _para);
END $f$;

DO $migration$
DECLARE d text;
BEGIN
  -- 1) publicar: mantém o modo, não pausa conversas, leva a fila pendente para a versão nova.
  d := pg_get_functiondef('public.mimo_agente_operar'::regproc);
  d := pg_temp.mimo_trocar(d,
    $t$UPDATE public.mimo_agente_config SET publicada=vers,modo='desativado' WHERE empresa_id=_empresa;$t$,
    $t$UPDATE public.mimo_agente_config SET publicada=vers WHERE empresa_id=_empresa;
   UPDATE public.mimo_agente_fila SET versao=vers WHERE empresa_id=_empresa AND estado='pendente';$t$, 1);
  d := pg_temp.mimo_trocar(d,
    $t$IF _acao IN ('publicar','pausar_geral') THEN$t$,
    $t$IF _acao='pausar_geral' THEN$t$, 1);
  EXECUTE d;

  -- 2) envio: aceita resposta gerada na versão anterior à publicada (nunca uma futura).
  d := pg_get_functiondef('public.mimo_agente_worker'::regproc);
  d := pg_temp.mimo_trocar(d, $t$cfg.publicada=f.versao$t$, $t$f.versao<=cfg.publicada$t$, 1);
  EXECUTE d;

  -- 3) lembretes: o ciclo segue mesmo que a última resposta seja de versão anterior.
  d := pg_get_functiondef('public.mimo_agente_followup_agendar'::regproc);
  d := pg_temp.mimo_trocar(d, $t$ AND q.versao=cfg.publicada AND $t$, $t$ AND $t$, 1);
  d := pg_temp.mimo_trocar(d, $t$ AND solicitado_por IS NULL AND versao=cfg.publicada AND $t$, $t$ AND solicitado_por IS NULL AND $t$, 1);
  EXECUTE d;
END
$migration$;

COMMIT;
NOTIFY pgrst, 'reload schema';
