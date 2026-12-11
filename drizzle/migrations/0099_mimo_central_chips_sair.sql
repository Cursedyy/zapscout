-- Central de disparos, parte 3: agente das redes e aquecimento por chip, lista de SAIR.
-- Aplicar DEPOIS da 0098. Nada é enviado por esta migração; nenhum chip muda (o padrão é ligado).
--  * mimo_disparo_chips.redes_agente: desligado, o agente das redes não responde nem chama o
--    contato de compras por aquele chip (as mensagens continuam registradas; ao religar, ele
--    responde o que estiver pendente). O liga/desliga da empresa continua valendo.
--  * mimo_disparo_chips.aquecimento: desligado, o chip sai do aquecimento (o servidor filtra).
--  * mimo_disparo_chip_configurar aceita as duas chaves novas e registra no histórico.
--  * mimo_disparo_sair_remover: tira um número da lista de SAIR só com o pedido explícito do
--    contato descrito na justificativa; registra quem fez no histórico e na Carteira.
--  * O gatilho do cron 'mimo-agente-whatsapp' passa a respeitar o chip (se existir no banco).
-- Funções só para service_role; o servidor confere a sessão e o banco confere o administrador.

ALTER TABLE public.mimo_disparo_chips ADD COLUMN IF NOT EXISTS redes_agente boolean NOT NULL DEFAULT true;
ALTER TABLE public.mimo_disparo_chips ADD COLUMN IF NOT EXISTS aquecimento boolean NOT NULL DEFAULT true;

-- Agente das redes ligado para a empresa e para o chip da conversa.
CREATE OR REPLACE FUNCTION public.mimo_redes_ligado(_empresa uuid, _vinculo uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce((SELECT a.ativo FROM public.mimo_redes_agente a WHERE a.empresa_id = _empresa), true)
    AND NOT EXISTS (SELECT 1 FROM public.mimo_disparo_chips d WHERE d.vinculo_id = _vinculo AND NOT d.redes_agente)
$$;
REVOKE ALL ON FUNCTION public.mimo_redes_ligado(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_ligado(uuid, uuid) TO service_role;

-- Iguais à 0094/0095, trocando a conferência da empresa por mimo_redes_ligado (empresa e chip).
CREATE OR REPLACE FUNCTION public.mimo_redes_reservar(_agora timestamptz DEFAULT clock_timestamp())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_redes_conversas; e public.mimo_prospeccao_envios; k public.mimo_prospeccao_campanhas;
 u public.mimo_carteira_unidades; local timestamp := _agora AT TIME ZONE 'America/Sao_Paulo'; r uuid := gen_random_uuid();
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
 RETURN jsonb_build_object(
  'id', c.id, 'reserva', r, 'empresa_id', c.empresa_id, 'vinculo_id', c.vinculo_id, 'telefone', c.telefone,
  'respostas', c.respostas, 'catalogo_enviado', c.catalogo_enviado, 'contato_compras', c.contato_compras,
  'contato', e.nome, 'campanha', k.nome, 'mensagem_campanha', e.texto, 'enviada_em', e.enviado_em,
  'unidade', jsonb_build_object('nome', coalesce(u.nome,''), 'rede', coalesce(u.rede,''), 'cidade', coalesce(u.cidade,''), 'uf', coalesce(u.uf,'')),
  'mensagens', coalesce((SELECT jsonb_agg(jsonb_build_object('direcao', m.direcao, 'texto', m.texto, 'em', m.created_at) ORDER BY m.created_at)
     FROM (SELECT * FROM public.mimo_redes_mensagens WHERE conversa_id = c.id ORDER BY created_at DESC LIMIT 40) m), '[]'::jsonb),
  'catalogo', (SELECT jsonb_build_object('id', mt.id, 'path', mt.path, 'mime', mt.mime) FROM public.mimo_agente_materiais mt
     WHERE mt.empresa_id = c.empresa_id AND mt.tipo = 'catalogo' AND mt.ativo ORDER BY mt.created_at DESC LIMIT 1)
 );
END $$;
REVOKE ALL ON FUNCTION public.mimo_redes_reservar(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_reservar(timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_redes_preparar(_id uuid, _reserva uuid, _texto text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 UPDATE public.mimo_redes_conversas SET pendente = left(_texto, 4000)
 WHERE id = _id AND reserva = _reserva AND estado = 'agente'
   AND public.mimo_redes_ligado(mimo_redes_conversas.empresa_id, mimo_redes_conversas.vinculo_id);
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.mimo_redes_preparar(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_preparar(uuid, uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_redes_compras_reservar(_agora timestamptz DEFAULT clock_timestamp())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_redes_conversas; u public.mimo_carteira_unidades; tel text;
 local timestamp := _agora AT TIME ZONE 'America/Sao_Paulo';
BEGIN
 IF extract(isodow FROM local) = 7 OR extract(hour FROM local) < 8 OR extract(hour FROM local) >= 20 THEN RETURN NULL; END IF;
 SELECT x.* INTO c FROM public.mimo_redes_conversas x
 WHERE x.contato_compras IS NOT NULL AND x.compras_chamado_em IS NULL AND x.updated_at <= _agora - interval '1 minute'
   AND public.mimo_redes_ligado(x.empresa_id, x.vinculo_id)
 ORDER BY x.updated_at LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF c.id IS NULL THEN RETURN NULL; END IF;
 UPDATE public.mimo_redes_conversas SET compras_chamado_em = _agora, compras_tentativas = compras_tentativas + 1 WHERE id = c.id;
 tel := c.contato_compras->>'telefone';
 -- Telefone inválido, o mesmo da loja ou que pediu para sair: não chama (fica marcado).
 IF coalesce(tel,'') !~ '^55[1-9][0-9][0-9]{8,9}$'
    OR tel = ANY(public.mimo_prospeccao_telefones(c.telefone))
    OR EXISTS (SELECT 1 FROM public.mimo_prospeccao_saidas s WHERE s.empresa_id = c.empresa_id
               AND s.telefone = ANY(public.mimo_prospeccao_telefones(tel))) THEN
  RETURN jsonb_build_object('pular', true, 'id', c.id);
 END IF;
 SELECT * INTO u FROM public.mimo_carteira_unidades WHERE id = c.unidade_id;
 RETURN jsonb_build_object('pular', false, 'id', c.id, 'empresa_id', c.empresa_id, 'vinculo_id', c.vinculo_id,
  'telefone', tel, 'nome', coalesce(btrim(c.contato_compras->>'nome'), ''),
  'loja', coalesce(u.nome, ''), 'rede', coalesce(u.rede, ''));
END $$;
REVOKE ALL ON FUNCTION public.mimo_redes_compras_reservar(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_compras_reservar(timestamptz) TO service_role;

-- Igual à 0097, mais as chaves redes_agente e aquecimento (booleanas).
CREATE OR REPLACE FUNCTION public.mimo_disparo_chip_configurar(_empresa uuid, _usuario uuid, _vinculo uuid, _dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.mimo_whatsapp_vinculos; antes public.mimo_disparo_chips; depois public.mimo_disparo_chips; partes text[] := '{}';
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 v := public.mimo_disparo_chip_da_empresa(_empresa, _vinculo);
 IF jsonb_typeof(_dados) IS DISTINCT FROM 'object' OR _dados = '{}'::jsonb
    OR EXISTS (SELECT 1 FROM jsonb_object_keys(_dados) k WHERE k NOT IN ('apelido','pausado','janela','redes_agente','aquecimento')) THEN
  RAISE EXCEPTION 'Ajuste inválido';
 END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY['pausado','redes_agente','aquecimento']) k WHERE _dados ? k AND jsonb_typeof(_dados->k) <> 'boolean') THEN
  RAISE EXCEPTION 'Ajuste inválido';
 END IF;
 IF _dados ? 'apelido' AND (jsonb_typeof(_dados->'apelido') <> 'string' OR length(btrim(_dados->>'apelido')) > 40) THEN
  RAISE EXCEPTION 'Apelido com até 40 letras';
 END IF;
 IF _dados ? 'janela' AND NOT public.mimo_disparo_janela_valida(_dados->'janela') THEN
  RAISE EXCEPTION 'Janela fora da regra (segunda a sexta, 9h às 18h)';
 END IF;
 INSERT INTO public.mimo_disparo_chips(vinculo_id, empresa_id) VALUES (_vinculo, _empresa) ON CONFLICT (vinculo_id) DO NOTHING;
 SELECT * INTO antes FROM public.mimo_disparo_chips WHERE vinculo_id = _vinculo FOR UPDATE;
 IF antes.aposentado_em IS NOT NULL OR NOT v.ativo THEN RAISE EXCEPTION 'Chip aposentado'; END IF;
 UPDATE public.mimo_disparo_chips SET
  apelido = CASE WHEN _dados ? 'apelido' THEN btrim(_dados->>'apelido') ELSE apelido END,
  pausado = CASE WHEN _dados ? 'pausado' THEN (_dados->>'pausado')::boolean ELSE pausado END,
  janela = CASE WHEN _dados ? 'janela' THEN nullif(_dados->'janela', 'null'::jsonb) ELSE janela END,
  redes_agente = CASE WHEN _dados ? 'redes_agente' THEN (_dados->>'redes_agente')::boolean ELSE redes_agente END,
  aquecimento = CASE WHEN _dados ? 'aquecimento' THEN (_dados->>'aquecimento')::boolean ELSE aquecimento END,
  atualizado_por = _usuario, updated_at = clock_timestamp()
 WHERE vinculo_id = _vinculo RETURNING * INTO depois;
 IF antes.apelido IS DISTINCT FROM depois.apelido THEN partes := array_append(partes, 'apelido "' || depois.apelido || '"'); END IF;
 IF antes.pausado IS DISTINCT FROM depois.pausado THEN partes := array_append(partes, CASE WHEN depois.pausado THEN 'disparos pausados' ELSE 'disparos retomados' END); END IF;
 IF antes.janela IS DISTINCT FROM depois.janela THEN partes := array_append(partes, 'janela de envio'); END IF;
 IF antes.redes_agente IS DISTINCT FROM depois.redes_agente THEN partes := array_append(partes, CASE WHEN depois.redes_agente THEN 'agente das redes ligado' ELSE 'agente das redes desligado' END); END IF;
 IF antes.aquecimento IS DISTINCT FROM depois.aquecimento THEN partes := array_append(partes, CASE WHEN depois.aquecimento THEN 'entra no aquecimento' ELSE 'fora do aquecimento' END); END IF;
 IF cardinality(partes) > 0 THEN
  PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'chip_configurar', _vinculo,
   'Chip final ' || right(regexp_replace(v.numero_comercial, '\D', '', 'g'), 4) || ': ' || array_to_string(partes, ', '),
   jsonb_build_object('apelido', antes.apelido, 'pausado', antes.pausado, 'janela', antes.janela, 'redes_agente', antes.redes_agente, 'aquecimento', antes.aquecimento),
   jsonb_build_object('apelido', depois.apelido, 'pausado', depois.pausado, 'janela', depois.janela, 'redes_agente', depois.redes_agente, 'aquecimento', depois.aquecimento));
 END IF;
 RETURN jsonb_build_object('apelido', depois.apelido, 'pausado', depois.pausado, 'janela', depois.janela,
  'redes_agente', depois.redes_agente, 'aquecimento', depois.aquecimento, 'alterado', cardinality(partes) > 0);
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_chip_configurar(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_chip_configurar(uuid, uuid, uuid, jsonb) TO service_role;

-- Tira um número da lista de SAIR. Só com pedido explícito do contato (a justificativa diz quem
-- pediu, quando e por onde). O histórico de envios fica como estava.
CREATE OR REPLACE FUNCTION public.mimo_disparo_sair_remover(_empresa uuid, _usuario uuid, _telefone text, _justificativa text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s public.mimo_prospeccao_saidas; e public.mimo_prospeccao_envios; j text := btrim(coalesce(_justificativa, ''));
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 IF length(j) NOT BETWEEN 15 AND 300 THEN
  RAISE EXCEPTION 'Escreva quem pediu para voltar a receber, quando e por onde (15 a 300 letras)';
 END IF;
 IF coalesce(_telefone, '') !~ '^55[1-9][0-9][0-9]{8,9}$' THEN RAISE EXCEPTION 'Número fora da lista de SAIR'; END IF;
 SELECT * INTO s FROM public.mimo_prospeccao_saidas x
 WHERE x.empresa_id = _empresa AND x.telefone = ANY(public.mimo_prospeccao_telefones(_telefone))
 ORDER BY x.created_at LIMIT 1 FOR UPDATE;
 IF s.telefone IS NULL THEN RAISE EXCEPTION 'Número fora da lista de SAIR'; END IF;
 DELETE FROM public.mimo_prospeccao_saidas
 WHERE empresa_id = _empresa AND telefone = ANY(public.mimo_prospeccao_telefones(s.telefone));
 SELECT * INTO e FROM public.mimo_prospeccao_envios WHERE id = s.envio_id;
 IF e.id IS NOT NULL THEN
  INSERT INTO public.mimo_carteira_atividades(empresa_id, unidade_id, tipo, prazo, descricao, concluida_em, resultado, autor_id)
  VALUES (_empresa, e.unidade_id, 'WhatsApp', clock_timestamp(),
   left('O número final ' || right(s.telefone, 4) || ' saiu da lista de SAIR a pedido do contato: ' || j, 2000),
   clock_timestamp(), 'Voltou a aceitar mensagens', _usuario);
 END IF;
 PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'sair_remover', s.vinculo_id,
  left('Final ' || right(s.telefone, 4) || ' saiu da lista de SAIR: ' || j, 300),
  jsonb_build_object('telefone', s.telefone, 'pediu_em', s.created_at, 'texto', s.texto),
  jsonb_build_object('justificativa', j));
 RETURN jsonb_build_object('removido', true, 'final', right(s.telefone, 4));
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_sair_remover(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_sair_remover(uuid, uuid, text, text) TO service_role;

-- Gatilho do cron (ajuste de docs/migracoes-preparadas/mimo-redes-agendamento.sql): passa a
-- respeitar o chip, para não chamar o hook a cada segundo por conversa de chip desligado.
DO $mimo_redes_chip$
DECLARE cmd text;
 velho constant text := 'coalesce((SELECT a.ativo FROM public.mimo_redes_agente a WHERE a.empresa_id = r.empresa_id), true)';
BEGIN
 IF to_regclass('cron.job') IS NULL THEN RETURN; END IF;
 EXECUTE 'SELECT command FROM cron.job WHERE jobname = $1' INTO cmd USING 'mimo-agente-whatsapp';
 IF cmd IS NULL OR position(velho IN cmd) = 0 THEN RETURN; END IF;
 EXECUTE 'SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = $1), command := $2)'
  USING 'mimo-agente-whatsapp', replace(cmd, velho, 'public.mimo_redes_ligado(r.empresa_id, r.vinculo_id)');
END $mimo_redes_chip$;
