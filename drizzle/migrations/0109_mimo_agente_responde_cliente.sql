-- Cliente com pedido fechado e conversa ainda no agente escrevia ("meu pedido já saiu?") e ficava sem
-- resposta e sem aviso ao grupo: o worker só atendia lead novo ou em contato. Agora o agente responde e
-- encaminha. Conversa com a equipe (humano) segue fora, e os lembretes continuam só para lead em aberto.
-- Troca exata sobre o texto da 0085; se ele mudou, falha inteira. Rodar de novo não muda nada.
DO $patch$
DECLARE
  worker text := pg_get_functiondef('public.mimo_agente_worker(text,jsonb)'::regprocedure);
  ancora constant text := $m$AND ((etapa IN ('novo','contato_realizado') AND qualificacao='pendente')$m$;
BEGIN
  IF position($m$OR etapa='pedido_fechado'$m$ IN worker)>0 THEN RETURN; END IF;
  IF length(worker)-length(replace(worker,ancora,'')) <> length(ancora) THEN
    RAISE EXCEPTION 'Definição do worker incompatível com a resposta ao cliente';
  END IF;
  EXECUTE replace(worker,ancora,ancora||$m$ OR etapa='pedido_fechado'$m$);
END $patch$;
