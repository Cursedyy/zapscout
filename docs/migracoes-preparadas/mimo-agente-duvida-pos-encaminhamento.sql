-- Agente MiMo responde dúvidas fixas depois de encaminhar à equipe (decisão do responsável, 10/12/2026).
-- Caso real: o agente encaminhou a lead pré-qualificada e, um minuto depois, ela perguntou
-- "A gente paga os 1000 e vocês trazem a mercadoria?" e ficou sem resposta, porque a conversa
-- já estava com a equipe ('humano') e nenhuma mensagem nova chegava ao agente.
-- Agora, enquanto ninguém da equipe agiu na conversa:
--  * a mensagem da lead entra na fila com motivo 'pos_encaminhamento' (60 s para juntar a rajada);
--  * o worker só envia uma resposta FIXA aprovada (o código em TS não chama o modelo nesse modo);
--  * a conversa continua com a equipe: estado, motivo, resumo e dados ficam como o encaminhamento deixou;
--  * o grupo não recebe novo aviso de encaminhamento;
--  * no máximo 3 respostas desse tipo por conversa.
-- "Ninguém agiu" = conversa ainda 'humano' com motivo 'pre_qualificacao_pendente_revisao' (assumir,
-- responder pelo painel ou pelo celular trocam o motivo), lead sem responsável, ainda novo/contato
-- realizado e pendente, e pré-qualificação válida (não rejeitada, sem reação de atendimento no grupo).
-- Publicar o código (TS) ANTES de aplicar: o worker antigo não envia o 'modo' e o banco recusa o envio.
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

CREATE OR REPLACE FUNCTION public.mimo_agente_pos_encaminhamento(_conversa uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.mimo_agente_conversas c
    JOIN public.mimo_leads l ON l.id = c.lead_id AND l.empresa_id = c.empresa_id
    WHERE c.id = _conversa AND NOT c.piloto
      AND c.estado = 'humano' AND c.motivo = 'pre_qualificacao_pendente_revisao'
      AND l.responsavel_id IS NULL
      AND l.etapa IN ('novo', 'contato_realizado') AND l.qualificacao = 'pendente'
      AND public.mimo_lead_prequalificado_ia(c.empresa_id, c.lead_id)
      -- Completion rewrites the queue row's motivo; the authorized result keeps the mode.
      AND (SELECT count(*) FROM public.mimo_agente_fila q
           WHERE q.conversa_id = c.id AND q.estado = 'enviada' AND q.resultado->>'modo' = 'pos_encaminhamento') < 3
  );
$$;
REVOKE ALL ON FUNCTION public.mimo_agente_pos_encaminhamento(uuid) FROM PUBLIC, anon, authenticated;

DO $migration$
DECLARE d text;
BEGIN
  -- 1) entrada: conversa encaminhada e intocada pela equipe volta a ter a mensagem na fila.
  d := pg_get_functiondef('public.mimo_agente_enfileirar'::regproc);
  d := pg_temp.mimo_trocar(d,
    $t$IF c.estado<>'agente' OR cfg.modo='desativado' OR v IS NULL THEN RETURN; END IF;$t$,
    $t$IF c.estado='humano' AND cfg.modo<>'desativado' AND v IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM public.mimo_agente_fila WHERE conversa_id=c.id AND estado IN ('enviando','incerta'))
   AND public.mimo_agente_pos_encaminhamento(c.id) THEN
  -- Fixed answers only, after the handoff (mimo-agente-pos-encaminhamento.ts); the conversation stays with the team.
  INSERT INTO public.mimo_agente_fila(empresa_id,conversa_id,sequencia,versao,inicio_em,executar_em,motivo)
  VALUES(c.empresa_id,c.id,seq,cfg.publicada,clock_timestamp(),clock_timestamp()+interval '60 seconds','pos_encaminhamento');
  RETURN;
 END IF;
 IF c.estado<>'agente' OR cfg.modo='desativado' OR v IS NULL THEN RETURN; END IF;$t$, 1);
  EXECUTE d;

  -- 2) worker.
  d := pg_get_functiondef('public.mimo_agente_worker'::regproc);
  -- 2a) a fila 'pos_encaminhamento' vale com a conversa ainda com a equipe e elegível.
  d := pg_temp.mimo_trocar(d,
    $t$ AND c.estado='agente' AND c.sequencia=f.sequencia AND $t$,
    $t$ AND (c.estado='agente' OR (f.motivo='pos_encaminhamento' AND c.estado='humano' AND public.mimo_agente_pos_encaminhamento(c.id))) AND c.sequencia=f.sequencia AND $t$, 1);
  -- 2b) a tarefa avisa o código que só respostas fixas valem.
  d := pg_temp.mimo_trocar(d,
    $t$'vinculo',c.vinculo_id,'config',v,'dados',c.dados,'mensagens',msgs,$t$,
    $t$'vinculo',c.vinculo_id,'config',v,'posEncaminhamento',f.motivo='pos_encaminhamento','dados',c.dados,'mensagens',msgs,$t$, 1);
  -- 2c) o limite de mensagens do agente não encaminha de novo nem troca o motivo (o teto é o da função).
  d := pg_temp.mimo_trocar(d,
    $t$IF (SELECT coalesce(sum(q.geracoes),0) FROM public.mimo_agente_fila q WHERE q.conversa_id=c.id$t$,
    $t$IF f.motivo IS DISTINCT FROM 'pos_encaminhamento' AND (SELECT coalesce(sum(q.geracoes),0) FROM public.mimo_agente_fila q WHERE q.conversa_id=c.id$t$, 1);
  -- 2d) autorização: só resposta fixa, sem anexo, sem encaminhar, conversa com a equipe; e nunca
  --     esse modo numa fila comum.
  d := pg_temp.mimo_trocar(d,
    $t$IF NOT coalesce(permitido,false) OR f.estado<>'reservada' OR f.reservada_em<clock_timestamp()-interval '3 minutes' THEN RETURN 'false'; END IF;$t$,
    $t$IF NOT coalesce(permitido,false) OR f.estado<>'reservada' OR f.reservada_em<clock_timestamp()-interval '3 minutes' THEN RETURN 'false'; END IF;
  IF (f.motivo='pos_encaminhamento') IS DISTINCT FROM (_p->'resultado'->>'modo' IS NOT DISTINCT FROM 'pos_encaminhamento')
   OR (f.motivo='pos_encaminhamento' AND (_p->'resultado'->>'estado' IS DISTINCT FROM 'humano'
    OR _p->'resultado'->'encaminhar' IS DISTINCT FROM 'false'::jsonb OR _p->'resultado'->>'materialId' IS NOT NULL)) THEN RETURN 'false'; END IF;$t$, 1);
  -- 2e) envio confirmado: a conversa fica exatamente como o encaminhamento deixou.
  d := pg_temp.mimo_trocar(d,
    $t$UPDATE public.mimo_agente_conversas SET dados=coalesce(f.resultado->'dados',dados),resumo=coalesce(f.resultado->>'resumo',resumo),$t$,
    $t$IF f.resultado->>'modo'='pos_encaminhamento' THEN
    f.resultado := coalesce(f.resultado,'{}'::jsonb)||jsonb_build_object('estado',c.estado,'motivo',c.motivo,'resumo',c.resumo,'dados',c.dados);
   END IF;
   UPDATE public.mimo_agente_conversas SET dados=coalesce(f.resultado->'dados',dados),resumo=coalesce(f.resultado->>'resumo',resumo),$t$, 1);
  EXECUTE d;

  -- 3) grupo: resposta fixa depois do encaminhamento não é um novo encaminhamento.
  d := pg_get_functiondef('public.mimo_agente_encaminhar_grupo'::regproc);
  d := pg_temp.mimo_trocar(d,
    $t$OR f.resultado->>'estado' IS DISTINCT FROM 'humano' THEN RETURN NULL; END IF;$t$,
    $t$OR f.resultado->>'estado' IS DISTINCT FROM 'humano' OR f.resultado->>'modo'='pos_encaminhamento' THEN RETURN NULL; END IF;$t$, 1);
  EXECUTE d;
END
$migration$;

COMMIT;
NOTIFY pgrst, 'reload schema';
