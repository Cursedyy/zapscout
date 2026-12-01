-- Apply after a verified backup. Not applied by publishing.
-- MiMo: what the lead tells the attendance agent (name, state, branch) fills the lead record in the
-- leads panel automatically. Rules:
--  * new lead columns estado (state, UF abbreviation when recognizable) and ramo (branch, lead's words);
--  * a field the team typed (manual registration or manual edit, recorded in mimo_lead_historico with
--    alterado_por) is never overwritten; empty or automatic fields follow the agent's latest data;
--  * nome_empresa is replaced only while it is still the bare phone number (no WhatsApp name);
--  * perfil is derived only from an explicit branch/subject (empório, mercado, farmácia, distribuidor,
--    representante); anything else keeps the current perfil;
--  * stage, qualification and owner are never touched (pre-qualification stays under human review);
--  * a failure here never blocks the agent: the sync is skipped with a warning.
ALTER TABLE public.mimo_leads
 ADD COLUMN IF NOT EXISTS estado text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS ramo text NOT NULL DEFAULT '';
ALTER TABLE public.mimo_leads
 ADD CONSTRAINT mimo_leads_estado_tamanho_chk CHECK (length(estado) <= 100),
 ADD CONSTRAINT mimo_leads_ramo_tamanho_chk CHECK (length(ramo) <= 200);

-- "SP", "sp.", "Indaiatuba - SP", "Rio de janeiro", "Espírito santo" -> UF; anything else kept as typed.
CREATE OR REPLACE FUNCTION public.mimo_uf_de_texto(_texto text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=public,pg_temp AS $$
DECLARE
 t text := lower(translate(btrim(coalesce(_texto,'')),
   'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç',
   'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc'));
 siglas text[] := ARRAY['ac','al','ap','am','ba','ce','df','es','go','ma','mt','ms','mg','pa','pb','pr','pe','pi','rj','rn','rs','ro','rr','sc','sp','se','to'];
 nomes text[] := ARRAY['acre','alagoas','amapa','amazonas','bahia','ceara','distrito federal','espirito santo','goias','maranhao',
   'mato grosso','mato grosso do sul','minas gerais','para','paraiba','parana','pernambuco','piaui','rio de janeiro',
   'rio grande do norte','rio grande do sul','rondonia','roraima','santa catarina','sao paulo','sergipe','tocantins'];
 achado text; tamanho int := 0; i int; s text;
BEGIN
 IF t = '' THEN RETURN ''; END IF;
 -- Longest full state name wins ("mato grosso do sul" over "mato grosso", "rio grande do sul" over "rio").
 FOR i IN 1..array_length(nomes,1) LOOP
  -- "para" is also a common word ("vendo para SP"): only as the whole answer or after a city.
  IF nomes[i] = 'para' AND t !~ '(^|[-/,(]\s*)para[.)\s]*$' THEN CONTINUE; END IF;
  IF t ~ ('(^|[^a-z])' || nomes[i] || '($|[^a-z])') AND length(nomes[i]) > tamanho THEN
   achado := siglas[i]; tamanho := length(nomes[i]);
  END IF;
 END LOOP;
 IF achado IS NOT NULL THEN RETURN upper(achado); END IF;
 -- A lone abbreviation, or one at the end after a city ("Indaiatuba - SP", "Campinas/SP").
 s := substring(t FROM '(?:^|[\s/,(-])([a-z]{2})[.)\s]*$');
 IF s = ANY(siglas) THEN RETURN upper(s); END IF;
 RETURN left(btrim(_texto), 100);
END $$;

-- Same audit as 0008. A fill made by the agent sync is recorded with no author even when a member's
-- panel action (e.g. "assumir") triggered it, so it is never mistaken for a manual edit.
CREATE OR REPLACE FUNCTION public.mimo_lead_auditar() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE autor uuid := CASE WHEN current_setting('mimo.lead_agente', true) = 'on' THEN NULL ELSE auth.uid() END;
BEGIN
 IF TG_OP='INSERT' THEN
  INSERT INTO public.mimo_lead_historico(empresa_id,lead_id,alterado_por,acao,atual) VALUES(NEW.empresa_id,NEW.id,autor,'cadastro',to_jsonb(NEW));
 ELSIF (to_jsonb(OLD)-'updated_at') IS DISTINCT FROM (to_jsonb(NEW)-'updated_at') THEN
  INSERT INTO public.mimo_lead_historico(empresa_id,lead_id,alterado_por,acao,anterior,atual) VALUES(NEW.empresa_id,NEW.id,autor,'edicao',to_jsonb(OLD),to_jsonb(NEW));
 END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.mimo_lead_auditar() FROM PUBLIC,anon,authenticated;

-- True when the team typed this field: manual registration with a value, or a manual change of it.
CREATE OR REPLACE FUNCTION public.mimo_lead_campo_manual(_lead uuid, _campo text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT EXISTS (
  SELECT 1 FROM public.mimo_lead_historico h
  WHERE h.lead_id = _lead AND h.alterado_por IS NOT NULL AND (
   -- The form's default perfil "outro" is not a choice.
   (h.acao = 'cadastro' AND coalesce(h.atual->>_campo,'') NOT IN ('', CASE WHEN _campo = 'perfil' THEN 'outro' ELSE '' END)) OR
   (h.acao <> 'cadastro' AND h.anterior IS NOT NULL AND (h.anterior->>_campo) IS DISTINCT FROM (h.atual->>_campo))
  )
 );
$$;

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
 IF length(nome) >= 2 AND (l.nome_empresa = coalesce(l.telefone_normalizado,'') OR l.nome_empresa = l.telefone)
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
REVOKE ALL ON FUNCTION public.mimo_agente_preencher_lead(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_agente_preencher_lead(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.mimo_lead_campo_manual(uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.mimo_agente_conversa_preencher_lead()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 BEGIN
  PERFORM public.mimo_agente_preencher_lead(NEW.id);
 EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'mimo_agente_conversa_preencher_lead %: %', NEW.id, SQLERRM;
 END;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.mimo_agente_conversa_preencher_lead() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS mimo_agente_conversa_preencher_lead ON public.mimo_agente_conversas;
CREATE TRIGGER mimo_agente_conversa_preencher_lead
 AFTER INSERT OR UPDATE OF dados, motivo, lead_id ON public.mimo_agente_conversas
 FOR EACH ROW WHEN (NEW.lead_id IS NOT NULL AND NOT NEW.piloto)
 EXECUTE FUNCTION public.mimo_agente_conversa_preencher_lead();

-- Backfill: every existing real conversation fills its lead under the same rules.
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
