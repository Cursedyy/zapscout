-- Apply after a verified backup. Not applied by publishing. Applied by hand on 01/12/2026 together
-- with 0071 (both outside the drizzle journal).
-- MiMo lead record filled by the agent: a company name with no letters at all (WhatsApp names such
-- as emojis only) is also replaced by the name the lead gave, like a bare phone number. Same function
-- body as 0071 otherwise; re-runs the fill for existing conversations.
CREATE OR REPLACE FUNCTION public.mimo_agente_preencher_lead(_conversa uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_agente_conversas; l public.mimo_leads;
 nome text; estado text; ramo text; interesse text; r text; perfil text;
 novo_nome_contato text; novo_nome_empresa text; novo_estado text; novo_ramo text; novo_perfil text;
BEGIN
 SELECT * INTO c FROM public.mimo_agente_conversas WHERE id = _conversa;
 IF c.id IS NULL OR c.piloto OR c.lead_id IS NULL THEN RETURN false; END IF;
 SELECT * INTO l FROM public.mimo_leads WHERE id = c.lead_id AND empresa_id = c.empresa_id FOR UPDATE;
 IF l.id IS NULL THEN RETURN false; END IF;
 nome := left(btrim(regexp_replace(coalesce(c.dados->'nome'->>'valor',''), '\s+', ' ', 'g')), 200);
 estado := public.mimo_uf_de_texto(c.dados->'cidade_uf'->>'valor');
 ramo := left(btrim(regexp_replace(coalesce(c.dados->'estabelecimento'->>'valor',''), '\s+', ' ', 'g')), 200);
 interesse := lower(coalesce(c.dados->'revenda'->>'valor',''));
 -- "Outro"/"Outro ramo" is a button, not a branch.
 IF lower(ramo) ~ '^outros?( ramos?)?[.!]*$' THEN ramo := ''; END IF;

 novo_nome_contato := l.nome_contato; novo_nome_empresa := l.nome_empresa;
 novo_estado := l.estado; novo_ramo := l.ramo; novo_perfil := l.perfil;
 IF length(nome) >= 2 AND nome IS DISTINCT FROM l.nome_contato AND NOT public.mimo_lead_campo_manual(l.id,'nome_contato') THEN
  novo_nome_contato := nome;
 END IF;
 IF length(nome) >= 2 AND (l.nome_empresa = coalesce(l.telefone_normalizado,'') OR l.nome_empresa = l.telefone
      OR l.nome_empresa !~ '[[:alpha:]]')
    AND NOT public.mimo_lead_campo_manual(l.id,'nome_empresa') THEN
  novo_nome_empresa := nome;
 END IF;
 IF estado <> '' AND estado IS DISTINCT FROM l.estado AND NOT public.mimo_lead_campo_manual(l.id,'estado') THEN
  novo_estado := estado;
 END IF;
 IF length(ramo) >= 2 AND ramo IS DISTINCT FROM l.ramo AND NOT public.mimo_lead_campo_manual(l.id,'ramo') THEN
  novo_ramo := ramo;
 END IF;
 -- Perfil follows the branch the record ends up with, so a branch the team typed is never contradicted.
 r := lower(translate(novo_ramo,'ÁÀÂÃÉÊÍÓÔÕÚÇáàâãéêíóôõúç','AAAAEEIOOOUCaaaaeeiooouc'));
 perfil := CASE
  WHEN c.motivo = 'representacao' THEN 'representante'
  WHEN interesse ~ 'distribu' OR r ~ 'distribu' THEN 'distribuidor'
  WHEN r ~ 'empori' THEN 'emporio'
  WHEN r ~ '(super|mini)?mercad|mercearia|atacarejo|hortifruti' THEN 'supermercado'
  WHEN r ~ 'farmac|drogaria' THEN 'farmacia'
 END;
 IF perfil IS NOT NULL AND perfil <> l.perfil AND NOT public.mimo_lead_campo_manual(l.id,'perfil') THEN
  novo_perfil := perfil;
 END IF;

 IF novo_nome_contato IS NOT DISTINCT FROM l.nome_contato AND novo_nome_empresa IS NOT DISTINCT FROM l.nome_empresa
    AND novo_estado IS NOT DISTINCT FROM l.estado AND novo_ramo IS NOT DISTINCT FROM l.ramo
    AND novo_perfil IS NOT DISTINCT FROM l.perfil THEN
  RETURN false;
 END IF;
 BEGIN
  PERFORM set_config('mimo.lead_agente', 'on', true);
  UPDATE public.mimo_leads SET nome_contato = novo_nome_contato, nome_empresa = novo_nome_empresa,
   estado = novo_estado, ramo = novo_ramo, perfil = novo_perfil
  WHERE id = l.id;
  PERFORM set_config('mimo.lead_agente', 'off', true);
 EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('mimo.lead_agente', 'off', true);
  RAISE WARNING 'mimo_agente_preencher_lead %: %', l.id, SQLERRM;
  RETURN false;
 END;
 RETURN true;
END $$;
DO $backfill$
DECLARE x record;
BEGIN
 FOR x IN SELECT id FROM public.mimo_agente_conversas WHERE lead_id IS NOT NULL AND NOT piloto AND dados <> '{}'::jsonb LOOP
  BEGIN
   PERFORM public.mimo_agente_preencher_lead(x.id);
  EXCEPTION WHEN OTHERS THEN
   RAISE WARNING 'backfill %: %', x.id, SQLERRM;
  END;
 END LOOP;
END $backfill$;
