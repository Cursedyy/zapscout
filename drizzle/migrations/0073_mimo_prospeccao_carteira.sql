-- Apply after a verified backup. Not applied by publishing. Can be applied before or after the code:
-- nothing is sent until a manager creates a campaign and turns it on.
-- MiMo: mass prospecting of the Carteira (franchise units) through a WhatsApp number that is NOT the
-- service agent's number. One message per phone number, ever; daily limit per sending number;
-- business hours only; never to someone who is already a lead; never retried automatically.
CREATE TABLE IF NOT EXISTS public.mimo_prospeccao_campanhas (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 empresa_id uuid NOT NULL REFERENCES public.empresas(id),
 nome text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 120),
 mensagem text NOT NULL CHECK (length(btrim(mensagem)) BETWEEN 20 AND 1500),
 vinculo_id uuid NOT NULL REFERENCES public.mimo_whatsapp_vinculos(id),
 limite_diario integer NOT NULL DEFAULT 40 CHECK (limite_diario BETWEEN 1 AND 100),
 estado text NOT NULL DEFAULT 'pausada' CHECK (estado IN ('pausada','ativa','concluida')),
 filtros jsonb NOT NULL DEFAULT '{}'::jsonb,
 -- Why the worker paused the campaign on its own (sending number offline, for example).
 aviso text NOT NULL DEFAULT '' CHECK (length(aviso) <= 300),
 criado_por uuid NOT NULL REFERENCES auth.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (empresa_id, id)
);
CREATE TABLE IF NOT EXISTS public.mimo_prospeccao_envios (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 -- Queue order: the order the recipients were listed in.
 ordem bigint GENERATED ALWAYS AS IDENTITY,
 empresa_id uuid NOT NULL,
 campanha_id uuid NOT NULL,
 unidade_id uuid NOT NULL,
 contato_id uuid,
 nome text NOT NULL DEFAULT '' CHECK (length(nome) <= 200),
 unidade text NOT NULL DEFAULT '' CHECK (length(unidade) <= 200),
 telefone text NOT NULL CHECK (telefone ~ '^55[1-9][0-9]9[0-9]{8}$'),
 estado text NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente','enviando','enviada','falha','incerta','pulada')),
 motivo text NOT NULL DEFAULT '' CHECK (length(motivo) <= 300),
 texto text NOT NULL DEFAULT '' CHECK (length(texto) <= 2000),
 message_id text,
 reserva uuid,
 reservado_em timestamptz,
 enviado_em timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (empresa_id, campanha_id) REFERENCES public.mimo_prospeccao_campanhas(empresa_id, id),
 FOREIGN KEY (empresa_id, unidade_id) REFERENCES public.mimo_carteira_unidades(empresa_id, id)
);
-- A phone number is prospected at most once, across every campaign.
-- Lead lookups match the number with and without the ninth digit (WhatsApp reports some older
-- accounts without it).
CREATE UNIQUE INDEX IF NOT EXISTS mimo_prospeccao_envios_telefone_uq ON public.mimo_prospeccao_envios(empresa_id, telefone);
CREATE INDEX IF NOT EXISTS mimo_prospeccao_envios_fila_idx ON public.mimo_prospeccao_envios(campanha_id, estado, ordem);
CREATE INDEX IF NOT EXISTS mimo_prospeccao_envios_dia_idx ON public.mimo_prospeccao_envios(empresa_id, reservado_em) WHERE reservado_em IS NOT NULL;

ALTER TABLE public.mimo_prospeccao_campanhas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_prospeccao_envios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_prospeccao_campanhas, public.mimo_prospeccao_envios FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_prospeccao_campanhas, public.mimo_prospeccao_envios TO authenticated;
DROP POLICY IF EXISTS prospeccao_campanha_read ON public.mimo_prospeccao_campanhas;
CREATE POLICY prospeccao_campanha_read ON public.mimo_prospeccao_campanhas FOR SELECT TO authenticated
 USING (public.tem_papel_empresa(empresa_id, auth.uid(), ARRAY['administrador','gestor']::public.empresa_papel[]));
DROP POLICY IF EXISTS prospeccao_envio_read ON public.mimo_prospeccao_envios;
CREATE POLICY prospeccao_envio_read ON public.mimo_prospeccao_envios FOR SELECT TO authenticated
 USING (public.tem_papel_empresa(empresa_id, auth.uid(), ARRAY['administrador','gestor']::public.empresa_papel[]));

-- Creates a paused campaign with its recipients. Recipients come from the server (never typed by hand).
CREATE OR REPLACE FUNCTION public.mimo_prospeccao_criar(_empresa uuid, _dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas; d jsonb; tel text; total int := 0; novos int := 0; leads int := 0; repetidos int := 0; invalidos int := 0; ok int;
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
 INSERT INTO public.mimo_prospeccao_campanhas(empresa_id, nome, mensagem, vinculo_id, limite_diario, filtros, criado_por)
 VALUES (_empresa, btrim(_dados->>'nome'), btrim(_dados->>'mensagem'), (_dados->>'vinculo_id')::uuid,
  coalesce((_dados->>'limite_diario')::int, 40), coalesce(_dados->'filtros', '{}'::jsonb), auth.uid())
 RETURNING * INTO c;
 FOR d IN SELECT * FROM jsonb_array_elements(_dados->'destinos') LOOP
  total := total + 1;
  tel := d->>'telefone';
  IF tel IS NULL OR tel !~ '^55[1-9][0-9]9[0-9]{8}$' THEN invalidos := invalidos + 1; CONTINUE; END IF;
  IF EXISTS (SELECT 1 FROM public.mimo_leads l WHERE l.empresa_id = _empresa AND l.telefone_normalizado IN (tel, left(tel,4) || right(tel,8))) THEN
   leads := leads + 1; CONTINUE;
  END IF;
  INSERT INTO public.mimo_prospeccao_envios(empresa_id, campanha_id, unidade_id, contato_id, nome, unidade, telefone)
  VALUES (_empresa, c.id, (d->>'unidade_id')::uuid, nullif(d->>'contato_id','')::uuid, left(coalesce(d->>'nome',''),200), left(coalesce(d->>'unidade',''),200), tel)
  ON CONFLICT (empresa_id, telefone) DO NOTHING;
  GET DIAGNOSTICS ok = ROW_COUNT;
  IF ok = 1 THEN novos := novos + 1; ELSE repetidos := repetidos + 1; END IF;
 END LOOP;
 IF novos = 0 THEN RAISE EXCEPTION 'Nenhum contato novo para abordar'; END IF;
 RETURN jsonb_build_object('id', c.id, 'total', total, 'na_fila', novos, 'ja_sao_leads', leads, 'ja_abordados', repetidos, 'invalidos', invalidos);
END $$;
REVOKE ALL ON FUNCTION public.mimo_prospeccao_criar(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimo_prospeccao_criar(uuid, jsonb) TO authenticated;

-- Turn a campaign on or off. Pausing takes effect before the next message.
CREATE OR REPLACE FUNCTION public.mimo_prospeccao_estado(_empresa uuid, _campanha uuid, _estado text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas;
BEGIN
 IF auth.uid() IS NULL OR NOT public.tem_papel_empresa(_empresa, auth.uid(), ARRAY['administrador','gestor']::public.empresa_papel[]) THEN
  RAISE EXCEPTION 'Acesso negado';
 END IF;
 IF _estado NOT IN ('ativa','pausada') THEN RAISE EXCEPTION 'Estado inválido'; END IF;
 SELECT * INTO c FROM public.mimo_prospeccao_campanhas WHERE id = _campanha AND empresa_id = _empresa FOR UPDATE;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Campanha não encontrada'; END IF;
 IF c.estado = 'concluida' THEN RAISE EXCEPTION 'Campanha concluída'; END IF;
 UPDATE public.mimo_prospeccao_campanhas SET estado = _estado, aviso = '', updated_at = clock_timestamp() WHERE id = c.id;
 RETURN _estado;
END $$;
REVOKE ALL ON FUNCTION public.mimo_prospeccao_estado(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimo_prospeccao_estado(uuid, uuid, text) TO authenticated;

-- Worker only. Reserves the next message, or nothing when a safety rule says to wait.
-- _agora exists for tests; the worker never passes it.
CREATE OR REPLACE FUNCTION public.mimo_prospeccao_reservar(_intervalo_minutos integer DEFAULT 6, _agora timestamptz DEFAULT clock_timestamp())
RETURNS TABLE(id uuid, reserva uuid, empresa_id uuid, campanha_id uuid, vinculo_id uuid, telefone text, nome text, unidade text, mensagem text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas; e public.mimo_prospeccao_envios;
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

-- Worker only. Records the outcome of a reserved message. A sent message marks the unit "Em contato".
-- 'pendente' gives the message back to the queue and pauses the campaign: used when the sending number
-- is offline, before anything was sent.
CREATE OR REPLACE FUNCTION public.mimo_prospeccao_concluir(_id uuid, _reserva uuid, _estado text, _message_id text DEFAULT NULL, _motivo text DEFAULT '', _texto text DEFAULT '')
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE e public.mimo_prospeccao_envios; c public.mimo_prospeccao_campanhas;
BEGIN
 IF _estado NOT IN ('enviada','falha','incerta','pulada','pendente') THEN RAISE EXCEPTION 'Estado inválido'; END IF;
 SELECT * INTO e FROM public.mimo_prospeccao_envios WHERE id = _id AND reserva = _reserva AND estado = 'enviando' FOR UPDATE;
 IF e.id IS NULL THEN RETURN false; END IF;
 IF _estado = 'pendente' THEN
  UPDATE public.mimo_prospeccao_envios SET estado = 'pendente', reserva = NULL, reservado_em = NULL WHERE id = e.id;
  UPDATE public.mimo_prospeccao_campanhas SET estado = 'pausada', aviso = left(coalesce(_motivo,''),300), updated_at = clock_timestamp()
  WHERE id = e.campanha_id AND estado = 'ativa';
  RETURN true;
 END IF;
 UPDATE public.mimo_prospeccao_envios SET estado = _estado, message_id = _message_id, motivo = left(coalesce(_motivo,''),300),
  texto = left(coalesce(_texto,''),2000), enviado_em = CASE WHEN _estado = 'enviada' THEN clock_timestamp() END
 WHERE id = e.id;
 IF _estado = 'enviada' THEN
  SELECT * INTO c FROM public.mimo_prospeccao_campanhas WHERE id = e.campanha_id;
  UPDATE public.mimo_carteira_unidades SET situacao = 'Em contato', updated_at = clock_timestamp()
  WHERE id = e.unidade_id AND empresa_id = e.empresa_id AND situacao = 'Não abordado';
  INSERT INTO public.mimo_carteira_atividades(empresa_id, unidade_id, tipo, prazo, descricao, concluida_em, resultado, autor_id)
  VALUES (e.empresa_id, e.unidade_id, 'WhatsApp', clock_timestamp(),
   left('Prospecção em massa "' || c.nome || '": mensagem enviada para ' || coalesce(nullif(e.nome,''),'o contato') || ' (' || e.telefone || ').', 2000),
   clock_timestamp(), 'Mensagem enviada', c.criado_por);
 END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.mimo_prospeccao_concluir(uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_prospeccao_concluir(uuid, uuid, text, text, text, text) TO service_role;
