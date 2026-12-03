-- Apply after a verified backup. Not applied by publishing; the audit works without it (results are only not kept).
-- Run once, as a whole (single transaction). Idempotent.
-- MiMo: histórico das auditorias de conversas do agente de atendimento (últimos 7 dias).
-- Append-only: cada execução grava um cabeçalho (quem, quando, período) e os itens avaliados pelo servidor.
-- Nada é editado nem apagado. Escrita só pelas RPCs abaixo (service_role, administrador/gestor ativo
-- reconferido); leitura direta só por administrador/gestor (RLS).

CREATE TABLE IF NOT EXISTS public.mimo_agente_auditorias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  ator_id uuid NOT NULL,
  periodo_inicio timestamptz NOT NULL,
  periodo_fim timestamptz NOT NULL CHECK (periodo_fim > periodo_inicio),
  candidatas integer NOT NULL CHECK (candidatas >= 0),
  auditadas integer NOT NULL CHECK (auditadas >= 0 AND auditadas <= candidatas),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, empresa_id)
);
CREATE INDEX IF NOT EXISTS mimo_agente_auditorias_empresa ON public.mimo_agente_auditorias (empresa_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.mimo_agente_auditoria_itens (
  auditoria_id uuid NOT NULL,
  empresa_id uuid NOT NULL,
  conversa_id uuid NOT NULL REFERENCES public.mimo_agente_conversas(id),
  oportunidade text CHECK (oportunidade IN ('alta','media','baixa','nenhuma')),
  avaliacao text NOT NULL CHECK (avaliacao IN ('modelo','sem_modelo','falha')),
  sem_modelo_por text NOT NULL DEFAULT '' CHECK (length(sem_modelo_por) <= 40),
  motivo text NOT NULL DEFAULT '' CHECK (length(motivo) <= 300),
  proxima_acao text NOT NULL DEFAULT '' CHECK (length(proxima_acao) <= 300),
  sinais text[] NOT NULL DEFAULT '{}' CHECK (cardinality(sinais) <= 20),
  estado text NOT NULL CHECK (length(estado) <= 40),
  motivo_conversa text NOT NULL DEFAULT '' CHECK (length(motivo_conversa) <= 80),
  etapa text CHECK (length(etapa) <= 40),
  ultima_mensagem_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (auditoria_id, conversa_id),
  FOREIGN KEY (auditoria_id, empresa_id) REFERENCES public.mimo_agente_auditorias(id, empresa_id)
);

CREATE OR REPLACE FUNCTION public.mimo_agente_auditoria_imutavel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Auditoria do agente é somente inclusão';
END $$;
DROP TRIGGER IF EXISTS mimo_agente_auditorias_imutavel ON public.mimo_agente_auditorias;
CREATE TRIGGER mimo_agente_auditorias_imutavel BEFORE UPDATE OR DELETE ON public.mimo_agente_auditorias
  FOR EACH ROW EXECUTE FUNCTION public.mimo_agente_auditoria_imutavel();
DROP TRIGGER IF EXISTS mimo_agente_auditoria_itens_imutavel ON public.mimo_agente_auditoria_itens;
CREATE TRIGGER mimo_agente_auditoria_itens_imutavel BEFORE UPDATE OR DELETE ON public.mimo_agente_auditoria_itens
  FOR EACH ROW EXECUTE FUNCTION public.mimo_agente_auditoria_imutavel();

ALTER TABLE public.mimo_agente_auditorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_agente_auditoria_itens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_agente_auditorias, public.mimo_agente_auditoria_itens FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_agente_auditorias, public.mimo_agente_auditoria_itens TO authenticated;
GRANT SELECT ON public.mimo_agente_auditorias, public.mimo_agente_auditoria_itens TO service_role;
DROP POLICY IF EXISTS mimo_agente_auditorias_gestao ON public.mimo_agente_auditorias;
CREATE POLICY mimo_agente_auditorias_gestao ON public.mimo_agente_auditorias FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, auth.uid(), ARRAY['administrador','gestor']::public.empresa_papel[]));
DROP POLICY IF EXISTS mimo_agente_auditoria_itens_gestao ON public.mimo_agente_auditoria_itens;
CREATE POLICY mimo_agente_auditoria_itens_gestao ON public.mimo_agente_auditoria_itens FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, auth.uid(), ARRAY['administrador','gestor']::public.empresa_papel[]));

-- Opens one audit run for an active administrador/gestor of the active MiMo company.
CREATE OR REPLACE FUNCTION public.mimo_agente_auditoria_iniciar(
  _empresa uuid, _ator uuid, _inicio timestamptz, _fim timestamptz, _candidatas integer, _auditadas integer
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE novo uuid;
BEGIN
  PERFORM 1 FROM public.empresas WHERE id = _empresa AND slug = 'mimo' AND ativa FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Empresa inválida'; END IF;
  PERFORM 1 FROM public.empresa_membros
    WHERE empresa_id = _empresa AND user_id = _ator AND ativo AND papel IN ('administrador','gestor') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Acesso negado'; END IF;
  INSERT INTO public.mimo_agente_auditorias (empresa_id, ator_id, periodo_inicio, periodo_fim, candidatas, auditadas)
  VALUES (_empresa, _ator, _inicio, _fim, _candidatas, _auditadas) RETURNING id INTO novo;
  RETURN novo;
END $$;

-- Appends evaluated items to the caller's own run; repeated conversations are ignored (idempotent batches).
CREATE OR REPLACE FUNCTION public.mimo_agente_auditoria_itens_registrar(
  _empresa uuid, _ator uuid, _auditoria uuid, _itens jsonb
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  PERFORM 1 FROM public.empresa_membros
    WHERE empresa_id = _empresa AND user_id = _ator AND ativo AND papel IN ('administrador','gestor') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Acesso negado'; END IF;
  PERFORM 1 FROM public.mimo_agente_auditorias WHERE id = _auditoria AND empresa_id = _empresa AND ator_id = _ator;
  IF NOT FOUND THEN RAISE EXCEPTION 'Auditoria inválida'; END IF;
  IF jsonb_typeof(_itens) <> 'array' OR jsonb_array_length(_itens) > 20 THEN RAISE EXCEPTION 'Itens inválidos'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(_itens) i
    WHERE NOT EXISTS (SELECT 1 FROM public.mimo_agente_conversas c
      WHERE c.id = (i->>'conversa_id')::uuid AND c.empresa_id = _empresa)
  ) THEN RAISE EXCEPTION 'Conversa fora da empresa'; END IF;
  INSERT INTO public.mimo_agente_auditoria_itens (
    auditoria_id, empresa_id, conversa_id, oportunidade, avaliacao, sem_modelo_por, motivo, proxima_acao,
    sinais, estado, motivo_conversa, etapa, ultima_mensagem_em)
  SELECT _auditoria, _empresa, (i->>'conversa_id')::uuid, nullif(i->>'oportunidade', ''), i->>'avaliacao',
    coalesce(i->>'sem_modelo_por', ''), left(coalesce(i->>'motivo', ''), 300), left(coalesce(i->>'proxima_acao', ''), 300),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(i->'sinais')), '{}'), i->>'estado',
    coalesce(i->>'motivo_conversa', ''), nullif(i->>'etapa', ''), nullif(i->>'ultima_mensagem_em', '')::timestamptz
  FROM jsonb_array_elements(_itens) i
  ON CONFLICT (auditoria_id, conversa_id) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION public.mimo_agente_auditoria_iniciar(uuid, uuid, timestamptz, timestamptz, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mimo_agente_auditoria_itens_registrar(uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_agente_auditoria_iniciar(uuid, uuid, timestamptz, timestamptz, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.mimo_agente_auditoria_itens_registrar(uuid, uuid, uuid, jsonb) TO service_role;

COMMENT ON TABLE public.mimo_agente_auditorias IS 'Execuções da auditoria de conversas do agente (somente leitura das conversas; somente inclusão aqui).';
COMMENT ON TABLE public.mimo_agente_auditoria_itens IS 'Conversas avaliadas em cada auditoria do agente: sinais determinísticos e avaliação do modelo.';
