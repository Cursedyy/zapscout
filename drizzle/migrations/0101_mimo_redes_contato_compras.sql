-- Agente das redes também responde o contato de compras que a loja indicou (pedido do usuário em
-- 17/12/2026: a compradora da Bio Mundo respondeu com áudio e ninguém respondeu). Antes, a resposta
-- dele virava só lead comum. Agora vira uma conversa própria do agente das redes, ligada à conversa
-- da loja (origem_id) e ao mesmo envio da campanha (unidade, campanha e autor na Carteira).
-- O lead comum continua sendo criado pelo webhook, como antes.

ALTER TABLE public.mimo_redes_conversas ADD COLUMN IF NOT EXISTS origem_id uuid
 REFERENCES public.mimo_redes_conversas(id) ON DELETE CASCADE;
-- Um envio tem uma conversa da loja e, no máximo, uma do contato de compras.
ALTER TABLE public.mimo_redes_conversas DROP CONSTRAINT IF EXISTS mimo_redes_conversas_envio_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS mimo_redes_conversas_envio_loja
 ON public.mimo_redes_conversas (envio_id) WHERE origem_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS mimo_redes_conversas_origem
 ON public.mimo_redes_conversas (origem_id) WHERE origem_id IS NOT NULL;

-- Conversa de quem escreveu para o chip: a da loja (pelo envio da campanha) ou, sem envio, a do
-- contato de compras que este chip já chamou. Com _criar, cria a conversa na primeira mensagem.
CREATE OR REPLACE FUNCTION public.mimo_redes_conversa_de(_vinculo uuid, _telefone text, _criar boolean)
RETURNS public.mimo_redes_conversas LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE e public.mimo_prospeccao_envios; o public.mimo_redes_conversas; c public.mimo_redes_conversas;
BEGIN
 e := public.mimo_redes_envio(_vinculo, _telefone);
 IF e.id IS NOT NULL THEN
  IF _criar THEN
   PERFORM pg_advisory_xact_lock(hashtext('mimo_redes:' || e.id::text));
   INSERT INTO public.mimo_redes_conversas(empresa_id, envio_id, vinculo_id, unidade_id, telefone)
   VALUES (e.empresa_id, e.id, _vinculo, e.unidade_id, _telefone)
   ON CONFLICT (envio_id) WHERE origem_id IS NULL DO NOTHING;
  END IF;
  SELECT * INTO c FROM public.mimo_redes_conversas WHERE envio_id = e.id AND origem_id IS NULL FOR UPDATE;
  RETURN c;
 END IF;
 SELECT x.* INTO o FROM public.mimo_redes_conversas x
 WHERE x.vinculo_id = _vinculo AND x.origem_id IS NULL AND x.compras_chamado_em IS NOT NULL
   AND x.contato_compras->>'telefone' = ANY(public.mimo_prospeccao_telefones(_telefone))
 ORDER BY x.compras_chamado_em DESC LIMIT 1;
 IF o.id IS NULL THEN RETURN NULL; END IF;
 IF _criar THEN
  PERFORM pg_advisory_xact_lock(hashtext('mimo_redes:compras:' || o.id::text));
  INSERT INTO public.mimo_redes_conversas(empresa_id, envio_id, vinculo_id, unidade_id, telefone, origem_id)
  VALUES (o.empresa_id, o.envio_id, _vinculo, o.unidade_id, _telefone, o.id)
  ON CONFLICT (origem_id) WHERE origem_id IS NOT NULL DO NOTHING;
 END IF;
 SELECT * INTO c FROM public.mimo_redes_conversas WHERE origem_id = o.id FOR UPDATE;
 RETURN c;
END $$;
REVOKE ALL ON FUNCTION public.mimo_redes_conversa_de(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_conversa_de(uuid, text, boolean) TO service_role;

-- Igual à 0094, buscando a conversa por mimo_redes_conversa_de.
CREATE OR REPLACE FUNCTION public.mimo_redes_receber(_vinculo uuid, _telefone text, _message_id text, _texto text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.mimo_whatsapp_vinculos; c public.mimo_redes_conversas; ok int;
BEGIN
 SELECT * INTO v FROM public.mimo_whatsapp_vinculos WHERE id = _vinculo;
 IF v.id IS NULL OR NOT v.ativo OR v.instancia_id IS NULL OR v.finalidade IS DISTINCT FROM 'entrada'
  OR _telefone IS NULL OR _telefone !~ '^55[1-9][0-9][0-9]{8,9}$' THEN
  RETURN jsonb_build_object('registrada', false, 'motivo', 'fora_da_prospeccao');
 END IF;
 IF EXISTS (SELECT 1 FROM public.mimo_prospeccao_saidas s WHERE s.empresa_id = v.empresa_id AND s.telefone = ANY(public.mimo_prospeccao_telefones(_telefone))) THEN
  RETURN jsonb_build_object('registrada', false, 'motivo', 'saiu');
 END IF;
 c := public.mimo_redes_conversa_de(v.id, _telefone, true);
 IF c.id IS NULL THEN RETURN jsonb_build_object('registrada', false, 'motivo', 'fora_da_prospeccao'); END IF;
 INSERT INTO public.mimo_redes_mensagens(conversa_id, direcao, texto, message_id)
 VALUES (c.id, 'recebida', left(coalesce(_texto,''), 4000), left(_message_id, 200))
 ON CONFLICT (conversa_id, message_id) DO NOTHING;
 GET DIAGNOSTICS ok = ROW_COUNT;
 IF ok = 0 THEN RETURN jsonb_build_object('registrada', true, 'nova', false); END IF;
 UPDATE public.mimo_redes_conversas SET
  proxima_em = CASE WHEN estado = 'agente' THEN clock_timestamp() + interval '50 seconds' ELSE proxima_em END,
  tentativas = CASE WHEN estado = 'agente' THEN 0 ELSE tentativas END,
  updated_at = clock_timestamp()
 WHERE id = c.id;
 RETURN jsonb_build_object('registrada', true, 'nova', true, 'estado', c.estado);
END $$;

-- Igual à 0100, buscando a conversa por mimo_redes_conversa_de (sem criar).
CREATE OR REPLACE FUNCTION public.mimo_redes_eco(_vinculo uuid, _telefone text, _message_id text, _texto text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE e public.mimo_prospeccao_envios; c public.mimo_redes_conversas; t text; campanha text;
BEGIN
 IF _telefone IS NULL OR _telefone !~ '^55[1-9][0-9][0-9]{8,9}$' THEN RETURN jsonb_build_object('equipe', false); END IF;
 c := public.mimo_redes_conversa_de(_vinculo, _telefone, false);
 IF c.id IS NULL THEN RETURN jsonb_build_object('equipe', false); END IF;
 SELECT * INTO e FROM public.mimo_prospeccao_envios WHERE id = c.envio_id;
 -- A mensagem da campanha foi para a loja, não para o contato de compras.
 campanha := CASE WHEN c.origem_id IS NULL THEN regexp_replace(btrim(e.texto), '\s+', ' ', 'g') END;
 t := regexp_replace(btrim(coalesce(_texto,'')), '\s+', ' ', 'g');
 IF t = '' OR t = campanha
  -- Campanha com imagem: o eco chega como "[imagem] legenda".
  OR regexp_replace(t, '^\[imagem\] ', '') = campanha
  OR t = regexp_replace(btrim(coalesce(c.pendente,'')), '\s+', ' ', 'g')
  OR EXISTS (SELECT 1 FROM public.mimo_redes_mensagens m WHERE m.conversa_id = c.id AND m.direcao = 'enviada'
             AND (m.message_id = _message_id OR regexp_replace(btrim(m.texto), '\s+', ' ', 'g') = t))
  -- Anexo sem legenda legível: é o catálogo do agente se ele está enviando ou acabou de responder.
  OR (t ~ '^\[(anexo indisponivel|imagem|video|documento)\]$'
      AND (c.pendente IS NOT NULL
           OR EXISTS (SELECT 1 FROM public.mimo_redes_mensagens m WHERE m.conversa_id = c.id AND m.direcao = 'enviada'
                      AND m.created_at > clock_timestamp() - interval '2 minutes'))) THEN
  RETURN jsonb_build_object('equipe', false);
 END IF;
 INSERT INTO public.mimo_redes_mensagens(conversa_id, direcao, texto, message_id)
 VALUES (c.id, 'equipe', left(coalesce(_texto,''), 4000), left(_message_id, 200))
 ON CONFLICT (conversa_id, message_id) DO NOTHING;
 IF c.estado = 'agente' THEN
  UPDATE public.mimo_redes_conversas SET estado = 'equipe', motivo = 'A equipe respondeu pelo celular do chip.',
   proxima_em = NULL, updated_at = clock_timestamp() WHERE id = c.id;
 END IF;
 RETURN jsonb_build_object('equipe', true);
END $$;

-- Igual à 0099, mais: message_id das mensagens (transcrição de áudio), "compras" e, na conversa do
-- contato de compras, a mensagem com que o chip o chamou no lugar da mensagem da campanha.
CREATE OR REPLACE FUNCTION public.mimo_redes_reservar(_agora timestamptz DEFAULT clock_timestamp())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_redes_conversas; o public.mimo_redes_conversas; e public.mimo_prospeccao_envios;
 k public.mimo_prospeccao_campanhas; u public.mimo_carteira_unidades; abertura text; nome text; prefixo text;
 local timestamp := _agora AT TIME ZONE 'America/Sao_Paulo'; r uuid := gen_random_uuid();
BEGIN
 IF extract(isodow FROM local) = 7 OR extract(hour FROM local) < 8 OR extract(hour FROM local) >= 20 THEN RETURN NULL; END IF;
 -- Três tentativas sem conseguir enviar: passa para a equipe.
 UPDATE public.mimo_redes_conversas SET estado = 'equipe', motivo = 'O agente não conseguiu responder (3 tentativas).',
  proxima_em = NULL, reserva = NULL, pendente = NULL, updated_at = clock_timestamp()
 WHERE estado = 'agente' AND tentativas >= 3 AND proxima_em <= _agora;
 SELECT x.* INTO c FROM public.mimo_redes_conversas x
 WHERE x.estado = 'agente' AND x.proxima_em <= _agora
   AND (x.reserva IS NULL OR x.reservado_em < _agora - interval '3 minutes')
   AND public.mimo_redes_ligado(x.empresa_id, x.vinculo_id)
   AND NOT EXISTS (SELECT 1 FROM public.mimo_prospeccao_saidas s WHERE s.empresa_id = x.empresa_id
                   AND s.telefone = ANY(public.mimo_prospeccao_telefones(x.telefone)))
 ORDER BY x.proxima_em LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF c.id IS NULL THEN RETURN NULL; END IF;
 UPDATE public.mimo_redes_conversas SET reserva = r, reservado_em = _agora, tentativas = tentativas + 1 WHERE id = c.id;
 SELECT * INTO e FROM public.mimo_prospeccao_envios WHERE id = c.envio_id;
 SELECT * INTO k FROM public.mimo_prospeccao_campanhas WHERE id = e.campanha_id;
 SELECT * INTO u FROM public.mimo_carteira_unidades WHERE id = c.unidade_id;
 abertura := e.texto; nome := e.nome;
 IF c.origem_id IS NOT NULL THEN
  SELECT * INTO o FROM public.mimo_redes_conversas WHERE id = c.origem_id;
  nome := nullif(btrim(o.contato_compras->>'nome'), '');
  -- mimo_redes_compras_registrar (0095) guarda "Para <nome>: <texto>" na conversa da loja.
  prefixo := 'Para ' || coalesce(nome, 'o contato de compras') || ': ';
  abertura := NULL;
  SELECT substr(m.texto, length(prefixo) + 1) INTO abertura FROM public.mimo_redes_mensagens m
  WHERE m.conversa_id = o.id AND m.direcao = 'equipe' AND starts_with(m.texto, prefixo)
  ORDER BY m.created_at DESC LIMIT 1;
 END IF;
 RETURN jsonb_build_object(
  'id', c.id, 'reserva', r, 'empresa_id', c.empresa_id, 'vinculo_id', c.vinculo_id, 'telefone', c.telefone,
  'respostas', c.respostas, 'catalogo_enviado', c.catalogo_enviado, 'contato_compras', c.contato_compras,
  'compras', c.origem_id IS NOT NULL,
  'contato', nome, 'campanha', k.nome, 'mensagem_campanha', abertura, 'enviada_em', e.enviado_em,
  'unidade', jsonb_build_object('nome', coalesce(u.nome,''), 'rede', coalesce(u.rede,''), 'cidade', coalesce(u.cidade,''), 'uf', coalesce(u.uf,'')),
  'mensagens', coalesce((SELECT jsonb_agg(jsonb_build_object('direcao', m.direcao, 'texto', m.texto, 'em', m.created_at, 'message_id', m.message_id) ORDER BY m.created_at)
     FROM (SELECT * FROM public.mimo_redes_mensagens WHERE conversa_id = c.id ORDER BY created_at DESC LIMIT 40) m), '[]'::jsonb),
  'catalogo', (SELECT jsonb_build_object('id', mt.id, 'path', mt.path, 'mime', mt.mime) FROM public.mimo_agente_materiais mt
     WHERE mt.empresa_id = c.empresa_id AND mt.tipo = 'catalogo' AND mt.ativo ORDER BY mt.created_at DESC LIMIT 1)
 );
END $$;

NOTIFY pgrst, 'reload schema';
