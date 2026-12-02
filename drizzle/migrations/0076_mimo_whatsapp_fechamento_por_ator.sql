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
  fn := replace(fn,
    'ARRAY[''vendedor'']::public.empresa_papel[]',
    'ARRAY[''administrador'',''gestor'',''vendedor'']::public.empresa_papel[]');
  fn := replace(fn, 'IF papel_ator = ''vendedor'' THEN',
    'IF papel_ator IN (''administrador'',''gestor'',''vendedor'') THEN');
  fn := replace(fn, 'CASE WHEN papel_ator = ''vendedor'' THEN v.id',
    'CASE WHEN papel_ator IN (''administrador'',''gestor'',''vendedor'') THEN v.id');
  EXECUTE fn;
END $migration$;

-- Closing bindings created by the connection screen are explicit and never
-- eligible for the automatic entry sender.
UPDATE public.mimo_whatsapp_vinculos
SET finalidade = 'fechamento'
WHERE finalidade IS NULL AND instancia_id IS NULL AND confirmado_por = owner_id;

NOTIFY pgrst, 'reload schema';
