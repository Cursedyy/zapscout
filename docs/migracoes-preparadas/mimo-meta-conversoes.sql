-- Apply after a verified backup (Lovable SQL editor). Not applied by publishing; without it the panel shows "falta aplicar".
-- Run once, as a whole (single transaction). Idempotent.
-- MiMo: eventos de funil enviados ao Meta (Conversions API para mensagens / WhatsApp) para as
-- campanhas aprenderem com lead qualificado, pedido e faturamento reais.
-- Fila append-only: cada fato vira uma linha com chave única (nunca envia o mesmo evento duas vezes).
-- Escrita só pelo servidor (service_role); leitura por administrador/gestor/marketing (RLS).

CREATE TABLE IF NOT EXISTS public.mimo_meta_conversoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  lead_id uuid NOT NULL REFERENCES public.mimo_leads(id),
  pedido_id uuid REFERENCES public.mimo_tira_pedidos(id),
  evento text NOT NULL CHECK (evento IN ('LeadSubmitted','QualifiedLead','OrderCreated','Purchase','OrderCanceled')),
  chave text NOT NULL CHECK (length(chave) BETWEEN 1 AND 200),
  ocorrido_em timestamptz NOT NULL,
  valor numeric(14,2) CHECK (valor IS NULL OR valor >= 0),
  ctwa_clid text CHECK (ctwa_clid IS NULL OR length(ctwa_clid) BETWEEN 1 AND 500),
  anuncio_id text CHECK (anuncio_id IS NULL OR length(anuncio_id) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','enviado','erro','expirado')),
  tentativas integer NOT NULL DEFAULT 0 CHECK (tentativas >= 0),
  erro text CHECK (erro IS NULL OR length(erro) <= 500),
  enviado_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, chave)
);
CREATE INDEX IF NOT EXISTS mimo_meta_conversoes_fila ON public.mimo_meta_conversoes (empresa_id, status, ocorrido_em);
CREATE INDEX IF NOT EXISTS mimo_meta_conversoes_lead ON public.mimo_meta_conversoes (empresa_id, lead_id);

REVOKE ALL ON public.mimo_meta_conversoes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_meta_conversoes TO authenticated;
GRANT ALL ON public.mimo_meta_conversoes TO service_role;
ALTER TABLE public.mimo_meta_conversoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mimo_meta_conversoes_read ON public.mimo_meta_conversoes;
CREATE POLICY mimo_meta_conversoes_read ON public.mimo_meta_conversoes FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, auth.uid(), ARRAY['administrador','gestor','marketing','lider_marketing']::public.empresa_papel[]));

-- Monta a fila com os fatos dos últimos 7 dias (limite do Meta para event_time).
-- Só leads que conversaram pelo WhatsApp no número dos anúncios (_final8 = 8 últimos dígitos; NULL = qualquer número).
-- Pedidos de amostra (documento.amostra) ficam fora, como nas vendas.
CREATE OR REPLACE FUNCTION public.mimo_meta_conversoes_preparar(_empresa uuid, _final8 text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  desde timestamptz := now() - interval '6 days 20 hours';
  novas integer := 0;
  n integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.empresas WHERE id = _empresa AND slug = 'mimo' AND ativa) THEN
    RAISE EXCEPTION 'Empresa inválida';
  END IF;
  IF _final8 IS NOT NULL AND _final8 !~ '^[0-9]{8}$' THEN RAISE EXCEPTION 'Número inválido'; END IF;

  -- Fatos antigos que nunca saíram não podem mais ser enviados.
  UPDATE public.mimo_meta_conversoes SET status = 'expirado', updated_at = now()
   WHERE empresa_id = _empresa AND status IN ('pendente','erro') AND ocorrido_em < now() - interval '7 days';

  CREATE TEMP TABLE IF NOT EXISTS _mimo_meta_leads (lead_id uuid PRIMARY KEY, primeiro timestamptz, ctwa_clid text, anuncio_id text) ON COMMIT DROP;
  TRUNCATE _mimo_meta_leads;
  INSERT INTO _mimo_meta_leads (lead_id, primeiro, ctwa_clid, anuncio_id)
  SELECT e.lead_id, min(e.contato_em),
         (array_agg(e.referencia_anuncio->>'ctwa_clid' ORDER BY e.contato_em) FILTER (WHERE e.referencia_anuncio->>'ctwa_clid' <> ''))[1],
         (array_agg(e.referencia_anuncio->>'id' ORDER BY e.contato_em) FILTER (WHERE e.referencia_anuncio->>'id' <> ''))[1]
    FROM public.mimo_whatsapp_eventos e
    JOIN public.mimo_whatsapp_vinculos v ON v.id = e.vinculo_id
   WHERE e.empresa_id = _empresa AND e.lead_id IS NOT NULL AND e.direcao = 'recebida'
     AND (_final8 IS NULL OR right(regexp_replace(v.numero_comercial, '[^0-9]', '', 'g'), 8) = _final8)
   GROUP BY e.lead_id;

  -- Conversa iniciada (entrada do lead pelo WhatsApp).
  INSERT INTO public.mimo_meta_conversoes (empresa_id, lead_id, evento, chave, ocorrido_em, ctwa_clid, anuncio_id)
  SELECT _empresa, m.lead_id, 'LeadSubmitted', 'LeadSubmitted:' || m.lead_id, m.primeiro, left(m.ctwa_clid, 500), left(m.anuncio_id, 200)
    FROM _mimo_meta_leads m
   WHERE m.primeiro >= desde AND m.primeiro <= now()
  ON CONFLICT (empresa_id, chave) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; novas := novas + n;

  -- Lead qualificado: momento em que a qualificação virou "qualificado" (histórico), senão a última edição.
  INSERT INTO public.mimo_meta_conversoes (empresa_id, lead_id, evento, chave, ocorrido_em, ctwa_clid, anuncio_id)
  SELECT _empresa, l.id, 'QualifiedLead', 'QualifiedLead:' || l.id, q.em, left(m.ctwa_clid, 500), left(m.anuncio_id, 200)
    FROM public.mimo_leads l
    JOIN _mimo_meta_leads m ON m.lead_id = l.id
    CROSS JOIN LATERAL (
      SELECT coalesce((SELECT max(h.created_at) FROM public.mimo_lead_historico h
                        WHERE h.empresa_id = l.empresa_id AND h.lead_id = l.id
                          AND h.atual->>'qualificacao' = 'qualificado'
                          AND coalesce(h.anterior->>'qualificacao', '') <> 'qualificado'), l.updated_at) AS em
    ) q
   WHERE l.empresa_id = _empresa AND l.qualificacao = 'qualificado' AND q.em >= desde AND q.em <= now()
  ON CONFLICT (empresa_id, chave) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; novas := novas + n;

  -- Pedido confirmado, faturado e cancelado (primeira versão em cada estado). total é em centavos; valor vai em reais.
  INSERT INTO public.mimo_meta_conversoes (empresa_id, lead_id, pedido_id, evento, chave, ocorrido_em, valor, ctwa_clid, anuncio_id)
  SELECT _empresa, p.lead_id, p.id, f.evento, f.evento || ':' || p.id, f.em, round(p.total / 100.0, 2), left(m.ctwa_clid, 500), left(m.anuncio_id, 200)
    FROM public.mimo_tira_pedidos p
    JOIN _mimo_meta_leads m ON m.lead_id = p.lead_id
    CROSS JOIN LATERAL (
      SELECT 'OrderCreated'::text AS evento, min(v.created_at) AS em FROM public.mimo_tira_versoes v
       WHERE v.empresa_id = p.empresa_id AND v.pedido_id = p.id AND v.snapshot->>'status' IN ('confirmado','faturado','enviado','entregue')
      UNION ALL
      SELECT 'Purchase', min(v.created_at) FROM public.mimo_tira_versoes v
       WHERE v.empresa_id = p.empresa_id AND v.pedido_id = p.id AND v.snapshot->>'status' IN ('faturado','enviado','entregue')
      UNION ALL
      SELECT 'OrderCanceled', p.cancelado_em
       WHERE p.status = 'cancelado' AND EXISTS (SELECT 1 FROM public.mimo_tira_versoes v
         WHERE v.empresa_id = p.empresa_id AND v.pedido_id = p.id AND v.snapshot->>'status' IN ('confirmado','faturado','enviado','entregue'))
    ) f
   WHERE p.empresa_id = _empresa AND coalesce(p.documento->>'amostra', '') <> 'true'
     AND f.em IS NOT NULL AND f.em >= desde AND f.em <= now()
  ON CONFLICT (empresa_id, chave) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; novas := novas + n;

  RETURN novas;
END $$;
REVOKE ALL ON FUNCTION public.mimo_meta_conversoes_preparar(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_meta_conversoes_preparar(uuid, text) TO service_role;
