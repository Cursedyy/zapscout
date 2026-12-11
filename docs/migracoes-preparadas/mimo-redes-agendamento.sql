-- Agente das redes: o cron 'mimo-agente-whatsapp' só chamava o hook process-mimo-agente quando
-- havia trabalho na fila do agente de atendimento, e o hook só roda o agente das redes quando o
-- de atendimento está ocioso. Resultado: com a fila de atendimento vazia, resposta de loja nunca
-- era respondida. Este ajuste acrescenta ao gatilho do cron: conversa das redes vencida (ou
-- reserva esquecida) e contato de compras a chamar, só de segunda a sábado, 8h às 20h (São Paulo),
-- com o agente das redes ligado. Não lê nem imprime a credencial do transporte. Pode rodar de novo.
DO $mimo_redes_schedule$
DECLARE cmd text; novo text; n int;
 clausula constant text := $c$) OR (
  extract(isodow FROM clock_timestamp() AT TIME ZONE 'America/Sao_Paulo') <> 7
  AND extract(hour FROM clock_timestamp() AT TIME ZONE 'America/Sao_Paulo') BETWEEN 8 AND 19
  AND EXISTS (SELECT 1 FROM public.mimo_redes_conversas r
   WHERE coalesce((SELECT a.ativo FROM public.mimo_redes_agente a WHERE a.empresa_id = r.empresa_id), true)
     AND ((r.estado = 'agente' AND r.proxima_em <= clock_timestamp()
           AND (r.reserva IS NULL OR r.reservado_em < clock_timestamp() - interval '3 minutes')
           AND NOT EXISTS (SELECT 1 FROM public.mimo_prospeccao_saidas s WHERE s.empresa_id = r.empresa_id
                           AND s.telefone = ANY(public.mimo_prospeccao_telefones(r.telefone))))
       OR (r.contato_compras IS NOT NULL AND r.compras_chamado_em IS NULL
           AND r.updated_at <= clock_timestamp() - interval '1 minute')))
 ) THEN EXECUTE $c$;
BEGIN
 SELECT command INTO STRICT cmd FROM cron.job WHERE jobname = 'mimo-agente-whatsapp';
 IF position('mimo_redes_conversas' IN cmd) > 0 THEN RETURN; END IF;
 n := (length(cmd) - length(replace(cmd, ') THEN EXECUTE ', ''))) / length(') THEN EXECUTE ');
 IF n <> 1 OR position('mimo_agente_fila' IN cmd) = 0 THEN
  RAISE EXCEPTION 'Agendamento do agente requer revisão';
 END IF;
 novo := replace(cmd, ') THEN EXECUTE ', clausula);
 PERFORM cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = 'mimo-agente-whatsapp'), command := novo);
END $mimo_redes_schedule$;
SELECT jobname, active, position('mimo_redes_conversas' IN command) > 0 AS redes_no_gatilho
FROM cron.job WHERE jobname = 'mimo-agente-whatsapp';
