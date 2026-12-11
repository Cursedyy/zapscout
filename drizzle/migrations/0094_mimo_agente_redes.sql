-- Agente das redes: responde, pelo próprio chip de disparo, quem respondeu a uma campanha da
-- Prospecção em massa (lojas Mundo Verde, Bio Mundo, Cia da Saúde...). Roteiro próprio, separado
-- do agente de atendimento: agradece, descobre quem compra, anota o contato de compras, manda o
-- catálogo e passa para a equipe quando o assunto é preço, pedido ou condição.
--  * mimo_redes_agente: liga e desliga por empresa (sem linha = ligado).
--  * mimo_redes_conversas: uma por envio da campanha que recebeu resposta.
--  * mimo_redes_mensagens: o que a loja escreveu e o que o agente respondeu.
-- O webhook chama mimo_redes_receber (mensagem da loja) e mimo_redes_eco (mensagem que saiu do
-- chip). Mensagem que saiu do chip e não foi o agente = alguém da equipe respondeu: o agente para.
-- Só o servidor (service_role) lê e escreve; o painel passa por funções de servidor que conferem
-- o papel. Aplicar DEPOIS da 0091 (usa mimo_prospeccao_telefones e mimo_prospeccao_saidas).
-- Ao aplicar, as respostas das últimas 24 h que ainda não tiveram retorno entram na fila.

CREATE TABLE IF NOT EXISTS public.mimo_redes_agente (
 empresa_id uuid PRIMARY KEY REFERENCES public.empresas(id),
 ativo boolean NOT NULL DEFAULT true,
 atualizado_por uuid REFERENCES auth.users(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mimo_redes_conversas (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 empresa_id uuid NOT NULL REFERENCES public.empresas(id),
 envio_id uuid NOT NULL UNIQUE REFERENCES public.mimo_prospeccao_envios(id),
 vinculo_id uuid NOT NULL REFERENCES public.mimo_whatsapp_vinculos(id),
 unidade_id uuid NOT NULL,
 -- Telefone como o WhatsApp informou (é para ele que a resposta vai).
 telefone text NOT NULL CHECK (telefone ~ '^55[1-9][0-9][0-9]{8,9}$'),
 estado text NOT NULL DEFAULT 'agente' CHECK (estado IN ('agente','equipe','encerrada')),
 motivo text NOT NULL DEFAULT '' CHECK (length(motivo) <= 300),
 respostas smallint NOT NULL DEFAULT 0,
 contato_compras jsonb,
 catalogo_enviado boolean NOT NULL DEFAULT false,
 resumo text NOT NULL DEFAULT '' CHECK (length(resumo) <= 500),
 proxima_em timestamptz,
 reserva uuid,
 reservado_em timestamptz,
 tentativas smallint NOT NULL DEFAULT 0,
 -- Texto que o agente está enviando agora (o eco dele não é "a equipe respondeu").
 pendente text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS mimo_redes_conversas_fila
 ON public.mimo_redes_conversas (proxima_em) WHERE estado = 'agente' AND proxima_em IS NOT NULL;
CREATE INDEX IF NOT EXISTS mimo_redes_conversas_painel
 ON public.mimo_redes_conversas (empresa_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.mimo_redes_mensagens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 conversa_id uuid NOT NULL REFERENCES public.mimo_redes_conversas(id) ON DELETE CASCADE,
 direcao text NOT NULL CHECK (direcao IN ('recebida','enviada','equipe')),
 texto text NOT NULL DEFAULT '' CHECK (length(texto) <= 4000),
 message_id text CHECK (message_id IS NULL OR length(message_id) <= 200),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (conversa_id, message_id)
);
CREATE INDEX IF NOT EXISTS mimo_redes_mensagens_conversa
 ON public.mimo_redes_mensagens (conversa_id, created_at);

ALTER TABLE public.mimo_redes_agente ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_redes_conversas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_redes_mensagens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_redes_agente, public.mimo_redes_conversas, public.mimo_redes_mensagens FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.mimo_redes_agente, public.mimo_redes_conversas, public.mimo_redes_mensagens TO service_role;

-- Envio de campanha deste chip que recebeu a resposta (o mais recente para o telefone).
CREATE OR REPLACE FUNCTION public.mimo_redes_envio(_vinculo uuid, _telefone text)
RETURNS public.mimo_prospeccao_envios LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT e.* FROM public.mimo_prospeccao_envios e
 JOIN public.mimo_prospeccao_campanhas c ON c.id = e.campanha_id AND c.empresa_id = e.empresa_id
 WHERE c.vinculo_id = _vinculo AND e.telefone = ANY(public.mimo_prospeccao_telefones(_telefone))
   AND e.estado IN ('enviada','incerta')
 ORDER BY e.ordem DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.mimo_redes_envio(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_envio(uuid, text) TO service_role;

-- Mensagem da loja para o chip. Responde depois de 50 s sem mensagem nova (junta as mensagens).
CREATE OR REPLACE FUNCTION public.mimo_redes_receber(_vinculo uuid, _telefone text, _message_id text, _texto text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v public.mimo_whatsapp_vinculos; e public.mimo_prospeccao_envios; c public.mimo_redes_conversas; ok int;
BEGIN
 SELECT * INTO v FROM public.mimo_whatsapp_vinculos WHERE id = _vinculo;
 IF v.id IS NULL OR NOT v.ativo OR v.instancia_id IS NULL OR v.finalidade IS DISTINCT FROM 'entrada'
  OR _telefone IS NULL OR _telefone !~ '^55[1-9][0-9][0-9]{8,9}$' THEN
  RETURN jsonb_build_object('registrada', false, 'motivo', 'fora_da_prospeccao');
 END IF;
 e := public.mimo_redes_envio(v.id, _telefone);
 IF e.id IS NULL THEN RETURN jsonb_build_object('registrada', false, 'motivo', 'fora_da_prospeccao'); END IF;
 IF EXISTS (SELECT 1 FROM public.mimo_prospeccao_saidas s WHERE s.empresa_id = e.empresa_id AND s.telefone = ANY(public.mimo_prospeccao_telefones(_telefone))) THEN
  RETURN jsonb_build_object('registrada', false, 'motivo', 'saiu');
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('mimo_redes:' || e.id::text));
 INSERT INTO public.mimo_redes_conversas(empresa_id, envio_id, vinculo_id, unidade_id, telefone)
 VALUES (e.empresa_id, e.id, v.id, e.unidade_id, _telefone) ON CONFLICT (envio_id) DO NOTHING;
 SELECT * INTO c FROM public.mimo_redes_conversas WHERE envio_id = e.id FOR UPDATE;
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
REVOKE ALL ON FUNCTION public.mimo_redes_receber(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_receber(uuid, text, text, text) TO service_role;

-- Mensagem que saiu do chip para a loja. Se não foi o agente (nem a mensagem da campanha),
-- alguém da equipe respondeu pelo celular: o agente para de responder essa loja.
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
             AND (m.message_id = _message_id OR regexp_replace(btrim(m.texto), '\s+', ' ', 'g') = t)) THEN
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

-- Reserva a próxima conversa para responder. Segunda a sábado, das 8h às 20h (São Paulo):
-- fora disso a mensagem espera e é respondida na abertura.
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
   AND coalesce((SELECT a.ativo FROM public.mimo_redes_agente a WHERE a.empresa_id = x.empresa_id), true)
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

-- Antes de enviar: confere que a reserva vale e que ninguém assumiu; guarda o texto (eco).
CREATE OR REPLACE FUNCTION public.mimo_redes_preparar(_id uuid, _reserva uuid, _texto text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 UPDATE public.mimo_redes_conversas SET pendente = left(_texto, 4000)
 WHERE id = _id AND reserva = _reserva AND estado = 'agente'
   AND coalesce((SELECT a.ativo FROM public.mimo_redes_agente a WHERE a.empresa_id = mimo_redes_conversas.empresa_id), true);
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.mimo_redes_preparar(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_preparar(uuid, uuid, text) TO service_role;

-- Resultado do envio. _r: {envio: enviada|falha|cancelada, texto, message_id, estado: agente|equipe|encerrada,
-- motivo, contato_compras: {nome, telefone}, catalogo, interesse: sim|nao|indefinido, resumo, erro}.
CREATE OR REPLACE FUNCTION public.mimo_redes_concluir(_id uuid, _reserva uuid, _r jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_redes_conversas; e public.mimo_prospeccao_envios; k public.mimo_prospeccao_campanhas;
 novo text := coalesce(_r->>'estado','agente'); cc jsonb := _r->'contato_compras'; contato uuid; tel text; nome text;
 descricao text; nova_msg boolean;
BEGIN
 SELECT * INTO c FROM public.mimo_redes_conversas WHERE id = _id AND reserva = _reserva FOR UPDATE;
 IF c.id IS NULL THEN RETURN false; END IF;
 IF coalesce(_r->>'envio','') <> 'enviada' THEN
  UPDATE public.mimo_redes_conversas SET reserva = NULL, pendente = NULL,
   proxima_em = CASE WHEN _r->>'envio' = 'cancelada' THEN NULL ELSE clock_timestamp() + interval '2 minutes' END,
   motivo = left(coalesce(_r->>'erro', motivo), 300), updated_at = clock_timestamp()
  WHERE id = c.id;
  RETURN true;
 END IF;
 IF novo NOT IN ('agente','equipe','encerrada') THEN novo := 'equipe'; END IF;
 INSERT INTO public.mimo_redes_mensagens(conversa_id, direcao, texto, message_id)
 VALUES (c.id, 'enviada', left(coalesce(_r->>'texto',''), 4000), left(coalesce(_r->>'message_id', gen_random_uuid()::text), 200))
 ON CONFLICT (conversa_id, message_id) DO NOTHING;
 -- Loja escreveu de novo enquanto o agente respondia: responde de novo depois.
 nova_msg := EXISTS (SELECT 1 FROM public.mimo_redes_mensagens m WHERE m.conversa_id = c.id AND m.direcao = 'recebida' AND m.created_at > c.reservado_em);
 IF jsonb_typeof(cc) <> 'object' OR coalesce(cc->>'telefone','') !~ '^55[1-9][0-9][0-9]{8,9}$' THEN cc := NULL; END IF;
 UPDATE public.mimo_redes_conversas SET
  estado = CASE WHEN estado = 'agente' THEN novo ELSE estado END,
  motivo = CASE WHEN novo = 'agente' THEN '' ELSE left(coalesce(_r->>'motivo',''), 300) END,
  respostas = respostas + 1,
  catalogo_enviado = catalogo_enviado OR coalesce((_r->>'catalogo')::boolean, false),
  contato_compras = coalesce(cc, contato_compras),
  resumo = left(coalesce(nullif(_r->>'resumo',''), resumo), 500),
  proxima_em = CASE WHEN novo = 'agente' AND nova_msg THEN clock_timestamp() + interval '20 seconds' ELSE NULL END,
  tentativas = 0, reserva = NULL, pendente = NULL, updated_at = clock_timestamp()
 WHERE id = c.id;

 SELECT * INTO e FROM public.mimo_prospeccao_envios WHERE id = c.envio_id;
 SELECT * INTO k FROM public.mimo_prospeccao_campanhas WHERE id = e.campanha_id;
 -- Contato de compras indicado pela loja vira contato "Comprador" da unidade na Carteira.
 IF cc IS NOT NULL AND c.contato_compras IS NULL THEN
  tel := cc->>'telefone';
  nome := left(coalesce(nullif(btrim(cc->>'nome'),''), 'Compras'), 200);
  SELECT ct.id INTO contato FROM public.mimo_carteira_contatos ct
  JOIN public.mimo_carteira_contato_unidades cu ON cu.contato_id = ct.id AND cu.unidade_id = c.unidade_id
  WHERE ct.empresa_id = c.empresa_id AND regexp_replace(ct.whatsapp || ct.telefone, '\D', '', 'g') LIKE '%' || right(tel, 8) || '%' LIMIT 1;
  IF contato IS NULL THEN
   INSERT INTO public.mimo_carteira_contatos(empresa_id, nome, whatsapp) VALUES (c.empresa_id, nome, tel) RETURNING id INTO contato;
   INSERT INTO public.mimo_carteira_contato_unidades(empresa_id, unidade_id, contato_id, papel)
   VALUES (c.empresa_id, c.unidade_id, contato, 'Comprador') ON CONFLICT DO NOTHING;
  END IF;
 END IF;
 IF _r->>'interesse' = 'nao' THEN
  UPDATE public.mimo_carteira_unidades SET situacao = 'Sem interesse', updated_at = clock_timestamp()
  WHERE id = c.unidade_id AND empresa_id = c.empresa_id AND situacao IN ('Não abordado','Em contato');
 ELSE
  UPDATE public.mimo_carteira_unidades SET situacao = 'Em contato', updated_at = clock_timestamp()
  WHERE id = c.unidade_id AND empresa_id = c.empresa_id AND situacao = 'Não abordado';
 END IF;
 descricao := 'Agente das redes ("' || coalesce(k.nome,'') || '") respondeu: "' || left(coalesce(_r->>'texto',''), 600) || '"';
 IF cc IS NOT NULL AND c.contato_compras IS NULL THEN
  descricao := descricao || E'\nContato de compras: ' || coalesce(nullif(btrim(cc->>'nome'),''), 'sem nome') || ' (' || (cc->>'telefone') || ').';
 END IF;
 IF novo = 'equipe' THEN descricao := descricao || E'\nPassado para a equipe: ' || coalesce(nullif(_r->>'motivo',''), 'sem motivo') || '.'; END IF;
 INSERT INTO public.mimo_carteira_atividades(empresa_id, unidade_id, tipo, prazo, descricao, concluida_em, resultado, autor_id)
 VALUES (c.empresa_id, c.unidade_id, 'WhatsApp', clock_timestamp(), left(descricao, 2000), clock_timestamp(),
  CASE WHEN novo = 'equipe' THEN 'Passado para a equipe' WHEN _r->>'interesse' = 'nao' THEN 'Sem interesse' ELSE 'Resposta do agente' END,
  k.criado_por);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.mimo_redes_concluir(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_concluir(uuid, uuid, jsonb) TO service_role;

-- Respostas das últimas 24 h que chegaram antes desta migração entram na fila.
INSERT INTO public.mimo_redes_conversas(empresa_id, envio_id, vinculo_id, unidade_id, telefone, proxima_em)
SELECT DISTINCT ON (e.id) e.empresa_id, e.id, ev.vinculo_id, e.unidade_id, l.telefone_normalizado, clock_timestamp()
FROM public.mimo_whatsapp_eventos ev
JOIN public.mimo_leads l ON l.id = ev.lead_id
JOIN public.mimo_whatsapp_vinculos v ON v.id = ev.vinculo_id AND v.instancia_id IS NOT NULL AND v.finalidade = 'entrada'
JOIN public.mimo_prospeccao_campanhas k ON k.vinculo_id = v.id
JOIN public.mimo_prospeccao_envios e ON e.campanha_id = k.id AND e.estado IN ('enviada','incerta')
 AND e.telefone = ANY(public.mimo_prospeccao_telefones(l.telefone_normalizado)) AND e.enviado_em <= ev.contato_em
WHERE ev.direcao = 'recebida' AND ev.contato_em > now() - interval '24 hours'
  AND l.telefone_normalizado ~ '^55[1-9][0-9][0-9]{8,9}$'
  AND NOT EXISTS (SELECT 1 FROM public.mimo_prospeccao_saidas s WHERE s.empresa_id = e.empresa_id
                  AND s.telefone = ANY(public.mimo_prospeccao_telefones(l.telefone_normalizado)))
ORDER BY e.id, ev.contato_em
ON CONFLICT (envio_id) DO NOTHING;
INSERT INTO public.mimo_redes_mensagens(conversa_id, direcao, texto, message_id, created_at)
SELECT c.id, ev.direcao, left(ev.texto, 4000), left(ev.message_id, 200), ev.contato_em
FROM public.mimo_redes_conversas c
JOIN public.mimo_prospeccao_envios e ON e.id = c.envio_id
JOIN public.mimo_leads l ON l.telefone_normalizado = c.telefone AND l.empresa_id = c.empresa_id
JOIN public.mimo_whatsapp_eventos ev ON ev.lead_id = l.id AND ev.vinculo_id = c.vinculo_id AND ev.direcao = 'recebida'
WHERE ev.contato_em >= e.enviado_em AND c.respostas = 0
ON CONFLICT (conversa_id, message_id) DO NOTHING;
