-- Imagem por campanha de disparo. Aplicar DEPOIS da 0098. Nada é enviado por esta migração.
--  * imagem_path: arquivo no bucket privado; vazio = campanha só de texto, como antes.
--  * mimo_disparo_campanha_imagem: põe, troca ou tira a imagem (só administrador, com auditoria).
--  * mimo_disparo_fila_dividir: igual à 0098, e as campanhas novas levam a mesma imagem.
--  * mimo_redes_eco: igual à 0096, e reconhece o eco da própria campanha com imagem (senão o agente
--    das redes acharia que a equipe assumiu a conversa).
ALTER TABLE public.mimo_prospeccao_campanhas ADD COLUMN IF NOT EXISTS imagem_path text
 CHECK (imagem_path IS NULL OR length(imagem_path) BETWEEN 10 AND 300);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('mimo-disparo-imagens', 'mimo-disparo-imagens', false, 5242880, ARRAY['image/jpeg','image/png'])
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.mimo_disparo_campanha_imagem(_empresa uuid, _usuario uuid, _campanha uuid, _path text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas; p text := nullif(btrim(coalesce(_path,'')), '');
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 c := public.mimo_disparo_campanha_travar(_empresa, _campanha);
 -- A campanha ligada não muda de arte no meio do envio: quem troca confere e liga de novo.
 IF c.estado <> 'pausada' THEN RAISE EXCEPTION 'Pause a campanha antes de mudar a imagem'; END IF;
 -- O arquivo é sempre o da própria campanha.
 IF p IS NOT NULL AND p !~ ('^' || _empresa || '/' || _campanha || '/[0-9a-f-]{36}\.(jpg|png)$') THEN
  RAISE EXCEPTION 'Imagem inválida';
 END IF;
 IF c.imagem_path IS NOT DISTINCT FROM p THEN RETURN jsonb_build_object('alterado', false); END IF;
 UPDATE public.mimo_prospeccao_campanhas SET imagem_path = p, updated_at = clock_timestamp() WHERE id = c.id;
 PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'campanha_imagem', c.id,
  left('Campanha "' || c.nome || '": ' || CASE WHEN p IS NULL THEN 'imagem retirada' WHEN c.imagem_path IS NULL THEN 'imagem incluída' ELSE 'imagem trocada' END, 300),
  jsonb_build_object('imagem_path', c.imagem_path), jsonb_build_object('imagem_path', p));
 RETURN jsonb_build_object('alterado', true);
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_campanha_imagem(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_campanha_imagem(uuid, uuid, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_disparo_fila_dividir(_empresa uuid, _usuario uuid, _campanha uuid, _vinculos uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas; chips uuid[]; v uuid; ch public.mimo_whatsapp_vinculos; alvo uuid[] := '{}';
 nova uuid; n int; fila int; partes jsonb := '[]'::jsonb; apelido text;
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 SELECT array_agg(DISTINCT x) INTO chips FROM unnest(_vinculos) x WHERE x IS NOT NULL;
 n := coalesce(cardinality(chips), 0);
 IF n < 2 OR n > 10 THEN RAISE EXCEPTION 'Escolha de 2 a 10 chips'; END IF;
 c := public.mimo_disparo_campanha_travar(_empresa, _campanha);
 SELECT count(*) INTO fila FROM public.mimo_prospeccao_envios WHERE campanha_id = c.id AND estado = 'pendente';
 IF fila < n THEN RAISE EXCEPTION 'A fila tem só % contato(s)', fila; END IF;
 -- Ordem estável dos chips: o da campanha primeiro (fica com a 1ª parte), depois pela conexão.
 SELECT array_agg(x ORDER BY (x = c.vinculo_id) DESC, w.confirmado_em, x) INTO chips
 FROM unnest(chips) x JOIN public.mimo_whatsapp_vinculos w ON w.id = x;
 IF coalesce(cardinality(chips), 0) <> n THEN RAISE EXCEPTION 'Chip de disparo não encontrado'; END IF;
 FOREACH v IN ARRAY chips LOOP
  ch := public.mimo_disparo_chip_utilizavel(_empresa, v);
  IF v = c.vinculo_id THEN alvo := array_append(alvo, c.id); CONTINUE; END IF;
  SELECT nullif(d.apelido, '') INTO apelido FROM public.mimo_disparo_chips d WHERE d.vinculo_id = v;
  INSERT INTO public.mimo_prospeccao_campanhas(empresa_id, nome, mensagem, vinculo_id, limite_diario, estado, filtros, janela, imagem_path, criado_por)
  VALUES (_empresa, left(c.nome, 90) || ' · ' || coalesce(apelido, 'final ' || public.mimo_disparo_final(ch.numero_comercial)),
   c.mensagem, v, c.limite_diario, 'pausada', c.filtros, c.janela, c.imagem_path, _usuario)
  RETURNING id INTO nova;
  alvo := array_append(alvo, nova);
 END LOOP;
 WITH f AS (
  SELECT s.id, (row_number() OVER (ORDER BY s.ordem) - 1) % n + 1 AS parte
  FROM public.mimo_prospeccao_envios s WHERE s.campanha_id = c.id AND s.estado = 'pendente'
 )
 UPDATE public.mimo_prospeccao_envios e SET campanha_id = alvo[f.parte]
 FROM f WHERE e.id = f.id AND alvo[f.parte] <> c.id;
 SELECT jsonb_agg(jsonb_build_object('campanha', a, 'na_fila',
   (SELECT count(*) FROM public.mimo_prospeccao_envios s WHERE s.campanha_id = a AND s.estado = 'pendente')) ORDER BY i)
 INTO partes FROM unnest(alvo) WITH ORDINALITY u(a, i);
 PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'fila_dividir', c.id,
  left('Fila de "' || c.nome || '" (' || fila || ') dividida entre ' || n || ' chips; novas campanhas nascem pausadas', 300),
  jsonb_build_object('na_fila', fila), jsonb_build_object('partes', partes));
 RETURN jsonb_build_object('partes', partes);
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_fila_dividir(uuid, uuid, uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_fila_dividir(uuid, uuid, uuid, uuid[]) TO service_role;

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
  -- Campanha com imagem: o eco chega como "[imagem] legenda".
  OR regexp_replace(t, '^\[imagem\] ', '') = regexp_replace(btrim(e.texto), '\s+', ' ', 'g')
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

NOTIFY pgrst, 'reload schema';
