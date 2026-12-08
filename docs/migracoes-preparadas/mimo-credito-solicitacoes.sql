-- Preparada, não aplicada. Aplicar inteira pelo editor SQL do Lovable depois de conferir o backup,
-- ANTES de publicar. Exige a 0077. Idempotente: pode rodar de novo sem efeito colateral.
--
-- Pedido de análise de crédito (08/12/2026): o vendedor informa só nome, contato e valor do pedido;
-- consulta, validação dos dados e decisão são do financeiro (administrador, gestor, administrativo).
-- O vendedor lê apenas os próprios pedidos e deixa de ler o histórico de análises.

CREATE TABLE IF NOT EXISTS public.mimo_credito_solicitacoes (
  id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  cliente_nome text NOT NULL CHECK (length(cliente_nome) BETWEEN 1 AND 160),
  contato text NOT NULL CHECK (length(contato) BETWEEN 3 AND 160),
  valor_centavos bigint NOT NULL CHECK (valor_centavos BETWEEN 1 AND 100000000),
  solicitado_por uuid NOT NULL,
  solicitado_por_nome text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  analise_id uuid REFERENCES public.mimo_analises_credito(id),
  encerrada_motivo text CHECK (encerrada_motivo IS NULL OR length(encerrada_motivo) BETWEEN 5 AND 500),
  atendido_por uuid,
  atendido_por_nome text,
  atendido_em timestamptz,
  CHECK (analise_id IS NULL OR encerrada_motivo IS NULL)
);
CREATE INDEX IF NOT EXISTS mimo_credito_solicitacoes_recentes_idx
  ON public.mimo_credito_solicitacoes (empresa_id, criado_em DESC);

ALTER TABLE public.mimo_credito_solicitacoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_credito_solicitacoes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mimo_credito_solicitacoes TO authenticated, service_role;
DROP POLICY IF EXISTS mimo_credito_solicitacoes_leitura ON public.mimo_credito_solicitacoes;
CREATE POLICY mimo_credito_solicitacoes_leitura ON public.mimo_credito_solicitacoes FOR SELECT TO authenticated
  USING (
    public.tem_papel_empresa(empresa_id, (SELECT auth.uid()),
      ARRAY['administrador', 'gestor', 'administrativo']::public.empresa_papel[])
    OR (solicitado_por = (SELECT auth.uid()) AND public.tem_papel_empresa(empresa_id, (SELECT auth.uid()),
      ARRAY['vendedor']::public.empresa_papel[])));

-- Histórico de análises: só o financeiro.
DROP POLICY IF EXISTS mimo_analises_credito_leitura ON public.mimo_analises_credito;
CREATE POLICY mimo_analises_credito_leitura ON public.mimo_analises_credito FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()),
    ARRAY['administrador', 'gestor', 'administrativo']::public.empresa_papel[]));
DROP POLICY IF EXISTS mimo_analises_credito_eventos_leitura ON public.mimo_analises_credito_eventos;
CREATE POLICY mimo_analises_credito_eventos_leitura ON public.mimo_analises_credito_eventos FOR SELECT TO authenticated
  USING (public.tem_papel_empresa(empresa_id, (SELECT auth.uid()),
    ARRAY['administrador', 'gestor', 'administrativo']::public.empresa_papel[]));

CREATE OR REPLACE FUNCTION public.mimo_credito_solicitar(
  _empresa uuid, _ator uuid, _id uuid, _cliente_nome text, _contato text, _valor bigint
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.mimo_credito_papel_ator(_empresa, _ator,
    ARRAY['administrador', 'gestor', 'administrativo', 'vendedor']::public.empresa_papel[]);
  INSERT INTO public.mimo_credito_solicitacoes (id, empresa_id, cliente_nome, contato, valor_centavos,
    solicitado_por, solicitado_por_nome)
  VALUES (_id, _empresa, btrim(_cliente_nome), btrim(_contato), _valor, _ator, public.mimo_credito_nome_ator(_ator))
  ON CONFLICT (id) DO NOTHING;
END $$;

-- Atendimento do financeiro: liga a análise registrada OU encerra com motivo. Uma vez só.
CREATE OR REPLACE FUNCTION public.mimo_credito_solicitacao_atender(
  _empresa uuid, _ator uuid, _id uuid, _analise uuid, _motivo text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.mimo_credito_papel_ator(_empresa, _ator,
    ARRAY['administrador', 'gestor', 'administrativo']::public.empresa_papel[]);
  IF (_analise IS NULL) = (nullif(btrim(_motivo), '') IS NULL) THEN RAISE EXCEPTION 'DECISAO_INVALIDA'; END IF;
  IF _analise IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.mimo_analises_credito
      WHERE id = _analise AND empresa_id = _empresa) THEN
    RAISE EXCEPTION 'ANALISE_INEXISTENTE';
  END IF;
  UPDATE public.mimo_credito_solicitacoes SET analise_id = _analise, encerrada_motivo = nullif(btrim(_motivo), ''),
    atendido_por = _ator, atendido_por_nome = public.mimo_credito_nome_ator(_ator), atendido_em = clock_timestamp()
  WHERE id = _id AND empresa_id = _empresa AND analise_id IS NULL AND encerrada_motivo IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'CONFLITO_VERSAO' USING ERRCODE = '40001'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.mimo_credito_solicitar(uuid, uuid, uuid, text, text, bigint),
  public.mimo_credito_solicitacao_atender(uuid, uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_credito_solicitar(uuid, uuid, uuid, text, text, bigint),
  public.mimo_credito_solicitacao_atender(uuid, uuid, uuid, uuid, text) TO service_role;

-- Sino: pedido novo avisa o financeiro. Falha no aviso nunca impede a gravação.
CREATE OR REPLACE FUNCTION public.mimo_credito_solicitacao_notificar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  INSERT INTO public.notificacoes(user_id,tipo,titulo,descricao,link)
  SELECT DISTINCT m.user_id,'credito','Pedido de análise de crédito',
    NEW.cliente_nome || ' · pedido por ' || NEW.solicitado_por_nome, '/mimo/analise-credito'
  FROM public.empresa_membros m
  JOIN auth.users u ON u.id=m.user_id
  WHERE m.empresa_id=NEW.empresa_id AND m.ativo
    AND m.papel IN ('administrador','gestor','administrativo')
    AND m.user_id<>NEW.solicitado_por;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'mimo_credito_solicitacao_notificar: %', SQLERRM;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.mimo_credito_solicitacao_notificar() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS mimo_credito_solicitacao_notificar ON public.mimo_credito_solicitacoes;
CREATE TRIGGER mimo_credito_solicitacao_notificar AFTER INSERT ON public.mimo_credito_solicitacoes
  FOR EACH ROW EXECUTE FUNCTION public.mimo_credito_solicitacao_notificar();

NOTIFY pgrst, 'reload schema';
