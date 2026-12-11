-- Agente das redes: o eco do catálogo que o próprio agente envia (imagem ou PDF) chega pelo
-- webhook sem a legenda, como "[anexo indisponivel]" (ou [imagem]/[documento]/[video]). Na 0094
-- isso era lido como "a equipe respondeu pelo celular do chip" e o agente parava (11/12/2026,
-- Bio Mundo). Igual à 0094, mais: eco só de anexo enquanto o agente está enviando, ou até
-- 2 minutos depois de uma resposta dele, é do agente. Texto digitado pela equipe continua
-- parando o agente na hora, como antes. Aplicar DEPOIS da 0094. Nada é enviado.
CREATE OR REPLACE FUNCTION public.mimo_redes_eco(_vinculo uuid, _telefone text, _message_id text, _texto text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE e public.mimo_prospeccao_envios; c public.mimo_redes_conversas; t text;
BEGIN
 IF _telefone IS NULL OR _telefone !~ '^55[1-9][0-9][0-9]{8,9}$' THEN RETURN jsonb_build_object('equipe', false); END IF;
 e := public.mimo_redes_envio(_vinculo, _telefone);
 IF e.id IS NULL THEN RETURN jsonb_build_object('equipe', false); END IF;
 SELECT * INTO c FROM public.mimo_redes_conversas WHERE envio_id = e.id FOR UPDATE;
 IF c.id IS NULL THEN RETURN jsonb_build_object('equipe', false); END IF;
 t := regexp_replace(btrim(coalesce(_texto,'')), '\s+', ' ', 'g');
 IF t = '' OR t = regexp_replace(btrim(e.texto), '\s+', ' ', 'g')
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
REVOKE ALL ON FUNCTION public.mimo_redes_eco(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_eco(uuid, text, text, text) TO service_role;
