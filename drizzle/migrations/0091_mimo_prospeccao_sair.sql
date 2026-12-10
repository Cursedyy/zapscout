-- Prospecção em massa: quem responde SAIR (ou pede para parar) nunca mais recebe prospecção.
-- Aplicar DEPOIS da 0073 (usa as tabelas e funções dela). Nada é enviado por esta migração.
--  * mimo_prospeccao_saidas guarda o telefone que pediu para sair, para sempre, por empresa.
--  * mimo_prospeccao_registrar_saida (só o servidor) é chamada pelo webhook quando a resposta
--    ao número de prospecção é um pedido para parar. Repetir a chamada não muda nada.
--  * mimo_prospeccao_reservar confere a lista ANTES de cada envio e pula quem saiu;
--    mimo_prospeccao_criar não coloca na fila quem saiu.
--  * A Carteira registra o pedido e a unidade passa a "Sem interesse" se ainda estava
--    "Não abordado" ou "Em contato" (negociação e cliente não mudam).
-- O WhatsApp informa algumas contas antigas sem o nono dígito: toda comparação usa as duas formas.

CREATE OR REPLACE FUNCTION public.mimo_prospeccao_telefones(_tel text)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=public,pg_temp AS $$
 SELECT CASE
  WHEN _tel ~ '^55[1-9][0-9]9[0-9]{8}$' THEN ARRAY[_tel, left(_tel,4) || right(_tel,8)]
  WHEN _tel ~ '^55[1-9][0-9][0-9]{8}$' THEN ARRAY[_tel, left(_tel,4) || '9' || right(_tel,8)]
  ELSE ARRAY[_tel] END
$$;
REVOKE ALL ON FUNCTION public.mimo_prospeccao_telefones(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimo_prospeccao_telefones(text) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.mimo_prospeccao_saidas (
 empresa_id uuid NOT NULL REFERENCES public.empresas(id),
 telefone text NOT NULL CHECK (telefone ~ '^55[1-9][0-9][0-9]{8,9}$'),
 vinculo_id uuid REFERENCES public.mimo_whatsapp_vinculos(id),
 envio_id uuid REFERENCES public.mimo_prospeccao_envios(id),
 message_id text,
 texto text NOT NULL DEFAULT '' CHECK (length(texto) <= 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (empresa_id, telefone)
);
ALTER TABLE public.mimo_prospeccao_saidas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_prospeccao_saidas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_prospeccao_saidas TO authenticated;
DROP POLICY IF EXISTS prospeccao_saida_read ON public.mimo_prospeccao_saidas;
CREATE POLICY prospeccao_saida_read ON public.mimo_prospeccao_saidas FOR SELECT TO authenticated
 USING (public.tem_papel_empresa(empresa_id, auth.uid(), ARRAY['administrador','gestor']::public.empresa_papel[]));

-- Quando o contato de um envio pediu para sair (para a tela contar e mostrar).
ALTER TABLE public.mimo_prospeccao_envios ADD COLUMN IF NOT EXISTS saiu_em timestamptz;

-- Servidor apenas. _telefone já normalizado pelo webhook (só dígitos, com 55).
-- Registra a saída quando o telefone recebeu prospecção ou escreveu para um número de prospecção.
CREATE OR REPLACE FUNCTION public.mimo_prospeccao_registrar_saida(_vinculo uuid, _telefone text, _message_id text DEFAULT NULL, _texto text DEFAULT '')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.mimo_whatsapp_vinculos; tels text[]; e public.mimo_prospeccao_envios; c public.mimo_prospeccao_campanhas; ok int;
BEGIN
 SELECT * INTO v FROM public.mimo_whatsapp_vinculos WHERE id = _vinculo;
 IF v.id IS NULL OR _telefone IS NULL OR _telefone !~ '^55[1-9][0-9][0-9]{8,9}$' THEN
  RETURN jsonb_build_object('registrada', false, 'motivo', 'dados_invalidos');
 END IF;
 tels := public.mimo_prospeccao_telefones(_telefone);
 -- Duas mensagens SAIR ao mesmo tempo (com e sem o nono dígito) gravam uma saída só.
 PERFORM pg_advisory_xact_lock(hashtext('mimo_prospeccao_saida:' || v.empresa_id::text || ':' || right(_telefone, 8)));
 -- O envio mais recente já feito para esse telefone (é ele que liga a saída à unidade).
 SELECT s.* INTO e FROM public.mimo_prospeccao_envios s
 WHERE s.empresa_id = v.empresa_id AND s.telefone = ANY(tels) AND s.estado IN ('enviando','enviada','incerta','falha')
 ORDER BY s.ordem DESC LIMIT 1;
 IF e.id IS NULL AND NOT EXISTS (SELECT 1 FROM public.mimo_prospeccao_campanhas k WHERE k.empresa_id = v.empresa_id AND k.vinculo_id = v.id) THEN
  RETURN jsonb_build_object('registrada', false, 'motivo', 'fora_da_prospeccao');
 END IF;
 IF EXISTS (SELECT 1 FROM public.mimo_prospeccao_saidas x WHERE x.empresa_id = v.empresa_id AND x.telefone = ANY(tels)) THEN
  RETURN jsonb_build_object('registrada', true, 'nova', false);
 END IF;
 INSERT INTO public.mimo_prospeccao_saidas(empresa_id, telefone, vinculo_id, envio_id, message_id, texto)
 VALUES (v.empresa_id, coalesce(e.telefone, _telefone), v.id, e.id, left(_message_id, 200), left(coalesce(_texto,''), 500))
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS ok = ROW_COUNT;
 IF ok = 0 THEN RETURN jsonb_build_object('registrada', true, 'nova', false); END IF;
 -- Envios ainda na fila para esse telefone não saem.
 UPDATE public.mimo_prospeccao_envios SET estado = 'pulada', motivo = 'Pediu para não receber mensagens (SAIR)', saiu_em = clock_timestamp()
 WHERE empresa_id = v.empresa_id AND telefone = ANY(tels) AND estado = 'pendente';
 UPDATE public.mimo_prospeccao_envios SET saiu_em = clock_timestamp()
 WHERE empresa_id = v.empresa_id AND telefone = ANY(tels) AND saiu_em IS NULL;
 IF e.id IS NOT NULL THEN
  SELECT * INTO c FROM public.mimo_prospeccao_campanhas WHERE id = e.campanha_id;
  UPDATE public.mimo_carteira_unidades SET situacao = 'Sem interesse', updated_at = clock_timestamp()
  WHERE id = e.unidade_id AND empresa_id = e.empresa_id AND situacao IN ('Não abordado','Em contato');
  INSERT INTO public.mimo_carteira_atividades(empresa_id, unidade_id, tipo, prazo, descricao, concluida_em, resultado, autor_id)
  VALUES (e.empresa_id, e.unidade_id, 'WhatsApp', clock_timestamp(),
   left(coalesce(nullif(e.nome,''),'O contato') || ' (' || e.telefone || ') pediu para não receber mais mensagens da prospecção "'
    || c.nome || '". Não enviar nova prospecção para este número.', 2000),
   clock_timestamp(), 'Pediu para sair (SAIR)', c.criado_por);
 END IF;
 RETURN jsonb_build_object('registrada', true, 'nova', true);
END $$;
REVOKE ALL ON FUNCTION public.mimo_prospeccao_registrar_saida(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_prospeccao_registrar_saida(uuid, text, text, text) TO service_role;

-- Igual à 0073, mais: quem saiu não entra na fila (conta como "saiu").
CREATE OR REPLACE FUNCTION public.mimo_prospeccao_criar(_empresa uuid, _dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_prospeccao_campanhas; d jsonb; tel text; total int := 0; novos int := 0; leads int := 0; repetidos int := 0; invalidos int := 0; saidas int := 0; ok int;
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
  IF EXISTS (SELECT 1 FROM public.mimo_prospeccao_saidas x WHERE x.empresa_id = _empresa AND x.telefone = ANY(public.mimo_prospeccao_telefones(tel))) THEN
   saidas := saidas + 1; CONTINUE;
  END IF;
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
 RETURN jsonb_build_object('id', c.id, 'total', total, 'na_fila', novos, 'ja_sao_leads', leads, 'ja_abordados', repetidos, 'invalidos', invalidos, 'pediram_sair', saidas);
END $$;
REVOKE ALL ON FUNCTION public.mimo_prospeccao_criar(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mimo_prospeccao_criar(uuid, jsonb) TO authenticated;

-- Igual à 0073, mais: a lista de quem saiu é conferida imediatamente antes de cada envio.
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
