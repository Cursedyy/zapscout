-- Prepared only. Apply through the official migrator after CEO approval.
-- Human sends must use the actor's confirmed closing line; entry remains IA-only.
DO $migration$
DECLARE
  fn text;
BEGIN
  fn := pg_get_functiondef('public.mimo_conversa_comercial(uuid,uuid,uuid,text,jsonb)'::regprocedure);
  IF fn IS NULL OR fn NOT LIKE '%linha_pessoal_disponivel%' THEN
    RAISE EXCEPTION 'RPC mimo_conversa_comercial ausente ou incompatível; revise a migração';
  END IF;
  IF position('papel_ator IN (''administrador'',''gestor'',''vendedor'')' IN fn) > 0 THEN RETURN; END IF;
  IF position('ARRAY[''vendedor'']::public.empresa_papel[]' IN fn) = 0
    OR position('IF papel_ator = ''vendedor'' THEN' IN fn) = 0
    OR position('CASE WHEN papel_ator = ''vendedor'' THEN v.id' IN fn) = 0
    THEN RAISE EXCEPTION 'RPC sem os três trechos esperados; revise manualmente'; END IF;
  fn := replace(fn, 'ARRAY[''vendedor'']::public.empresa_papel[]', 'ARRAY[''administrador'',''gestor'',''vendedor'']::public.empresa_papel[]');
  fn := replace(fn, 'IF papel_ator = ''vendedor'' THEN', 'IF papel_ator IN (''administrador'',''gestor'',''vendedor'') THEN');
  fn := replace(fn, 'CASE WHEN papel_ator = ''vendedor'' THEN v.id', 'CASE WHEN papel_ator IN (''administrador'',''gestor'',''vendedor'') THEN v.id');
  fn := replace(fn, 'CASE WHEN papel_ator = ''vendedor'' THEN jsonb_build_object(''vinculoPessoal'',v.id)', 'CASE WHEN papel_ator IN (''administrador'',''gestor'',''vendedor'') THEN jsonb_build_object(''vinculoPessoal'',v.id)');
  IF position('IF papel_ator = ''vendedor'' THEN' IN fn) > 0
    OR position('ARRAY[''vendedor'']::public.empresa_papel[]' IN fn) > 0
    THEN RAISE EXCEPTION 'RPC não foi totalmente atualizada'; END IF;
  fn := replace(fn, 'AND instancia_id IS NULL AND finalidade = ''fechamento''', 'AND finalidade = ''fechamento'' AND (instancia_id IS NULL OR instancia_id IN (SELECT id FROM public.uazapi_instancias WHERE user_id=_ator AND tipo=''secundaria''))');
  fn := replace(fn, 'p.uazapi_instance_token', 'coalesce(p.uazapi_instance_token,(SELECT i.token FROM public.uazapi_instancias i WHERE i.id=v.instancia_id AND i.user_id=_ator AND i.tipo=''secundaria''))');
  EXECUTE fn;
END $migration$;

DO $migration$
DECLARE fn text; old text; new text;
BEGIN
  FOREACH old IN ARRAY ARRAY[
    'public.mimo_receber_whatsapp(uuid,uuid,text,text,text,text,text,timestamptz,boolean,jsonb)',
    'public.mimo_receber_whatsapp_comercial(uuid,uuid,text,text,text,text,text,timestamptz,boolean)'
  ] LOOP
    fn := pg_get_functiondef(old::regprocedure);
    IF position('papel=''vendedor''' IN fn) = 0 THEN RAISE EXCEPTION 'RPC % sem guarda vendedor esperada', old; END IF;
    new := replace(fn, 'papel=''vendedor''', 'papel IN (''administrador'',''gestor'',''vendedor'')');
    new := replace(new, 'ARRAY[''vendedor'']::public.empresa_papel[]', 'ARRAY[''administrador'',''gestor'',''vendedor'']::public.empresa_papel[]');
    new := replace(new, 'binding.instancia_id IS NULL AND binding.finalidade IS NOT DISTINCT FROM ''fechamento''', 'binding.finalidade IS NOT DISTINCT FROM ''fechamento'' AND (binding.instancia_id IS NULL OR EXISTS (SELECT 1 FROM public.uazapi_instancias i WHERE i.id=binding.instancia_id AND i.user_id=_owner AND i.tipo=''secundaria''))');
    new := replace(new, 'v.instancia_id IS NULL OR v.finalidade IS DISTINCT FROM ''fechamento''', 'v.finalidade IS DISTINCT FROM ''fechamento'' OR (v.instancia_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.uazapi_instancias i WHERE i.id=v.instancia_id AND i.user_id=_owner AND i.tipo=''secundaria''))');
    IF new = fn THEN RAISE EXCEPTION 'RPC % não foi alterada', old; END IF;
    EXECUTE new;
  END LOOP;
END $migration$;

CREATE OR REPLACE FUNCTION public.mimo_bloquear_fechamento_entrada()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.empresa_id::text||public.mimo_normalizar_telefone(NEW.numero_comercial),0));
  IF NEW.ativo AND NEW.finalidade='fechamento' AND EXISTS (
    SELECT 1 FROM public.mimo_whatsapp_vinculos e
    WHERE e.empresa_id=NEW.empresa_id AND e.ativo AND e.finalidade='entrada'
      AND public.mimo_normalizar_telefone(e.numero_comercial)=public.mimo_normalizar_telefone(NEW.numero_comercial)
      AND e.id IS DISTINCT FROM NEW.id
  ) THEN RAISE EXCEPTION 'Linha de fechamento não pode usar o número da entrada'; END IF;
  IF NEW.ativo AND (NEW.finalidade IS NULL OR NEW.finalidade='entrada') AND EXISTS (
    SELECT 1 FROM public.mimo_whatsapp_vinculos f
    WHERE f.empresa_id=NEW.empresa_id AND f.ativo AND f.finalidade='fechamento'
      AND public.mimo_normalizar_telefone(f.numero_comercial)=public.mimo_normalizar_telefone(NEW.numero_comercial)
      AND f.id IS DISTINCT FROM NEW.id
  ) THEN RAISE EXCEPTION 'Linha de entrada não pode usar o número do fechamento'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS mimo_bloquear_fechamento_entrada ON public.mimo_whatsapp_vinculos;
CREATE TRIGGER mimo_bloquear_fechamento_entrada BEFORE INSERT OR UPDATE ON public.mimo_whatsapp_vinculos
FOR EACH ROW EXECUTE FUNCTION public.mimo_bloquear_fechamento_entrada();

DO $migration$
DECLARE fn text;
BEGIN
  fn := pg_get_functiondef('public.mimo_comercial_vincular(uuid,uuid,uuid,text,text,text)'::regprocedure);
  IF position('papel::text=''administrador''' IN fn)=0 THEN RAISE EXCEPTION 'mimo_comercial_vincular sem guarda esperada'; END IF;
  EXECUTE replace(fn, 'papel::text=''administrador''', '(papel::text=''administrador'' OR (papel::text=''gestor'' AND _finalidade=''fechamento''))');
END $migration$;
NOTIFY pgrst, 'reload schema';
