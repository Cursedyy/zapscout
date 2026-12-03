-- Prepared only. Apply once, as a whole, through the Lovable SQL editor after a verified backup.
-- The panel works before this migration: the "Análise de crédito" page shows "migração 0077 pendente".
-- MiMo: histórico de análises de crédito por CNPJ/CPF. Cada análise guarda o arquivo da consulta
-- (bucket privado) e uma linha do tempo append-only de decisões; nada é apagado nem sobrescrito.
-- Leitura: administrador, gestor, administrativo e vendedor ativos (RLS). Escrita só por RPC
-- security definer chamada pelo servidor (service_role), que reconfere empresa, vínculo e papel.
-- Decisão, limite e anulação: administrador, gestor e administrativo. Vendedor só anexa
-- (a análise nasce aguardando_decisao). Idempotente: pode rodar de novo sem efeito colateral.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('mimo-analise-credito', 'mimo-analise-credito', false, 10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Nenhum acesso direto do navegador ao bucket: envio por URL assinada de upload e download por URL
-- assinada curta, ambas emitidas pelo servidor depois de reconferir o acesso.
DROP POLICY IF EXISTS mimo_analise_credito_storage_privado ON storage.objects;
CREATE POLICY mimo_analise_credito_storage_privado ON storage.objects AS RESTRICTIVE FOR ALL
  TO anon, authenticated
  USING (bucket_id <> 'mimo-analise-credito') WITH CHECK (bucket_id <> 'mimo-analise-credito');

-- CPF (11) ou CNPJ (14) só com dígitos e dígitos verificadores corretos.
CREATE OR REPLACE FUNCTION public.mimo_documento_valido(_doc text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  soma integer;
  d1 integer;
  d2 integer;
  i integer;
  pesos integer[] := ARRAY[6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
BEGIN
  IF _doc IS NULL OR _doc !~ '^([0-9]{11}|[0-9]{14})$' OR _doc ~ '^(.)\1+$' THEN RETURN false; END IF;
  IF length(_doc) = 11 THEN
    soma := 0;
    FOR i IN 1..9 LOOP soma := soma + substr(_doc, i, 1)::integer * (11 - i); END LOOP;
    d1 := (soma * 10) % 11; IF d1 = 10 THEN d1 := 0; END IF;
    soma := 0;
    FOR i IN 1..10 LOOP soma := soma + substr(_doc, i, 1)::integer * (12 - i); END LOOP;
    d2 := (soma * 10) % 11; IF d2 = 10 THEN d2 := 0; END IF;
    RETURN d1 = substr(_doc, 10, 1)::integer AND d2 = substr(_doc, 11, 1)::integer;
  END IF;
  soma := 0;
  FOR i IN 1..12 LOOP soma := soma + substr(_doc, i, 1)::integer * pesos[i + 1]; END LOOP;
  d1 := soma % 11; d1 := CASE WHEN d1 < 2 THEN 0 ELSE 11 - d1 END;
  soma := 0;
  FOR i IN 1..13 LOOP soma := soma + substr(_doc, i, 1)::integer * pesos[i]; END LOOP;
  d2 := soma % 11; d2 := CASE WHEN d2 < 2 THEN 0 ELSE 11 - d2 END;
  RETURN d1 = substr(_doc, 13, 1)::integer AND d2 = substr(_doc, 14, 1)::integer;
END $$;
GRANT EXECUTE ON FUNCTION public.mimo_documento_valido(text) TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.mimo_analises_credito (
  id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  documento text NOT NULL CHECK (public.mimo_documento_valido(documento)),
  cliente_nome text NOT NULL CHECK (length(cliente_nome) BETWEEN 1 AND 160 AND cliente_nome ~ '[^[:space:]]'),
  arquivo_path text NOT NULL UNIQUE,
  arquivo_nome text NOT NULL CHECK (length(arquivo_nome) BETWEEN 1 AND 160),
  arquivo_mime text NOT NULL CHECK (arquivo_mime IN ('application/pdf', 'image/jpeg', 'image/png')),
  arquivo_tamanho integer NOT NULL CHECK (arquivo_tamanho BETWEEN 1 AND 10485760),
  observacao text CHECK (observacao IS NULL OR length(observacao) BETWEEN 1 AND 2000),
  registrado_por uuid NOT NULL,
  registrado_por_nome text NOT NULL,
  registrado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  versao integer NOT NULL DEFAULT 1 CHECK (versao >= 1),
  CONSTRAINT mimo_analises_credito_path_check CHECK (arquivo_path = empresa_id::text || '/' || documento || '/' || id::text
    || CASE arquivo_mime WHEN 'application/pdf' THEN '.pdf' WHEN 'image/png' THEN '.png' ELSE '.jpg' END)
);
CREATE INDEX IF NOT EXISTS mimo_analises_credito_documento_idx
  ON public.mimo_analises_credito (empresa_id, documento, registrado_em DESC);
CREATE INDEX IF NOT EXISTS mimo_analises_credito_recentes_idx
  ON public.mimo_analises_credito (empresa_id, registrado_em DESC);

-- Linha do tempo append-only: registro (versão 1), decisões e, no máximo, uma anulação final.
CREATE TABLE IF NOT EXISTS public.mimo_analises_credito_eventos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  analise_id uuid NOT NULL REFERENCES public.mimo_analises_credito(id),
  versao integer NOT NULL CHECK (versao >= 1),
  tipo text NOT NULL CHECK (tipo IN ('registro', 'decisao', 'anulacao')),
  decisao text CHECK (decisao IN ('aprovado', 'aprovado_com_condicao', 'negado', 'aguardando_decisao')),
  limite_centavos bigint CHECK (limite_centavos IS NULL OR limite_centavos BETWEEN 0 AND 100000000),
  condicao text CHECK (condicao IS NULL OR length(condicao) BETWEEN 1 AND 2000),
  motivo text CHECK (motivo IS NULL OR length(motivo) BETWEEN 5 AND 500),
  ator_id uuid NOT NULL,
  ator_nome text NOT NULL,
  ator_papel text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (analise_id, versao),
  CONSTRAINT mimo_analises_credito_eventos_forma_check CHECK (
    (tipo = 'anulacao' AND decisao IS NULL AND limite_centavos IS NULL AND condicao IS NULL AND motivo IS NOT NULL)
    OR (tipo <> 'anulacao' AND decisao IS NOT NULL AND motivo IS NULL
      AND (limite_centavos IS NULL OR decisao IN ('aprovado', 'aprovado_com_condicao'))
      AND (decisao <> 'aprovado_com_condicao' OR condicao IS NOT NULL)))
);
CREATE INDEX IF NOT EXISTS mimo_analises_credito_eventos_analise_idx
  ON public.mimo_analises_credito_eventos (analise_id, versao);

-- Imutabilidade garantida no banco (vale até para o service_role): sem DELETE/TRUNCATE; eventos
-- nunca mudam; a análise só avança a versão (concorrência otimista), sem tocar nos demais campos.
CREATE OR REPLACE FUNCTION public.mimo_analises_credito_imutavel()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'Análises de crédito não podem ser apagadas; use anular com motivo';
  END IF;
  IF TG_TABLE_NAME = 'mimo_analises_credito_eventos' THEN
    RAISE EXCEPTION 'Eventos de análise de crédito são imutáveis';
  END IF;
  IF (to_jsonb(NEW) - 'versao') IS DISTINCT FROM (to_jsonb(OLD) - 'versao') OR NEW.versao <> OLD.versao + 1 THEN
    RAISE EXCEPTION 'Análise de crédito é imutável; registre um novo evento';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.mimo_analises_credito_imutavel() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS mimo_analises_credito_imutavel ON public.mimo_analises_credito;
CREATE TRIGGER mimo_analises_credito_imutavel BEFORE UPDATE OR DELETE ON public.mimo_analises_credito
  FOR EACH ROW EXECUTE FUNCTION public.mimo_analises_credito_imutavel();
DROP TRIGGER IF EXISTS mimo_analises_credito_sem_truncate ON public.mimo_analises_credito;
CREATE TRIGGER mimo_analises_credito_sem_truncate BEFORE TRUNCATE ON public.mimo_analises_credito
  FOR EACH STATEMENT EXECUTE FUNCTION public.mimo_analises_credito_imutavel();
DROP TRIGGER IF EXISTS mimo_analises_credito_eventos_imutavel ON public.mimo_analises_credito_eventos;
CREATE TRIGGER mimo_analises_credito_eventos_imutavel BEFORE UPDATE OR DELETE ON public.mimo_analises_credito_eventos
  FOR EACH ROW EXECUTE FUNCTION public.mimo_analises_credito_imutavel();
DROP TRIGGER IF EXISTS mimo_analises_credito_eventos_sem_truncate ON public.mimo_analises_credito_eventos;
CREATE TRIGGER mimo_analises_credito_eventos_sem_truncate BEFORE TRUNCATE ON public.mimo_analises_credito_eventos
  FOR EACH STATEMENT EXECUTE FUNCTION public.mimo_analises_credito_imutavel();

ALTER TABLE public.mimo_analises_credito ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_analises_credito_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_analises_credito, public.mimo_analises_credito_eventos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_analises_credito, public.mimo_analises_credito_eventos TO authenticated, service_role;

DROP POLICY IF EXISTS mimo_analises_credito_leitura ON public.mimo_analises_credito;
CREATE POLICY mimo_analises_credito_leitura ON public.mimo_analises_credito FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()),
    ARRAY['administrador', 'gestor', 'administrativo', 'vendedor']::public.empresa_papel[]));
DROP POLICY IF EXISTS mimo_analises_credito_eventos_leitura ON public.mimo_analises_credito_eventos;
CREATE POLICY mimo_analises_credito_eventos_leitura ON public.mimo_analises_credito_eventos FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()),
    ARRAY['administrador', 'gestor', 'administrativo', 'vendedor']::public.empresa_papel[]));

-- Situação atual de cada análise: última decisão (registro/decisão) e a anulação, se houver.
-- security_invoker: a view respeita a RLS de quem consulta.
CREATE OR REPLACE VIEW public.mimo_analises_credito_situacao WITH (security_invoker = true) AS
SELECT a.id, a.empresa_id, a.documento, a.cliente_nome, a.arquivo_nome, a.arquivo_mime, a.arquivo_tamanho,
  a.observacao, a.registrado_por, a.registrado_por_nome, a.registrado_em, a.versao,
  d.decisao, d.limite_centavos, d.condicao,
  CASE WHEN d.decisao <> 'aguardando_decisao' THEN d.ator_id END AS decidido_por,
  CASE WHEN d.decisao <> 'aguardando_decisao' THEN d.ator_nome END AS decidido_por_nome,
  CASE WHEN d.decisao <> 'aguardando_decisao' THEN d.criado_em END AS decidido_em,
  n.motivo AS anulada_motivo, n.ator_nome AS anulada_por_nome, n.criado_em AS anulada_em
FROM public.mimo_analises_credito a
JOIN LATERAL (
  SELECT e.decisao, e.limite_centavos, e.condicao, e.ator_id, e.ator_nome, e.criado_em
  FROM public.mimo_analises_credito_eventos e
  WHERE e.analise_id = a.id AND e.tipo IN ('registro', 'decisao')
  ORDER BY e.versao DESC LIMIT 1
) d ON true
LEFT JOIN LATERAL (
  SELECT e.motivo, e.ator_nome, e.criado_em
  FROM public.mimo_analises_credito_eventos e
  WHERE e.analise_id = a.id AND e.tipo = 'anulacao'
  ORDER BY e.versao DESC LIMIT 1
) n ON true;
REVOKE ALL ON public.mimo_analises_credito_situacao FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_analises_credito_situacao TO authenticated, service_role;

-- Papel do ator na MiMo ativa (vínculo ativo, travado durante a escrita) ou erro.
CREATE OR REPLACE FUNCTION public.mimo_credito_papel_ator(_empresa uuid, _ator uuid, _papeis public.empresa_papel[])
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  papel_ator text;
BEGIN
  SELECT m.papel::text INTO papel_ator
  FROM public.empresa_membros m
  JOIN public.empresas e ON e.id = m.empresa_id AND e.slug = 'mimo' AND e.ativa
  WHERE m.empresa_id = _empresa AND m.user_id = _ator AND m.ativo
  FOR SHARE OF m;
  IF papel_ator IS NULL OR NOT public.tem_papel_empresa(_empresa, _ator, _papeis) THEN
    RAISE EXCEPTION 'ACESSO_NEGADO' USING ERRCODE = '42501';
  END IF;
  RETURN papel_ator;
END $$;
REVOKE ALL ON FUNCTION public.mimo_credito_papel_ator(uuid, uuid, public.empresa_papel[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_credito_papel_ator(uuid, uuid, public.empresa_papel[]) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_credito_nome_ator(_ator uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT nullif(btrim(p.nome), '') FROM public.profiles p WHERE p.id = _ator), 'Membro MiMo')
$$;
REVOKE ALL ON FUNCTION public.mimo_credito_nome_ator(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_credito_nome_ator(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_credito_registrar(
  _empresa uuid, _ator uuid, _id uuid, _documento text, _cliente_nome text, _arquivo_nome text,
  _mime text, _tamanho integer, _observacao text, _decisao text, _limite bigint, _condicao text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  papel_ator text;
  caminho text;
  tamanho_real bigint;
  nome_ator text;
  decisao_final text := COALESCE(_decisao, 'aguardando_decisao');
BEGIN
  papel_ator := public.mimo_credito_papel_ator(_empresa, _ator,
    ARRAY['administrador', 'gestor', 'administrativo', 'vendedor']::public.empresa_papel[]);
  IF papel_ator = 'vendedor' AND (decisao_final <> 'aguardando_decisao' OR _limite IS NOT NULL OR _condicao IS NOT NULL) THEN
    RAISE EXCEPTION 'DECISAO_NAO_PERMITIDA' USING ERRCODE = '42501';
  END IF;
  IF NOT public.mimo_documento_valido(_documento) THEN RAISE EXCEPTION 'DOCUMENTO_INVALIDO'; END IF;
  IF _mime NOT IN ('application/pdf', 'image/jpeg', 'image/png') THEN RAISE EXCEPTION 'ARQUIVO_INVALIDO'; END IF;
  caminho := _empresa::text || '/' || _documento || '/' || _id::text
    || CASE _mime WHEN 'application/pdf' THEN '.pdf' WHEN 'image/png' THEN '.png' ELSE '.jpg' END;
  SELECT (o.metadata ->> 'size')::bigint INTO tamanho_real
  FROM storage.objects o WHERE o.bucket_id = 'mimo-analise-credito' AND o.name = caminho;
  IF NOT FOUND OR (tamanho_real IS NOT NULL AND tamanho_real <> _tamanho) THEN
    RAISE EXCEPTION 'ARQUIVO_INVALIDO';
  END IF;
  nome_ator := public.mimo_credito_nome_ator(_ator);
  INSERT INTO public.mimo_analises_credito (id, empresa_id, documento, cliente_nome, arquivo_path, arquivo_nome,
    arquivo_mime, arquivo_tamanho, observacao, registrado_por, registrado_por_nome)
  VALUES (_id, _empresa, _documento, btrim(_cliente_nome), caminho, btrim(_arquivo_nome), _mime, _tamanho,
    nullif(btrim(_observacao), ''), _ator, nome_ator);
  INSERT INTO public.mimo_analises_credito_eventos (empresa_id, analise_id, versao, tipo, decisao, limite_centavos,
    condicao, ator_id, ator_nome, ator_papel)
  VALUES (_empresa, _id, 1, 'registro', decisao_final, _limite, nullif(btrim(_condicao), ''), _ator, nome_ator, papel_ator);
  RETURN jsonb_build_object('id', _id, 'versao', 1);
END $$;
REVOKE ALL ON FUNCTION public.mimo_credito_registrar(uuid, uuid, uuid, text, text, text, text, integer, text, text, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_credito_registrar(uuid, uuid, uuid, text, text, text, text, integer, text, text, bigint, text)
  TO service_role;

-- Nova decisão (ou revisão) de uma análise: nova linha na linha do tempo, nunca edição.
CREATE OR REPLACE FUNCTION public.mimo_credito_decidir(
  _empresa uuid, _ator uuid, _id uuid, _versao integer, _decisao text, _limite bigint, _condicao text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  papel_ator text;
  analise public.mimo_analises_credito%ROWTYPE;
BEGIN
  papel_ator := public.mimo_credito_papel_ator(_empresa, _ator,
    ARRAY['administrador', 'gestor', 'administrativo']::public.empresa_papel[]);
  SELECT * INTO analise FROM public.mimo_analises_credito WHERE id = _id AND empresa_id = _empresa FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ANALISE_INEXISTENTE'; END IF;
  IF analise.versao <> _versao THEN RAISE EXCEPTION 'CONFLITO_VERSAO' USING ERRCODE = '40001'; END IF;
  IF EXISTS (SELECT 1 FROM public.mimo_analises_credito_eventos WHERE analise_id = _id AND tipo = 'anulacao') THEN
    RAISE EXCEPTION 'ANALISE_ANULADA';
  END IF;
  UPDATE public.mimo_analises_credito SET versao = versao + 1 WHERE id = _id;
  INSERT INTO public.mimo_analises_credito_eventos (empresa_id, analise_id, versao, tipo, decisao, limite_centavos,
    condicao, ator_id, ator_nome, ator_papel)
  VALUES (_empresa, _id, _versao + 1, 'decisao', _decisao, _limite, nullif(btrim(_condicao), ''), _ator,
    public.mimo_credito_nome_ator(_ator), papel_ator);
  RETURN jsonb_build_object('id', _id, 'versao', _versao + 1);
END $$;
REVOKE ALL ON FUNCTION public.mimo_credito_decidir(uuid, uuid, uuid, integer, text, bigint, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_credito_decidir(uuid, uuid, uuid, integer, text, bigint, text) TO service_role;

-- Anular (análise anexada por engano, arquivo errado...): evento final com motivo; nada é apagado.
CREATE OR REPLACE FUNCTION public.mimo_credito_anular(
  _empresa uuid, _ator uuid, _id uuid, _versao integer, _motivo text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  papel_ator text;
  analise public.mimo_analises_credito%ROWTYPE;
BEGIN
  papel_ator := public.mimo_credito_papel_ator(_empresa, _ator,
    ARRAY['administrador', 'gestor', 'administrativo']::public.empresa_papel[]);
  SELECT * INTO analise FROM public.mimo_analises_credito WHERE id = _id AND empresa_id = _empresa FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ANALISE_INEXISTENTE'; END IF;
  IF analise.versao <> _versao THEN RAISE EXCEPTION 'CONFLITO_VERSAO' USING ERRCODE = '40001'; END IF;
  IF EXISTS (SELECT 1 FROM public.mimo_analises_credito_eventos WHERE analise_id = _id AND tipo = 'anulacao') THEN
    RAISE EXCEPTION 'ANALISE_ANULADA';
  END IF;
  UPDATE public.mimo_analises_credito SET versao = versao + 1 WHERE id = _id;
  INSERT INTO public.mimo_analises_credito_eventos (empresa_id, analise_id, versao, tipo, motivo, ator_id, ator_nome, ator_papel)
  VALUES (_empresa, _id, _versao + 1, 'anulacao', btrim(_motivo), _ator, public.mimo_credito_nome_ator(_ator), papel_ator);
  RETURN jsonb_build_object('id', _id, 'versao', _versao + 1);
END $$;
REVOKE ALL ON FUNCTION public.mimo_credito_anular(uuid, uuid, uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_credito_anular(uuid, uuid, uuid, integer, text) TO service_role;

NOTIFY pgrst, 'reload schema';
