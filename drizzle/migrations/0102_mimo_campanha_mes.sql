-- Campanha do mês (pedido do usuário, 18/12/2026): além do primeiro contato, que continua uma vez
-- só por telefone, uma campanha mensal para quem JÁ RESPONDEU ao nosso chip. Aplicar DEPOIS da 0101.
-- Nada é enviado por esta migração; as campanhas em andamento seguem iguais (inicio vazio).
--  * mimo_prospeccao_campanhas.inicio: dia em que a campanha do mês começa; vazio = primeiro contato.
--  * mimo_prospeccao_envios.mes: primeiro dia do mês. Um telefone recebe no máximo uma por mês.
--  * Continuam fora: quem pediu SAIR e unidade "Sem interesse" (conferidos de novo antes do envio).
--  * A campanha do mês passa na frente do primeiro contato no mesmo chip e termina com o mês.
ALTER TABLE public.mimo_prospeccao_campanhas ADD COLUMN IF NOT EXISTS inicio date;
ALTER TABLE public.mimo_prospeccao_envios ADD COLUMN IF NOT EXISTS mes date;
CREATE UNIQUE INDEX IF NOT EXISTS mimo_prospeccao_envios_primeiro_uq
 ON public.mimo_prospeccao_envios(empresa_id, telefone) WHERE mes IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS mimo_prospeccao_envios_mes_uq
 ON public.mimo_prospeccao_envios(empresa_id, telefone, mes) WHERE mes IS NOT NULL;
DROP INDEX IF EXISTS public.mimo_prospeccao_envios_telefone_uq;

-- Igual à 0091, mais: campanha do mês ("inicio").
CREATE OR REPLACE FUNCTION public.mimo_prospeccao_criar(_empresa uuid, _dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas; d jsonb; tel text; total int := 0; novos int := 0; leads int := 0; repetidos int := 0; invalidos int := 0; saidas int := 0; sem_resposta int := 0; ok int;
 inicio_mes date := nullif(_dados->>'inicio','')::date; hoje date := (clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tem_papel_empresa(_empresa, auth.uid(), ARRAY['administrador','gestor']::public.empresa_papel[]) THEN
  RAISE EXCEPTION 'Acesso negado';
 END IF;
 IF jsonb_typeof(_dados->'destinos') IS DISTINCT FROM 'array' OR jsonb_array_length(_dados->'destinos') NOT BETWEEN 1 AND 5000 THEN
  RAISE EXCEPTION 'Destinos inválidos';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.mimo_whatsapp_vinculos v WHERE v.id = (_dados->>'vinculo_id')::uuid AND v.empresa_id = _empresa AND v.ativo)
    OR EXISTS (SELECT 1 FROM public.mimo_agente_config a WHERE a.empresa_id = _empresa AND a.vinculo_id = (_dados->>'vinculo_id')::uuid) THEN
  RAISE EXCEPTION 'Número de envio inválido';
 END IF;
 IF inicio_mes IS NOT NULL THEN
  IF inicio_mes < hoje OR inicio_mes > hoje + 62 THEN RAISE EXCEPTION 'Escolha um dia de início entre hoje e os próximos dois meses'; END IF;
  IF coalesce(_dados->>'mensagem','') !~* 'sair' THEN RAISE EXCEPTION 'A mensagem precisa dizer como sair (SAIR)'; END IF;
  IF (_dados->>'mensagem') ~* 'r\s*\$' THEN RAISE EXCEPTION 'A mensagem não pode ter preço'; END IF;
 END IF;
 INSERT INTO public.mimo_prospeccao_campanhas(empresa_id, nome, mensagem, vinculo_id, limite_diario, filtros, inicio, criado_por)
 VALUES (_empresa, btrim(_dados->>'nome'), btrim(_dados->>'mensagem'), (_dados->>'vinculo_id')::uuid,
  coalesce((_dados->>'limite_diario')::int, 40), coalesce(_dados->'filtros', '{}'::jsonb), inicio_mes, auth.uid())
 RETURNING * INTO c;
 FOR d IN SELECT * FROM jsonb_array_elements(_dados->'destinos') LOOP
  total := total + 1;
  tel := d->>'telefone';
  IF tel IS NULL OR tel !~ '^55[1-9][0-9]9[0-9]{8}$' THEN invalidos := invalidos + 1; CONTINUE; END IF;
  IF EXISTS (SELECT 1 FROM public.mimo_prospeccao_saidas x WHERE x.empresa_id = _empresa AND x.telefone = ANY(public.mimo_prospeccao_telefones(tel))) THEN
   saidas := saidas + 1; CONTINUE;
  END IF;
  IF inicio_mes IS NULL THEN
   IF EXISTS (SELECT 1 FROM public.mimo_leads l WHERE l.empresa_id = _empresa AND l.telefone_normalizado IN (tel, left(tel,4) || right(tel,8))) THEN
    leads := leads + 1; CONTINUE;
   END IF;
   -- Primeiro contato continua uma vez só, contando também as campanhas do mês.
   IF EXISTS (SELECT 1 FROM public.mimo_prospeccao_envios s WHERE s.empresa_id = _empresa AND s.telefone = tel) THEN
    repetidos := repetidos + 1; CONTINUE;
   END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.mimo_redes_conversas r JOIN public.mimo_redes_mensagens m ON m.conversa_id = r.id AND m.direcao = 'recebida'
    WHERE r.empresa_id = _empresa AND r.telefone = ANY(public.mimo_prospeccao_telefones(tel))) THEN
   -- Campanha do mês: só quem já respondeu ao nosso chip.
   sem_resposta := sem_resposta + 1; CONTINUE;
  END IF;
  INSERT INTO public.mimo_prospeccao_envios(empresa_id, campanha_id, unidade_id, contato_id, nome, unidade, telefone, mes)
  VALUES (_empresa, c.id, (d->>'unidade_id')::uuid, nullif(d->>'contato_id','')::uuid, left(coalesce(d->>'nome',''),200), left(coalesce(d->>'unidade',''),200), tel, date_trunc('month', inicio_mes)::date)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS ok = ROW_COUNT;
  IF ok = 1 THEN novos := novos + 1; ELSE repetidos := repetidos + 1; END IF;
 END LOOP;
 IF novos = 0 THEN RAISE EXCEPTION 'Nenhum contato novo para abordar'; END IF;
 RETURN jsonb_build_object('id', c.id, 'total', total, 'na_fila', novos, 'ja_sao_leads', leads, 'ja_abordados', repetidos, 'invalidos', invalidos, 'pediram_sair', saidas, 'sem_resposta', sem_resposta);
END $$;

-- Igual à 0097, mais: regras da campanha do mês.
CREATE OR REPLACE FUNCTION public.mimo_prospeccao_reservar(_intervalo_minutos integer DEFAULT 6, _agora timestamptz DEFAULT clock_timestamp())
RETURNS TABLE(id uuid, reserva uuid, empresa_id uuid, campanha_id uuid, vinculo_id uuid, telefone text, nome text, unidade text, mensagem text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas; e public.mimo_prospeccao_envios; ch public.mimo_disparo_chips;
 agora timestamp := _agora AT TIME ZONE 'America/Sao_Paulo';
 dia_inicio timestamptz := date_trunc('day', agora) AT TIME ZONE 'America/Sao_Paulo';
 r uuid;
BEGIN
 -- A send interrupted mid-flight is never retried: it becomes uncertain, for a person to check.
 UPDATE public.mimo_prospeccao_envios s SET estado = 'incerta', motivo = 'Envio interrompido antes da confirmação'
 WHERE s.estado = 'enviando' AND s.reservado_em < _agora - interval '15 minutes';
 -- Monday to Friday, 09:00 to 17:59 (São Paulo).
 IF extract(isodow FROM agora) > 5 OR extract(hour FROM agora) < 9 OR extract(hour FROM agora) >= 18 THEN RETURN; END IF;
 FOR c IN SELECT x.* FROM public.mimo_prospeccao_campanhas x WHERE x.estado = 'ativa' ORDER BY (x.inicio IS NULL), x.created_at, x.id FOR UPDATE SKIP LOCKED LOOP
  -- Campanha do mês: espera o dia de início; virou o mês, o que sobrou não sai (a arte e o texto venceram).
  IF c.inicio IS NOT NULL THEN
   IF agora::date < c.inicio THEN CONTINUE; END IF;
   IF date_trunc('month', agora) > date_trunc('month', c.inicio::timestamp) THEN
    UPDATE public.mimo_prospeccao_envios s SET estado = 'pulada', motivo = 'O mês da campanha terminou' WHERE s.campanha_id = c.id AND s.estado = 'pendente';
    UPDATE public.mimo_prospeccao_campanhas SET estado = 'concluida', updated_at = clock_timestamp() WHERE mimo_prospeccao_campanhas.id = c.id;
    CONTINUE;
   END IF;
  END IF;
  -- Sending number still valid and not the agent's.
  IF NOT EXISTS (SELECT 1 FROM public.mimo_whatsapp_vinculos v WHERE v.id = c.vinculo_id AND v.empresa_id = c.empresa_id AND v.ativo)
     OR EXISTS (SELECT 1 FROM public.mimo_agente_config a WHERE a.empresa_id = c.empresa_id AND a.vinculo_id = c.vinculo_id) THEN
   UPDATE public.mimo_prospeccao_campanhas SET estado = 'pausada', aviso = 'O número de envio não está mais disponível para prospecção.', updated_at = clock_timestamp() WHERE mimo_prospeccao_campanhas.id = c.id;
   CONTINUE;
  END IF;
  -- Central de disparos: chip pausado ou aposentado espera; fora da janela (campanha ou chip) espera.
  SELECT * INTO ch FROM public.mimo_disparo_chips d WHERE d.vinculo_id = c.vinculo_id;
  IF ch.vinculo_id IS NOT NULL AND (ch.pausado OR ch.aposentado_em IS NOT NULL) THEN CONTINUE; END IF;
  IF NOT public.mimo_disparo_na_janela(c.janela, agora) OR NOT public.mimo_disparo_na_janela(ch.janela, agora) THEN CONTINUE; END IF;
  -- Daily limit and minimum gap are per sending number, across campaigns. An uncertain or in-flight send counts.
  IF (SELECT count(*) FROM public.mimo_prospeccao_envios s JOIN public.mimo_prospeccao_campanhas k ON k.id = s.campanha_id
      WHERE k.vinculo_id = c.vinculo_id AND s.reservado_em >= dia_inicio AND s.estado IN ('enviando','enviada','incerta','falha')) >= c.limite_diario THEN CONTINUE; END IF;
  IF EXISTS (SELECT 1 FROM public.mimo_prospeccao_envios s JOIN public.mimo_prospeccao_campanhas k ON k.id = s.campanha_id
      WHERE k.vinculo_id = c.vinculo_id AND s.reservado_em > _agora - make_interval(mins => greatest(_intervalo_minutos, 1))) THEN CONTINUE; END IF;
  LOOP
   SELECT s.* INTO e FROM public.mimo_prospeccao_envios s WHERE s.campanha_id = c.id AND s.estado = 'pendente'
    ORDER BY s.ordem LIMIT 1 FOR UPDATE SKIP LOCKED;
   IF e.id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.mimo_prospeccao_envios s WHERE s.campanha_id = c.id AND s.estado IN ('pendente','enviando')) THEN
     UPDATE public.mimo_prospeccao_campanhas SET estado = 'concluida', updated_at = clock_timestamp() WHERE mimo_prospeccao_campanhas.id = c.id;
    END IF;
    EXIT;
   END IF;
   -- Asked to stop (SAIR): never contacted again, checked right before sending.
   IF EXISTS (SELECT 1 FROM public.mimo_prospeccao_saidas x WHERE x.empresa_id = e.empresa_id AND x.telefone = ANY(public.mimo_prospeccao_telefones(e.telefone))) THEN
    UPDATE public.mimo_prospeccao_envios SET estado = 'pulada', motivo = 'Pediu para não receber mensagens (SAIR)', saiu_em = coalesce(saiu_em, clock_timestamp()) WHERE mimo_prospeccao_envios.id = e.id; CONTINUE;
   END IF;
   -- Rechecked at send time: the contact may have become a lead, or the unit may have been approached by hand.
   IF c.inicio IS NULL THEN
   IF EXISTS (SELECT 1 FROM public.mimo_leads l WHERE l.empresa_id = e.empresa_id AND l.telefone_normalizado IN (e.telefone, left(e.telefone,4) || right(e.telefone,8))) THEN
    UPDATE public.mimo_prospeccao_envios SET estado = 'pulada', motivo = 'Já é lead no painel' WHERE mimo_prospeccao_envios.id = e.id; CONTINUE;
   END IF;
   IF NOT EXISTS (SELECT 1 FROM public.mimo_carteira_unidades u WHERE u.id = e.unidade_id AND u.empresa_id = e.empresa_id AND u.situacao = 'Não abordado') THEN
    UPDATE public.mimo_prospeccao_envios SET estado = 'pulada', motivo = 'Unidade já abordada' WHERE mimo_prospeccao_envios.id = e.id; CONTINUE;
   END IF;
   ELSIF NOT EXISTS (SELECT 1 FROM public.mimo_carteira_unidades u WHERE u.id = e.unidade_id AND u.empresa_id = e.empresa_id AND u.situacao <> 'Sem interesse') THEN
    UPDATE public.mimo_prospeccao_envios SET estado = 'pulada', motivo = 'Unidade sem interesse' WHERE mimo_prospeccao_envios.id = e.id; CONTINUE;
   END IF;
   r := gen_random_uuid();
   UPDATE public.mimo_prospeccao_envios SET estado = 'enviando', reserva = r, reservado_em = _agora WHERE mimo_prospeccao_envios.id = e.id;
   id := e.id; reserva := r; empresa_id := e.empresa_id; campanha_id := c.id; vinculo_id := c.vinculo_id;
   telefone := e.telefone; nome := e.nome; unidade := e.unidade; mensagem := c.mensagem;
   RETURN NEXT; RETURN;
  END LOOP;
 END LOOP;
 RETURN;
END $$;

-- Igual à 0098, mais: não mistura fila do mês com a de outro mês ou de primeiro contato.
CREATE OR REPLACE FUNCTION public.mimo_disparo_fila_mover(_empresa uuid, _usuario uuid, _origem uuid, _destino uuid, _quantidade integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE o public.mimo_prospeccao_campanhas; d public.mimo_prospeccao_campanhas; movidos int; fila int;
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 IF _origem = _destino THEN RAISE EXCEPTION 'Escolha outra campanha de destino'; END IF;
 IF _quantidade IS NULL OR _quantidade < 1 THEN RAISE EXCEPTION 'Quantidade inválida'; END IF;
 -- Trava sempre na mesma ordem (id) para duas movimentações cruzadas não se bloquearem.
 IF _origem < _destino THEN
  o := public.mimo_disparo_campanha_travar(_empresa, _origem); d := public.mimo_disparo_campanha_travar(_empresa, _destino);
 ELSE
  d := public.mimo_disparo_campanha_travar(_empresa, _destino); o := public.mimo_disparo_campanha_travar(_empresa, _origem);
 END IF;
 IF date_trunc('month', o.inicio::timestamp) IS DISTINCT FROM date_trunc('month', d.inicio::timestamp) THEN
  RAISE EXCEPTION 'A campanha do mês só troca contatos com outra do mesmo mês';
 END IF;
 SELECT count(*) INTO fila FROM public.mimo_prospeccao_envios WHERE campanha_id = o.id AND estado = 'pendente';
 IF _quantidade > fila THEN RAISE EXCEPTION 'A fila tem só % contato(s)', fila; END IF;
 UPDATE public.mimo_prospeccao_envios SET campanha_id = d.id
 WHERE id IN (SELECT s.id FROM public.mimo_prospeccao_envios s WHERE s.campanha_id = o.id AND s.estado = 'pendente'
              ORDER BY s.ordem DESC LIMIT _quantidade FOR UPDATE);
 GET DIAGNOSTICS movidos = ROW_COUNT;
 PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'fila_mover', o.id,
  left(movidos || ' contato(s) da fila de "' || o.nome || '" para "' || d.nome || '"', 300),
  jsonb_build_object('origem_fila', fila), jsonb_build_object('movidos', movidos, 'destino', d.id));
 RETURN jsonb_build_object('movidos', movidos);
END $$;

-- Igual à 0100, mais: as partes continuam sendo campanha do mês.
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
  INSERT INTO public.mimo_prospeccao_campanhas(empresa_id, nome, mensagem, vinculo_id, limite_diario, estado, filtros, janela, imagem_path, inicio, criado_por)
  VALUES (_empresa, left(c.nome, 90) || ' · ' || coalesce(apelido, 'final ' || public.mimo_disparo_final(ch.numero_comercial)),
   c.mensagem, v, c.limite_diario, 'pausada', c.filtros, c.janela, c.imagem_path, c.inicio, _usuario)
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

-- Igual à 0101, mais: eco da campanha do mês.
CREATE OR REPLACE FUNCTION public.mimo_redes_eco(_vinculo uuid, _telefone text, _message_id text, _texto text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE e public.mimo_prospeccao_envios; c public.mimo_redes_conversas; t text; campanha text;
BEGIN
 IF _telefone IS NULL OR _telefone !~ '^55[1-9][0-9][0-9]{8,9}$' THEN RETURN jsonb_build_object('equipe', false); END IF;
 -- Campanha do mês saindo agora: o eco pode chegar antes de o envio ser gravado como enviado, e
 -- cairia na conversa do mês anterior como se a equipe tivesse respondido.
 IF EXISTS (SELECT 1 FROM public.mimo_prospeccao_envios s JOIN public.mimo_prospeccao_campanhas k ON k.id = s.campanha_id
   WHERE k.vinculo_id = _vinculo AND s.estado = 'enviando' AND s.telefone = ANY(public.mimo_prospeccao_telefones(_telefone))) THEN
  RETURN jsonb_build_object('equipe', false);
 END IF;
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

-- Igual à 0101, mais: "mensal" (o agente sabe que a loja já conversou com a gente).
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
  'compras', c.origem_id IS NOT NULL, 'mensal', k.inicio IS NOT NULL,
  'contato', nome, 'campanha', k.nome, 'mensagem_campanha', abertura, 'enviada_em', e.enviado_em,
  'unidade', jsonb_build_object('nome', coalesce(u.nome,''), 'rede', coalesce(u.rede,''), 'cidade', coalesce(u.cidade,''), 'uf', coalesce(u.uf,'')),
  'mensagens', coalesce((SELECT jsonb_agg(jsonb_build_object('direcao', m.direcao, 'texto', m.texto, 'em', m.created_at, 'message_id', m.message_id) ORDER BY m.created_at)
     FROM (SELECT * FROM public.mimo_redes_mensagens WHERE conversa_id = c.id ORDER BY created_at DESC LIMIT 40) m), '[]'::jsonb),
  'catalogo', (SELECT jsonb_build_object('id', mt.id, 'path', mt.path, 'mime', mt.mime) FROM public.mimo_agente_materiais mt
     WHERE mt.empresa_id = c.empresa_id AND mt.tipo = 'catalogo' AND mt.ativo ORDER BY mt.created_at DESC LIMIT 1)
 );
END $$;

NOTIFY pgrst, 'reload schema';
