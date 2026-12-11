-- Agente das redes: quando a loja indica o contato de compras, o próprio chip da campanha chama
-- esse contato (mensagem padrão, sem preço) e a Carteira registra a abordagem. Aplicar DEPOIS da 0094.
-- Conversas que já tinham contato de compras ao aplicar são marcadas como chamadas (a equipe já chamou).

ALTER TABLE public.mimo_redes_conversas ADD COLUMN IF NOT EXISTS compras_chamado_em timestamptz;
ALTER TABLE public.mimo_redes_conversas ADD COLUMN IF NOT EXISTS compras_tentativas smallint NOT NULL DEFAULT 0;
UPDATE public.mimo_redes_conversas SET compras_chamado_em = clock_timestamp()
WHERE contato_compras IS NOT NULL AND compras_chamado_em IS NULL;
CREATE INDEX IF NOT EXISTS mimo_redes_conversas_compras
 ON public.mimo_redes_conversas (updated_at) WHERE contato_compras IS NOT NULL AND compras_chamado_em IS NULL;

-- Próximo contato de compras a chamar (segunda a sábado, 8h às 20h; 1 min depois da indicação).
-- Marca como chamado ao reservar: dois workers nunca mandam a mesma mensagem.
CREATE OR REPLACE FUNCTION public.mimo_redes_compras_reservar(_agora timestamptz DEFAULT clock_timestamp())
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_redes_conversas; u public.mimo_carteira_unidades; tel text;
 local timestamp := _agora AT TIME ZONE 'America/Sao_Paulo';
BEGIN
 IF extract(isodow FROM local) = 7 OR extract(hour FROM local) < 8 OR extract(hour FROM local) >= 20 THEN RETURN NULL; END IF;
 SELECT x.* INTO c FROM public.mimo_redes_conversas x
 WHERE x.contato_compras IS NOT NULL AND x.compras_chamado_em IS NULL AND x.updated_at <= _agora - interval '1 minute'
   AND coalesce((SELECT a.ativo FROM public.mimo_redes_agente a WHERE a.empresa_id = x.empresa_id), true)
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

-- Depois do envio (automático ou pelo painel): registra na conversa e na Carteira. Se o envio
-- falhou, tenta de novo em 1 min, no máximo 3 vezes.
CREATE OR REPLACE FUNCTION public.mimo_redes_compras_registrar(_id uuid, _texto text, _message_id text, _ok boolean, _autor uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.mimo_redes_conversas; nome text; autor uuid;
BEGIN
 SELECT * INTO c FROM public.mimo_redes_conversas WHERE id = _id FOR UPDATE;
 IF c.id IS NULL THEN RETURN false; END IF;
 nome := coalesce(nullif(btrim(c.contato_compras->>'nome'), ''), 'o contato de compras');
 IF NOT _ok THEN
  UPDATE public.mimo_redes_conversas SET
   compras_chamado_em = CASE WHEN compras_tentativas < 3 THEN NULL ELSE compras_chamado_em END,
   motivo = CASE WHEN compras_tentativas < 3 THEN motivo ELSE left('Não foi possível chamar ' || nome || ' pelo chip.', 300) END,
   updated_at = clock_timestamp()
  WHERE id = c.id;
  RETURN true;
 END IF;
 INSERT INTO public.mimo_redes_mensagens(conversa_id, direcao, texto, message_id)
 VALUES (c.id, 'equipe', left('Para ' || nome || ': ' || coalesce(_texto, ''), 4000), left(coalesce(_message_id, gen_random_uuid()::text), 200))
 ON CONFLICT (conversa_id, message_id) DO NOTHING;
 UPDATE public.mimo_redes_conversas SET estado = CASE WHEN estado = 'agente' THEN 'equipe' ELSE estado END,
  compras_chamado_em = coalesce(compras_chamado_em, clock_timestamp()),
  motivo = left('Chamamos ' || nome || ' pelo chip. A resposta chega em Leads.', 300),
  proxima_em = NULL, updated_at = clock_timestamp()
 WHERE id = c.id;
 SELECT k.criado_por INTO autor FROM public.mimo_prospeccao_envios e
 JOIN public.mimo_prospeccao_campanhas k ON k.id = e.campanha_id WHERE e.id = c.envio_id;
 INSERT INTO public.mimo_carteira_atividades(empresa_id, unidade_id, tipo, prazo, descricao, concluida_em, resultado, autor_id)
 VALUES (c.empresa_id, c.unidade_id, 'WhatsApp', clock_timestamp(),
  left('Contato de compras ' || nome || ' (' || (c.contato_compras->>'telefone') || ') chamado pelo chip: "' || coalesce(_texto, '') || '"', 2000),
  clock_timestamp(), 'Contato de compras chamado', coalesce(_autor, autor));
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.mimo_redes_compras_registrar(uuid, text, text, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_redes_compras_registrar(uuid, text, text, boolean, uuid) TO service_role;
