-- Central de disparos (WhatsApp > Central de disparos): o administrador controla cada chip de
-- disparo da prospecção em massa pelo painel, sem SQL. Aplicar DEPOIS da 0091 (usa
-- mimo_prospeccao_saidas e redefine mimo_prospeccao_reservar). Nada é enviado por esta migração.
--  * mimo_disparo_chips: ajustes por chip (apelido, pausa, janela de envio, aposentado). Sem linha
--    = chip normal, sem pausa e sem janela própria.
--  * mimo_prospeccao_campanhas.janela: janela de envio própria da campanha.
--    Janela = {"dias":[1..5], "inicio":9..17, "fim":10..18} (dias ISO, 1 = segunda; horas de São
--    Paulo, fim exclusivo). Só estreita a regra geral (segunda a sexta, 9h às 18h), nunca amplia.
--  * mimo_disparo_auditoria: toda ação da central (quem, quando, o quê, antes e depois).
--  * mimo_prospeccao_reservar: igual à 0091, mais: chip pausado ou aposentado espera; fora da
--    janela da campanha ou do chip espera. A campanha não muda de estado por isso.
-- Só o servidor (service_role) lê e escreve as tabelas novas e chama as funções; o servidor
-- confere o papel antes, e as funções conferem de novo (administrador da empresa).

CREATE TABLE IF NOT EXISTS public.mimo_disparo_chips (
 vinculo_id uuid PRIMARY KEY REFERENCES public.mimo_whatsapp_vinculos(id),
 empresa_id uuid NOT NULL REFERENCES public.empresas(id),
 apelido text NOT NULL DEFAULT '' CHECK (length(apelido) <= 40),
 pausado boolean NOT NULL DEFAULT false,
 janela jsonb,
 aposentado_em timestamptz,
 atualizado_por uuid REFERENCES auth.users(id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.mimo_prospeccao_campanhas ADD COLUMN IF NOT EXISTS janela jsonb;

CREATE TABLE IF NOT EXISTS public.mimo_disparo_auditoria (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 empresa_id uuid NOT NULL REFERENCES public.empresas(id),
 usuario_id uuid REFERENCES auth.users(id),
 acao text NOT NULL CHECK (length(acao) BETWEEN 1 AND 60),
 alvo_id uuid,
 resumo text NOT NULL DEFAULT '' CHECK (length(resumo) <= 300),
 antes jsonb,
 depois jsonb,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS mimo_disparo_auditoria_painel
 ON public.mimo_disparo_auditoria (empresa_id, created_at DESC);

ALTER TABLE public.mimo_disparo_chips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_disparo_auditoria ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_disparo_chips, public.mimo_disparo_auditoria FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.mimo_disparo_chips TO service_role;
GRANT SELECT, INSERT ON public.mimo_disparo_auditoria TO service_role;

-- Janela válida: nula (sem janela própria) ou dentro de segunda a sexta, 9h às 18h.
CREATE OR REPLACE FUNCTION public.mimo_disparo_janela_valida(_j jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=public,pg_temp AS $$
DECLARE d jsonb; ini int; fim int;
BEGIN
 IF _j IS NULL OR _j = 'null'::jsonb THEN RETURN true; END IF;
 IF jsonb_typeof(_j) <> 'object' OR jsonb_typeof(_j->'dias') <> 'array' OR jsonb_array_length(_j->'dias') NOT BETWEEN 1 AND 5
    OR jsonb_typeof(_j->'inicio') <> 'number' OR jsonb_typeof(_j->'fim') <> 'number'
    OR EXISTS (SELECT 1 FROM jsonb_object_keys(_j) k WHERE k NOT IN ('dias','inicio','fim')) THEN
  RETURN false;
 END IF;
 FOR d IN SELECT * FROM jsonb_array_elements(_j->'dias') LOOP
  IF jsonb_typeof(d) <> 'number' OR d::text !~ '^[1-5]$' THEN RETURN false; END IF;
 END LOOP;
 IF (_j->>'inicio') !~ '^[0-9]{1,2}$' OR (_j->>'fim') !~ '^[0-9]{1,2}$' THEN RETURN false; END IF;
 ini := (_j->>'inicio')::int; fim := (_j->>'fim')::int;
 RETURN ini >= 9 AND fim <= 18 AND ini < fim;
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_janela_valida(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_janela_valida(jsonb) TO authenticated, service_role;

DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mimo_disparo_chips_janela_ok') THEN
  ALTER TABLE public.mimo_disparo_chips ADD CONSTRAINT mimo_disparo_chips_janela_ok CHECK (public.mimo_disparo_janela_valida(janela));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'mimo_prospeccao_campanhas_janela_ok') THEN
  ALTER TABLE public.mimo_prospeccao_campanhas ADD CONSTRAINT mimo_prospeccao_campanhas_janela_ok CHECK (public.mimo_disparo_janela_valida(janela));
 END IF;
END $$;

-- _agora já em horário de São Paulo. Sem janela = sempre (a regra geral é conferida antes).
CREATE OR REPLACE FUNCTION public.mimo_disparo_na_janela(_j jsonb, _agora timestamp)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=public,pg_temp AS $$
 SELECT _j IS NULL OR _j = 'null'::jsonb OR (
  (_j->'dias') @> to_jsonb(extract(isodow FROM _agora)::int)
  AND extract(hour FROM _agora) >= (_j->>'inicio')::int
  AND extract(hour FROM _agora) < (_j->>'fim')::int)
$$;
REVOKE ALL ON FUNCTION public.mimo_disparo_na_janela(jsonb, timestamp) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_na_janela(jsonb, timestamp) TO authenticated, service_role;

-- Chip de disparo da empresa: conexão comercial adicional, finalidade entrada, que não é o
-- número do agente. Devolve o vínculo (travado) ou erro.
CREATE OR REPLACE FUNCTION public.mimo_disparo_chip_da_empresa(_empresa uuid, _vinculo uuid)
RETURNS public.mimo_whatsapp_vinculos LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.mimo_whatsapp_vinculos;
BEGIN
 SELECT * INTO v FROM public.mimo_whatsapp_vinculos WHERE id = _vinculo AND empresa_id = _empresa FOR UPDATE;
 IF v.id IS NULL OR v.instancia_id IS NULL OR v.finalidade IS DISTINCT FROM 'entrada'
    OR EXISTS (SELECT 1 FROM public.mimo_agente_config a WHERE a.empresa_id = _empresa AND a.vinculo_id = _vinculo) THEN
  RAISE EXCEPTION 'Chip de disparo não encontrado';
 END IF;
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_chip_da_empresa(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_chip_da_empresa(uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_disparo_exigir_admin(_empresa uuid, _usuario uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF _usuario IS NULL OR NOT public.tem_papel_empresa(_empresa, _usuario, ARRAY['administrador']::public.empresa_papel[]) THEN
  RAISE EXCEPTION 'Só o administrador altera os disparos';
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_exigir_admin(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_exigir_admin(uuid, uuid) TO service_role;

-- Registro de ação feita pelo servidor fora destas funções (ex.: reconectar).
CREATE OR REPLACE FUNCTION public.mimo_disparo_auditar(_empresa uuid, _usuario uuid, _acao text, _alvo uuid, _resumo text, _antes jsonb DEFAULT NULL, _depois jsonb DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r uuid;
BEGIN
 INSERT INTO public.mimo_disparo_auditoria(empresa_id, usuario_id, acao, alvo_id, resumo, antes, depois)
 VALUES (_empresa, _usuario, left(_acao, 60), _alvo, left(coalesce(_resumo,''), 300), _antes, _depois)
 RETURNING id INTO r;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_auditar(uuid, uuid, text, uuid, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_auditar(uuid, uuid, text, uuid, text, jsonb, jsonb) TO service_role;

-- Ajustes do chip. _dados aceita só: apelido (texto), pausado (booleano), janela (objeto ou null).
CREATE OR REPLACE FUNCTION public.mimo_disparo_chip_configurar(_empresa uuid, _usuario uuid, _vinculo uuid, _dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.mimo_whatsapp_vinculos; antes public.mimo_disparo_chips; depois public.mimo_disparo_chips; partes text[] := '{}';
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 v := public.mimo_disparo_chip_da_empresa(_empresa, _vinculo);
 IF jsonb_typeof(_dados) IS DISTINCT FROM 'object' OR _dados = '{}'::jsonb
    OR EXISTS (SELECT 1 FROM jsonb_object_keys(_dados) k WHERE k NOT IN ('apelido','pausado','janela')) THEN
  RAISE EXCEPTION 'Ajuste inválido';
 END IF;
 IF _dados ? 'pausado' AND jsonb_typeof(_dados->'pausado') <> 'boolean' THEN RAISE EXCEPTION 'Ajuste inválido'; END IF;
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
  atualizado_por = _usuario, updated_at = clock_timestamp()
 WHERE vinculo_id = _vinculo RETURNING * INTO depois;
 IF antes.apelido IS DISTINCT FROM depois.apelido THEN partes := array_append(partes, 'apelido "' || depois.apelido || '"'); END IF;
 IF antes.pausado IS DISTINCT FROM depois.pausado THEN partes := array_append(partes, CASE WHEN depois.pausado THEN 'disparos pausados' ELSE 'disparos retomados' END); END IF;
 IF antes.janela IS DISTINCT FROM depois.janela THEN partes := array_append(partes, 'janela de envio'); END IF;
 IF cardinality(partes) > 0 THEN
  PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'chip_configurar', _vinculo,
   'Chip final ' || right(regexp_replace(v.numero_comercial, '\D', '', 'g'), 4) || ': ' || array_to_string(partes, ', '),
   jsonb_build_object('apelido', antes.apelido, 'pausado', antes.pausado, 'janela', antes.janela),
   jsonb_build_object('apelido', depois.apelido, 'pausado', depois.pausado, 'janela', depois.janela));
 END IF;
 RETURN jsonb_build_object('apelido', depois.apelido, 'pausado', depois.pausado, 'janela', depois.janela, 'alterado', cardinality(partes) > 0);
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_chip_configurar(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_chip_configurar(uuid, uuid, uuid, jsonb) TO service_role;

-- Aposenta o chip: desativa o vínculo (histórico fica), pausa as campanhas dele e registra.
-- Não desconecta o WhatsApp na UAZAPI.
CREATE OR REPLACE FUNCTION public.mimo_disparo_chip_aposentar(_empresa uuid, _usuario uuid, _vinculo uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.mimo_whatsapp_vinculos; pausadas int;
BEGIN
 PERFORM public.mimo_disparo_exigir_admin(_empresa, _usuario);
 v := public.mimo_disparo_chip_da_empresa(_empresa, _vinculo);
 IF NOT v.ativo THEN RAISE EXCEPTION 'Chip já aposentado'; END IF;
 UPDATE public.mimo_whatsapp_vinculos SET ativo = false WHERE id = _vinculo;
 INSERT INTO public.mimo_disparo_chips(vinculo_id, empresa_id, aposentado_em, atualizado_por)
 VALUES (_vinculo, _empresa, clock_timestamp(), _usuario)
 ON CONFLICT (vinculo_id) DO UPDATE SET aposentado_em = clock_timestamp(), atualizado_por = _usuario, updated_at = clock_timestamp();
 UPDATE public.mimo_prospeccao_campanhas SET estado = 'pausada', aviso = 'Chip aposentado na Central de disparos.', updated_at = clock_timestamp()
 WHERE empresa_id = _empresa AND vinculo_id = _vinculo AND estado = 'ativa';
 GET DIAGNOSTICS pausadas = ROW_COUNT;
 PERFORM public.mimo_disparo_auditar(_empresa, _usuario, 'chip_aposentar', _vinculo,
  'Chip final ' || right(regexp_replace(v.numero_comercial, '\D', '', 'g'), 4) || ' aposentado; ' || pausadas || ' campanha(s) pausada(s)',
  jsonb_build_object('ativo', true), jsonb_build_object('ativo', false, 'campanhas_pausadas', pausadas));
 RETURN jsonb_build_object('aposentado', true, 'campanhas_pausadas', pausadas);
END $$;
REVOKE ALL ON FUNCTION public.mimo_disparo_chip_aposentar(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_disparo_chip_aposentar(uuid, uuid, uuid) TO service_role;

-- Igual à 0091, mais: chip pausado/aposentado na central e janelas de envio (campanha e chip).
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
 FOR c IN SELECT x.* FROM public.mimo_prospeccao_campanhas x WHERE x.estado = 'ativa' ORDER BY x.created_at, x.id FOR UPDATE SKIP LOCKED LOOP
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
   IF EXISTS (SELECT 1 FROM public.mimo_leads l WHERE l.empresa_id = e.empresa_id AND l.telefone_normalizado IN (e.telefone, left(e.telefone,4) || right(e.telefone,8))) THEN
    UPDATE public.mimo_prospeccao_envios SET estado = 'pulada', motivo = 'Já é lead no painel' WHERE mimo_prospeccao_envios.id = e.id; CONTINUE;
   END IF;
   IF NOT EXISTS (SELECT 1 FROM public.mimo_carteira_unidades u WHERE u.id = e.unidade_id AND u.empresa_id = e.empresa_id AND u.situacao = 'Não abordado') THEN
    UPDATE public.mimo_prospeccao_envios SET estado = 'pulada', motivo = 'Unidade já abordada' WHERE mimo_prospeccao_envios.id = e.id; CONTINUE;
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
REVOKE ALL ON FUNCTION public.mimo_prospeccao_reservar(integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_prospeccao_reservar(integer, timestamptz) TO service_role;

NOTIFY pgrst, 'reload schema';
