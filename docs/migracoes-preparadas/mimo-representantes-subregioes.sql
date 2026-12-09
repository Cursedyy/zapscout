-- PREPARADO, NAO APLICADO. Aplicar somente apos backup confirmado.
-- Sub-regioes dentro da UF para os representantes comerciais (ex.: SP por DDD no interior e por zona na capital).
-- Uma sub-regiao tem nome, lista de cidades e, opcionalmente, um representante responsavel.
-- A unidade da carteira cai na sub-regiao escolhida a mao (zona) ou na sub-regiao da sua cidade.
-- Regra de atribuicao (aplicacao): manual do cliente > representante ativo da sub-regiao > principal da UF.
-- Leitura: administrador/gestor (RLS). Escrita: somente pelos RPCs abaixo, que conferem o papel.
-- Depende de mimo-representantes-comerciais.sql e mimo-representantes-comissoes-nf.sql (ja aplicados).
-- Nao altera pedidos, leads nem a carteira.
BEGIN;

-- Mesma chave de cidade da aplicacao (chaveCidade): sem acento, minusculas, sem " (UF)" do Omie e sem pontuacao.
CREATE FUNCTION public.mimo_rep_chave_cidade(_cidade text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT btrim(regexp_replace(regexp_replace(public.mimo_rep_chave(_cidade),'\s*\([a-z]{2}\)\s*$',''),'[^a-z0-9]+',' ','g'))
$$;

CREATE TABLE public.mimo_rep_comerciais_subregioes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 empresa_id uuid NOT NULL REFERENCES public.empresas(id),
 uf text NOT NULL CHECK(public.mimo_rep_uf_valida(uf)),
 nome text NOT NULL CHECK(length(btrim(nome)) BETWEEN 2 AND 100),
 chave text NOT NULL,
 cidades text[] NOT NULL DEFAULT '{}' CHECK(cardinality(cidades)<=1000),
 representante_id uuid,
 versao integer NOT NULL DEFAULT 1 CHECK(versao>0),
 atualizado_por uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(empresa_id,id), UNIQUE(empresa_id,uf,chave),
 CHECK(chave=public.mimo_rep_chave(nome)),
 FOREIGN KEY(empresa_id,representante_id) REFERENCES public.mimo_rep_comerciais(empresa_id,id)
);
CREATE INDEX ON public.mimo_rep_comerciais_subregioes(empresa_id,representante_id);

-- Sub-regiao escolhida a mao para uma unidade (zona da capital). Some junto com a sub-regiao.
CREATE TABLE public.mimo_rep_comerciais_unidades_subregiao (
 empresa_id uuid NOT NULL,
 unidade_id uuid NOT NULL,
 subregiao_id uuid NOT NULL,
 atualizado_por uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(empresa_id,unidade_id),
 FOREIGN KEY(empresa_id,unidade_id) REFERENCES public.mimo_carteira_unidades(empresa_id,id),
 FOREIGN KEY(empresa_id,subregiao_id) REFERENCES public.mimo_rep_comerciais_subregioes(empresa_id,id) ON DELETE CASCADE
);
CREATE INDEX ON public.mimo_rep_comerciais_unidades_subregiao(empresa_id,subregiao_id);

ALTER TABLE public.mimo_rep_comerciais_historico DROP CONSTRAINT mimo_rep_comerciais_historico_entidade_check;
ALTER TABLE public.mimo_rep_comerciais_historico ADD CONSTRAINT mimo_rep_comerciais_historico_entidade_check
 CHECK(entidade IN ('representante','territorio','cliente','importacao','vendedor_omie','comissao_nf','subregiao'));

ALTER TABLE public.mimo_rep_comerciais_subregioes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mimo_rep_comerciais_unidades_subregiao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_rep_comerciais_subregioes,public.mimo_rep_comerciais_unidades_subregiao FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.mimo_rep_comerciais_subregioes,public.mimo_rep_comerciais_unidades_subregiao TO authenticated;
CREATE POLICY rep_subregioes_read ON public.mimo_rep_comerciais_subregioes FOR SELECT TO authenticated
 USING(public.tem_papel_empresa(empresa_id,auth.uid(),ARRAY['administrador','gestor']::public.empresa_papel[]));
CREATE POLICY rep_unidades_subregiao_read ON public.mimo_rep_comerciais_unidades_subregiao FOR SELECT TO authenticated
 USING(public.tem_papel_empresa(empresa_id,auth.uid(),ARRAY['administrador','gestor']::public.empresa_papel[]));

-- Cria ou edita uma sub-regiao (versao otimista). Uma cidade so pode estar em uma sub-regiao da mesma UF.
CREATE FUNCTION public.mimo_rep_subregiao_salvar(_empresa uuid,_dados jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE ator uuid; s public.mimo_rep_comerciais_subregioes; antes jsonb; conflito text;
 v_id uuid := nullif(_dados->>'id','')::uuid;
 v_uf text := _dados->>'uf';
 v_nome text := btrim(regexp_replace(coalesce(_dados->>'nome',''),'\s+',' ','g'));
 v_rep uuid := nullif(_dados->>'representante_id','')::uuid;
 v_cidades text[];
BEGIN
 ator := public.mimo_rep_exigir_gestao(_empresa);
 IF jsonb_typeof(_dados->'cidades') IS DISTINCT FROM 'array' OR jsonb_array_length(_dados->'cidades')>1000 THEN RAISE EXCEPTION 'Dados invalidos'; END IF;
 SELECT coalesce(array_agg(c ORDER BY o),'{}') INTO v_cidades
  FROM (SELECT btrim(regexp_replace(x,'\s+',' ','g')) c, o FROM jsonb_array_elements_text(_dados->'cidades') WITH ORDINALITY t(x,o)) z WHERE c<>'';
 IF NOT coalesce(public.mimo_rep_uf_valida(v_uf),false) OR length(v_nome) NOT BETWEEN 2 AND 100
  OR EXISTS(SELECT 1 FROM unnest(v_cidades) c WHERE length(c) NOT BETWEEN 2 AND 150) THEN RAISE EXCEPTION 'Dados invalidos'; END IF;
 IF (SELECT count(*) FROM unnest(v_cidades))<>(SELECT count(DISTINCT public.mimo_rep_chave_cidade(c)) FROM unnest(v_cidades) c) THEN
  RAISE EXCEPTION 'Cidade repetida na sub-regiao'; END IF;
 IF v_rep IS NOT NULL THEN
  PERFORM 1 FROM public.mimo_rep_comerciais WHERE empresa_id=_empresa AND id=v_rep AND ativo FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Representante indisponivel ou inativo'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.mimo_rep_comerciais_subregioes WHERE empresa_id=_empresa AND uf=v_uf AND chave=public.mimo_rep_chave(v_nome) AND id IS DISTINCT FROM v_id) THEN
  RAISE EXCEPTION 'Ja existe sub-regiao com este nome na UF'; END IF;
 SELECT x.nome||': '||c INTO conflito FROM public.mimo_rep_comerciais_subregioes x, unnest(x.cidades) c
  WHERE x.empresa_id=_empresa AND x.uf=v_uf AND x.id IS DISTINCT FROM v_id
   AND public.mimo_rep_chave_cidade(c) IN (SELECT public.mimo_rep_chave_cidade(y) FROM unnest(v_cidades) y) LIMIT 1;
 IF conflito IS NOT NULL THEN RAISE EXCEPTION 'Cidade ja esta em outra sub-regiao (%)',conflito; END IF;
 IF v_id IS NULL THEN
  INSERT INTO public.mimo_rep_comerciais_subregioes(empresa_id,uf,nome,chave,cidades,representante_id,atualizado_por)
   VALUES(_empresa,v_uf,v_nome,public.mimo_rep_chave(v_nome),v_cidades,v_rep,ator) RETURNING * INTO s;
  INSERT INTO public.mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,antes,depois,ator_id) VALUES(_empresa,'subregiao',s.id::text,'criar',NULL,to_jsonb(s),ator);
 ELSE
  SELECT * INTO s FROM public.mimo_rep_comerciais_subregioes WHERE empresa_id=_empresa AND id=v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sub-regiao indisponivel'; END IF;
  IF s.versao IS DISTINCT FROM (_dados->>'versao')::integer THEN RAISE EXCEPTION 'Sub-regiao alterada por outra pessoa; reabra antes de salvar'; END IF;
  IF s.uf<>v_uf THEN RAISE EXCEPTION 'Dados invalidos'; END IF;
  antes := to_jsonb(s);
  UPDATE public.mimo_rep_comerciais_subregioes SET nome=v_nome,chave=public.mimo_rep_chave(v_nome),cidades=v_cidades,representante_id=v_rep,
   versao=versao+1,atualizado_por=ator,updated_at=clock_timestamp() WHERE empresa_id=_empresa AND id=s.id RETURNING * INTO s;
  INSERT INTO public.mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,antes,depois,ator_id) VALUES(_empresa,'subregiao',s.id::text,'editar',antes,to_jsonb(s),ator);
 END IF;
 RETURN to_jsonb(s);
END $$;

-- Remove uma sub-regiao (versao otimista); as zonas escolhidas para ela somem junto (clientes voltam a cidade/UF).
CREATE FUNCTION public.mimo_rep_subregiao_excluir(_empresa uuid,_dados jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE ator uuid; s public.mimo_rep_comerciais_subregioes; zonas integer;
BEGIN
 ator := public.mimo_rep_exigir_gestao(_empresa);
 SELECT * INTO s FROM public.mimo_rep_comerciais_subregioes WHERE empresa_id=_empresa AND id=(_dados->>'id')::uuid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Sub-regiao indisponivel'; END IF;
 IF s.versao IS DISTINCT FROM (_dados->>'versao')::integer THEN RAISE EXCEPTION 'Sub-regiao alterada por outra pessoa; reabra antes de salvar'; END IF;
 SELECT count(*) INTO zonas FROM public.mimo_rep_comerciais_unidades_subregiao WHERE empresa_id=_empresa AND subregiao_id=s.id;
 DELETE FROM public.mimo_rep_comerciais_subregioes WHERE empresa_id=_empresa AND id=s.id;
 INSERT INTO public.mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,antes,depois,ator_id)
  VALUES(_empresa,'subregiao',s.id::text,'excluir',to_jsonb(s),jsonb_build_object('zonas_removidas',zonas),ator);
 RETURN jsonb_build_object('zonas_removidas',zonas);
END $$;

-- Escolhe (ou limpa, com subregiao_id nulo) a sub-regiao de uma unidade. A sub-regiao precisa ser da UF da unidade.
CREATE FUNCTION public.mimo_rep_unidade_subregiao(_empresa uuid,_dados jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE ator uuid; antes jsonb; z public.mimo_rep_comerciais_unidades_subregiao; v_uf text; s_uf text;
 v_unidade uuid := (_dados->>'unidade_id')::uuid;
 v_sub uuid := nullif(_dados->>'subregiao_id','')::uuid;
BEGIN
 ator := public.mimo_rep_exigir_gestao(_empresa);
 SELECT upper(btrim(uf)) INTO v_uf FROM public.mimo_carteira_unidades WHERE empresa_id=_empresa AND id=v_unidade FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unidade indisponivel'; END IF;
 IF v_sub IS NOT NULL THEN
  SELECT uf INTO s_uf FROM public.mimo_rep_comerciais_subregioes WHERE empresa_id=_empresa AND id=v_sub FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sub-regiao indisponivel'; END IF;
  IF s_uf IS DISTINCT FROM v_uf THEN RAISE EXCEPTION 'Sub-regiao de outra UF'; END IF;
 END IF;
 SELECT to_jsonb(x) INTO antes FROM public.mimo_rep_comerciais_unidades_subregiao x WHERE empresa_id=_empresa AND unidade_id=v_unidade FOR UPDATE;
 IF v_sub IS NULL THEN
  DELETE FROM public.mimo_rep_comerciais_unidades_subregiao WHERE empresa_id=_empresa AND unidade_id=v_unidade;
 ELSE
  INSERT INTO public.mimo_rep_comerciais_unidades_subregiao(empresa_id,unidade_id,subregiao_id,atualizado_por) VALUES(_empresa,v_unidade,v_sub,ator)
   ON CONFLICT(empresa_id,unidade_id) DO UPDATE SET subregiao_id=excluded.subregiao_id,atualizado_por=excluded.atualizado_por,updated_at=clock_timestamp()
   RETURNING * INTO z;
 END IF;
 IF antes IS DISTINCT FROM NULL OR v_sub IS NOT NULL THEN
  INSERT INTO public.mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,antes,depois,ator_id)
   VALUES(_empresa,'cliente',v_unidade::text,CASE WHEN v_sub IS NULL THEN 'subregiao_automatica' ELSE 'subregiao' END,antes,CASE WHEN v_sub IS NULL THEN NULL ELSE to_jsonb(z) END,ator);
 END IF;
 RETURN jsonb_build_object('unidade_id',v_unidade,'subregiao_id',v_sub);
END $$;

REVOKE ALL ON FUNCTION public.mimo_rep_subregiao_salvar(uuid,jsonb),public.mimo_rep_subregiao_excluir(uuid,jsonb),public.mimo_rep_unidade_subregiao(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mimo_rep_subregiao_salvar(uuid,jsonb),public.mimo_rep_subregiao_excluir(uuid,jsonb),public.mimo_rep_unidade_subregiao(uuid,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.mimo_rep_chave_cidade(text) FROM anon;
COMMIT;
