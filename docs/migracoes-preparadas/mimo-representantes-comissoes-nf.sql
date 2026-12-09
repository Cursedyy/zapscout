-- PREPARADO, NAO APLICADO. Aplicar somente apos backup confirmado, depois de mimo-representantes-comerciais.sql.
-- Aba "Clientes e comissoes" por nota fiscal do Omie:
--  1) mimo_rep_comerciais_vendedores_omie: vinculo do vendedor do pedido no Omie com o representante do painel
--     (o nome no Omie nem sempre e o do representante, por isso o vinculo e explicito).
--  2) mimo_rep_comissoes_nf: o que o Omie nao informa, lancado pela gestao por NF: data de carregamento,
--     data de entrega, valor devolvido, confirmacao de recebimento e data em que a comissao foi paga.
-- Leitura: somente administrador/gestor (RLS). Escrita: somente pelos RPCs abaixo. Historico no append-only existente.
-- Nao altera pedidos, leads, carteira nem nada no Omie.
BEGIN;

ALTER TABLE public.mimo_rep_comerciais_historico DROP CONSTRAINT mimo_rep_comerciais_historico_entidade_check;
ALTER TABLE public.mimo_rep_comerciais_historico ADD CONSTRAINT mimo_rep_comerciais_historico_entidade_check
 CHECK(entidade IN ('representante','territorio','cliente','importacao','vendedor_omie','comissao_nf'));

CREATE TABLE public.mimo_rep_comerciais_vendedores_omie (
 empresa_id uuid NOT NULL,
 omie_vendedor bigint NOT NULL CHECK(omie_vendedor>0),
 representante_id uuid NOT NULL,
 nome_omie text NOT NULL DEFAULT '' CHECK(length(nome_omie)<=200),
 atualizado_por uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(empresa_id,omie_vendedor),
 FOREIGN KEY(empresa_id,representante_id) REFERENCES public.mimo_rep_comerciais(empresa_id,id)
);
CREATE INDEX ON public.mimo_rep_comerciais_vendedores_omie(empresa_id,representante_id);

CREATE TABLE public.mimo_rep_comissoes_nf (
 empresa_id uuid NOT NULL REFERENCES public.empresas(id),
 omie_nf bigint NOT NULL CHECK(omie_nf>0),
 numero_nf text NOT NULL DEFAULT '' CHECK(length(numero_nf)<=20),
 data_carregamento date,
 data_entrega date,
 devolucao_centavos bigint CHECK(devolucao_centavos BETWEEN 0 AND 100000000000),
 recebimento_confirmado boolean NOT NULL DEFAULT false,
 comissao_paga_em date,
 observacao text NOT NULL DEFAULT '' CHECK(length(observacao)<=500),
 versao integer NOT NULL DEFAULT 1 CHECK(versao>0),
 atualizado_por uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(empresa_id,omie_nf),
 CHECK(data_entrega IS NULL OR data_carregamento IS NULL OR data_entrega>=data_carregamento)
);

ALTER TABLE public.mimo_rep_comerciais_vendedores_omie ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_rep_comissoes_nf ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_rep_comerciais_vendedores_omie,public.mimo_rep_comissoes_nf FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.mimo_rep_comerciais_vendedores_omie,public.mimo_rep_comissoes_nf TO authenticated;
CREATE POLICY rep_vendedores_omie_read ON public.mimo_rep_comerciais_vendedores_omie FOR SELECT TO authenticated
 USING(public.tem_papel_empresa(empresa_id,auth.uid(),ARRAY['administrador','gestor']::public.empresa_papel[]));
CREATE POLICY rep_comissoes_nf_read ON public.mimo_rep_comissoes_nf FOR SELECT TO authenticated
 USING(public.tem_papel_empresa(empresa_id,auth.uid(),ARRAY['administrador','gestor']::public.empresa_papel[]));

-- Vincula (ou desvincula, com representante_id nulo) um vendedor do Omie a um representante ativo.
CREATE FUNCTION public.mimo_rep_vendedor_omie(_empresa uuid,_dados jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE ator uuid; v public.mimo_rep_comerciais_vendedores_omie; antes jsonb;
 v_vend bigint := (_dados->>'omie_vendedor')::bigint;
 v_rep uuid := nullif(_dados->>'representante_id','')::uuid;
 v_nome text := left(btrim(coalesce(_dados->>'nome_omie','')),200);
BEGIN
 ator := public.mimo_rep_exigir_gestao(_empresa);
 IF v_vend IS NULL OR v_vend<=0 THEN RAISE EXCEPTION 'Dados invalidos'; END IF;
 SELECT * INTO v FROM public.mimo_rep_comerciais_vendedores_omie WHERE empresa_id=_empresa AND omie_vendedor=v_vend FOR UPDATE;
 antes := CASE WHEN FOUND THEN to_jsonb(v) END;
 IF v_rep IS NULL THEN
  IF antes IS NULL THEN RETURN NULL; END IF;
  DELETE FROM public.mimo_rep_comerciais_vendedores_omie WHERE empresa_id=_empresa AND omie_vendedor=v_vend;
  INSERT INTO public.mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,antes,depois,ator_id) VALUES(_empresa,'vendedor_omie',v_vend::text,'desvincular',antes,NULL,ator);
  RETURN NULL;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.mimo_rep_comerciais WHERE empresa_id=_empresa AND id=v_rep AND ativo) THEN RAISE EXCEPTION 'Representante indisponivel ou inativo'; END IF;
 INSERT INTO public.mimo_rep_comerciais_vendedores_omie(empresa_id,omie_vendedor,representante_id,nome_omie,atualizado_por)
  VALUES(_empresa,v_vend,v_rep,v_nome,ator)
  ON CONFLICT(empresa_id,omie_vendedor) DO UPDATE SET representante_id=excluded.representante_id,nome_omie=excluded.nome_omie,atualizado_por=ator,updated_at=clock_timestamp()
  RETURNING * INTO v;
 INSERT INTO public.mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,antes,depois,ator_id)
  VALUES(_empresa,'vendedor_omie',v_vend::text,CASE WHEN antes IS NULL THEN 'vincular' ELSE 'editar' END,antes,to_jsonb(v),ator);
 RETURN to_jsonb(v);
END $$;

-- Lancamentos da gestao por NF do Omie (versao otimista: 0 = primeiro lancamento).
CREATE FUNCTION public.mimo_rep_comissao_nf_salvar(_empresa uuid,_dados jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE ator uuid; c public.mimo_rep_comissoes_nf; antes jsonb;
 v_nf bigint := (_dados->>'omie_nf')::bigint;
 v_versao integer := coalesce((_dados->>'versao')::integer,0);
 v_numero text := left(btrim(coalesce(_dados->>'numero_nf','')),20);
 v_carreg date := nullif(_dados->>'data_carregamento','')::date;
 v_entrega date := nullif(_dados->>'data_entrega','')::date;
 v_devol bigint := nullif(_dados->>'devolucao_centavos','')::bigint;
 v_receb boolean := coalesce((_dados->>'recebimento_confirmado')::boolean,false);
 v_paga date := nullif(_dados->>'comissao_paga_em','')::date;
 v_obs text := btrim(coalesce(_dados->>'observacao',''));
BEGIN
 ator := public.mimo_rep_exigir_gestao(_empresa);
 IF v_nf IS NULL OR v_nf<=0 OR length(v_obs)>500 OR (v_devol IS NOT NULL AND v_devol NOT BETWEEN 0 AND 100000000000) THEN RAISE EXCEPTION 'Dados invalidos'; END IF;
 IF v_entrega IS NOT NULL AND v_carreg IS NOT NULL AND v_entrega<v_carreg THEN RAISE EXCEPTION 'Entrega antes do carregamento'; END IF;
 SELECT * INTO c FROM public.mimo_rep_comissoes_nf WHERE empresa_id=_empresa AND omie_nf=v_nf FOR UPDATE;
 IF NOT FOUND THEN
  IF v_versao<>0 THEN RAISE EXCEPTION 'Lancamento alterado por outra pessoa; reabra antes de salvar'; END IF;
  INSERT INTO public.mimo_rep_comissoes_nf(empresa_id,omie_nf,numero_nf,data_carregamento,data_entrega,devolucao_centavos,recebimento_confirmado,comissao_paga_em,observacao,atualizado_por)
   VALUES(_empresa,v_nf,v_numero,v_carreg,v_entrega,v_devol,v_receb,v_paga,v_obs,ator) RETURNING * INTO c;
  INSERT INTO public.mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,antes,depois,ator_id) VALUES(_empresa,'comissao_nf',v_nf::text,'criar',NULL,to_jsonb(c),ator);
 ELSE
  IF c.versao<>v_versao THEN RAISE EXCEPTION 'Lancamento alterado por outra pessoa; reabra antes de salvar'; END IF;
  antes := to_jsonb(c);
  UPDATE public.mimo_rep_comissoes_nf SET numero_nf=v_numero,data_carregamento=v_carreg,data_entrega=v_entrega,devolucao_centavos=v_devol,
   recebimento_confirmado=v_receb,comissao_paga_em=v_paga,observacao=v_obs,versao=versao+1,atualizado_por=ator,updated_at=clock_timestamp()
   WHERE empresa_id=_empresa AND omie_nf=v_nf RETURNING * INTO c;
  INSERT INTO public.mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,antes,depois,ator_id) VALUES(_empresa,'comissao_nf',v_nf::text,'editar',antes,to_jsonb(c),ator);
 END IF;
 RETURN to_jsonb(c);
END $$;

REVOKE ALL ON FUNCTION public.mimo_rep_vendedor_omie(uuid,jsonb),public.mimo_rep_comissao_nf_salvar(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mimo_rep_vendedor_omie(uuid,jsonb),public.mimo_rep_comissao_nf_salvar(uuid,jsonb) TO authenticated;

COMMIT;
