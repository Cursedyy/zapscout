-- Central de disparos, parte 2: campanhas sem SQL. Aplicar DEPOIS da 0097 (usa
-- mimo_disparo_exigir_admin, mimo_disparo_chip_da_empresa, mimo_disparo_auditar e
-- mimo_disparo_janela_valida). Nada é enviado por esta migração.
-- Todas as funções: SECURITY DEFINER, só service_role; conferem administrador, empresa, estado e
-- chip; travam a campanha; gravam o antes/depois em mimo_disparo_auditoria.
--  * mimo_disparo_campanha_estado: iniciar/pausar (não inicia com chip aposentado).
--  * mimo_disparo_campanha_editar: nome, mensagem, limite diário (1 a 40) e janela.
--    A mensagem precisa oferecer o SAIR e nunca traz preço (R$).
--  * mimo_disparo_campanha_chip: troca o chip de uma campanha pausada.
--  * mimo_disparo_fila_mover: passa N contatos ainda na fila (os últimos) para outra campanha.
--  * mimo_disparo_fila_dividir: divide a fila em partes iguais entre chips; cada chip que não é o
--    da campanha ganha uma campanha nova, PAUSADA, com o mesmo texto, limite e janela.
--  * mimo_disparo_campanha_encerrar: conclui a campanha; quem ainda estava na fila sai dela (e
--    fica livre para uma campanha futura). Histórico de envios fica.

CREATE OR REPLACE FUNCTION public.mimo_disparo_campanha_travar(_empresa uuid, _campanha uuid)
RETURNS public.mimo_prospeccao_campanhas LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas;
BEGIN
 SELECT * INTO c FROM public.mimo_prospeccao_campanhas WHERE id = _campanha AND empresa_id = _empresa FOR UPDATE;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Campanha não encontrada'; END IF;
 IF c.estado = 'concluida' THEN RAISE EXCEPTION 'Campanha encerrada'; END IF;
 RETURN c;
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_campanha_travar(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_campanha_travar(uuid, uuid) TO service_role;

-- Chip que pode receber campanha: chip de disparo da empresa, ativo e não aposentado.
CREATE OR REPLACE FUNCTION public.mimo_disparo_chip_utilizavel(_empresa uuid, _vinculo uuid)
RETURNS public.mimo_whatsapp_vinculos LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.mimo_whatsapp_vinculos;
BEGIN
 v := public.mimo_disparo_chip_da_empresa(_empresa, _vinculo);
 IF NOT v.ativo OR EXISTS (SELECT 1 FROM public.mimo_disparo_chips d WHERE d.vinculo_id = _vinculo AND d.aposentado_em IS NOT NULL) THEN
  RAISE EXCEPTION 'Chip aposentado';
 END IF;
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_chip_utilizavel(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_chip_utilizavel(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_disparo_final(_numero text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public,pg_temp AS $$
 SELECT right(regexp_replace(coalesce(_numero,''), '\D', '', 'g'), 4)
$$;
REVOKE ALL ON FUNCTION public.mimo_disparo_final(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_final(text) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_disparo_campanha_estado(_empresa uuid, _usuario uuid, _campanha uuid, _estado text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas;
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 IF _estado NOT IN ('ativa','pausada') THEN RAISE EXCEPTION 'Estado inválido'; END IF;
 c := public.mimo_disparo_campanha_travar(_empresa, _campanha);
 IF _estado = 'ativa' THEN PERFORM public.mimo_disparo_chip_utilizavel(_empresa, c.vinculo_id); END IF;
 IF c.estado = _estado THEN RETURN jsonb_build_object('estado', _estado, 'alterado', false); END IF;
 UPDATE public.mimo_prospeccao_campanhas SET estado = _estado, aviso = '', updated_at = clock_timestamp() WHERE id = c.id;
 PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'campanha_estado', c.id,
  left('Campanha "' || c.nome || '": ' || CASE WHEN _estado = 'ativa' THEN 'envio iniciado' ELSE 'pausada' END, 300),
  jsonb_build_object('estado', c.estado), jsonb_build_object('estado', _estado));
 RETURN jsonb_build_object('estado', _estado, 'alterado', true);
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_campanha_estado(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_campanha_estado(uuid, uuid, uuid, text) TO service_role;

-- _dados aceita só: nome, mensagem, limite_diario, janela (objeto ou null).
CREATE OR REPLACE FUNCTION public.mimo_disparo_campanha_editar(_empresa uuid, _usuario uuid, _campanha uuid, _dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas; d public.mimo_prospeccao_campanhas; partes text[] := '{}';
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 IF jsonb_typeof(_dados) IS DISTINCT FROM 'object' OR _dados = '{}'::jsonb
    OR EXISTS (SELECT 1 FROM jsonb_object_keys(_dados) k WHERE k NOT IN ('nome','mensagem','limite_diario','janela')) THEN
  RAISE EXCEPTION 'Ajuste inválido';
 END IF;
 c := public.mimo_disparo_campanha_travar(_empresa, _campanha);
 IF _dados ? 'nome' AND (jsonb_typeof(_dados->'nome') <> 'string' OR length(btrim(_dados->>'nome')) NOT BETWEEN 2 AND 120) THEN
  RAISE EXCEPTION 'Nome com 2 a 120 letras';
 END IF;
 IF _dados ? 'mensagem' THEN
  IF jsonb_typeof(_dados->'mensagem') <> 'string' OR length(btrim(_dados->>'mensagem')) NOT BETWEEN 20 AND 1500 THEN
   RAISE EXCEPTION 'Mensagem com 20 a 1.500 letras';
  END IF;
  IF (_dados->>'mensagem') !~* 'sair' THEN RAISE EXCEPTION 'A mensagem precisa dizer como sair (SAIR)'; END IF;
  IF (_dados->>'mensagem') ~* 'r\s*\$' THEN RAISE EXCEPTION 'A mensagem não pode ter preço'; END IF;
 END IF;
 IF _dados ? 'limite_diario' AND (jsonb_typeof(_dados->'limite_diario') <> 'number' OR (_dados->>'limite_diario') !~ '^[0-9]{1,2}$'
    OR (_dados->>'limite_diario')::int NOT BETWEEN 1 AND 40) THEN
  RAISE EXCEPTION 'Limite diário de 1 a 40';
 END IF;
 IF _dados ? 'janela' AND NOT public.mimo_disparo_janela_valida(_dados->'janela') THEN
  RAISE EXCEPTION 'Janela fora da regra (segunda a sexta, 9h às 18h)';
 END IF;
 UPDATE public.mimo_prospeccao_campanhas SET
  nome = CASE WHEN _dados ? 'nome' THEN btrim(_dados->>'nome') ELSE nome END,
  mensagem = CASE WHEN _dados ? 'mensagem' THEN btrim(_dados->>'mensagem') ELSE mensagem END,
  limite_diario = CASE WHEN _dados ? 'limite_diario' THEN (_dados->>'limite_diario')::int ELSE limite_diario END,
  janela = CASE WHEN _dados ? 'janela' THEN nullif(_dados->'janela', 'null'::jsonb) ELSE janela END,
  updated_at = clock_timestamp()
 WHERE id = c.id RETURNING * INTO d;
 IF c.nome IS DISTINCT FROM d.nome THEN partes := array_append(partes, 'nome "' || d.nome || '"'); END IF;
 IF c.mensagem IS DISTINCT FROM d.mensagem THEN partes := array_append(partes, 'texto'); END IF;
 IF c.limite_diario IS DISTINCT FROM d.limite_diario THEN partes := array_append(partes, 'limite ' || c.limite_diario || ' → ' || d.limite_diario || '/dia'); END IF;
 IF c.janela IS DISTINCT FROM d.janela THEN partes := array_append(partes, 'janela de envio'); END IF;
 IF cardinality(partes) > 0 THEN
  PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'campanha_editar', c.id,
   left('Campanha "' || c.nome || '": ' || array_to_string(partes, ', '), 300),
   jsonb_build_object('nome', c.nome, 'mensagem', c.mensagem, 'limite_diario', c.limite_diario, 'janela', c.janela),
   jsonb_build_object('nome', d.nome, 'mensagem', d.mensagem, 'limite_diario', d.limite_diario, 'janela', d.janela));
 END IF;
 RETURN jsonb_build_object('alterado', cardinality(partes) > 0, 'limite_diario', d.limite_diario);
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_campanha_editar(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_campanha_editar(uuid, uuid, uuid, jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_disparo_campanha_chip(_empresa uuid, _usuario uuid, _campanha uuid, _vinculo uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas; antigo public.mimo_whatsapp_vinculos; novo public.mimo_whatsapp_vinculos;
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 c := public.mimo_disparo_campanha_travar(_empresa, _campanha);
 IF c.estado <> 'pausada' THEN RAISE EXCEPTION 'Pause a campanha antes de trocar o chip'; END IF;
 IF c.vinculo_id = _vinculo THEN RAISE EXCEPTION 'A campanha já usa esse chip'; END IF;
 novo := public.mimo_disparo_chip_utilizavel(_empresa, _vinculo);
 SELECT * INTO antigo FROM public.mimo_whatsapp_vinculos WHERE id = c.vinculo_id;
 UPDATE public.mimo_prospeccao_campanhas SET vinculo_id = _vinculo, aviso = '', updated_at = clock_timestamp() WHERE id = c.id;
 PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'campanha_chip', c.id,
  left('Campanha "' || c.nome || '": chip final ' || public.mimo_disparo_final(antigo.numero_comercial) || ' → final ' || public.mimo_disparo_final(novo.numero_comercial), 300),
  jsonb_build_object('vinculo_id', c.vinculo_id), jsonb_build_object('vinculo_id', _vinculo));
 RETURN jsonb_build_object('vinculo_id', _vinculo);
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_campanha_chip(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_campanha_chip(uuid, uuid, uuid, uuid) TO service_role;

-- Passa os últimos _quantidade contatos da fila de uma campanha para outra (a ordem é mantida).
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
REVOKE ALL ON FUNCTION public.mimo_disparo_fila_mover(uuid, uuid, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_fila_mover(uuid, uuid, uuid, uuid, integer) TO service_role;

-- Divide a fila em partes iguais (alternando, na ordem da fila) entre os chips da lista.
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
  INSERT INTO public.mimo_prospeccao_campanhas(empresa_id, nome, mensagem, vinculo_id, limite_diario, estado, filtros, janela, criado_por)
  VALUES (_empresa, left(c.nome, 90) || ' · ' || coalesce(apelido, 'final ' || public.mimo_disparo_final(ch.numero_comercial)),
   c.mensagem, v, c.limite_diario, 'pausada', c.filtros, c.janela, _usuario)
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

CREATE OR REPLACE FUNCTION public.mimo_disparo_campanha_encerrar(_empresa uuid, _usuario uuid, _campanha uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas; liberados int;
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 c := public.mimo_disparo_campanha_travar(_empresa, _campanha);
 DELETE FROM public.mimo_prospeccao_envios WHERE campanha_id = c.id AND estado = 'pendente';
 GET DIAGNOSTICS liberados = ROW_COUNT;
 UPDATE public.mimo_prospeccao_campanhas SET estado = 'concluida', aviso = 'Encerrada na Central de disparos.', updated_at = clock_timestamp() WHERE id = c.id;
 PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'campanha_encerrar', c.id,
  left('Campanha "' || c.nome || '" encerrada; ' || liberados || ' contato(s) saíram da fila', 300),
  jsonb_build_object('estado', c.estado, 'na_fila', liberados), jsonb_build_object('estado', 'concluida'));
 RETURN jsonb_build_object('liberados', liberados);
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_campanha_encerrar(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_campanha_encerrar(uuid, uuid, uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
