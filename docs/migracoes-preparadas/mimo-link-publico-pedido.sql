-- Preparada para aplicação após backup verificado. Não adicionar ao journal sem autorização.
CREATE TABLE IF NOT EXISTS public.mimo_tira_links_pedido (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid NOT NULL REFERENCES public.empresas(id),
  lead_id uuid NOT NULL REFERENCES public.mimo_leads(id),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'), expira_em timestamptz NOT NULL,
  usado_em timestamptz, criado_por uuid NOT NULL, criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mimo_tira_links_validos ON public.mimo_tira_links_pedido(token_hash, expira_em) WHERE usado_em IS NULL;
ALTER TABLE public.mimo_tira_links_pedido ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mimo_tira_links_pedido FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.mimo_tira_link_criar(_empresa uuid,_ator uuid,_lead uuid,_token_hash text,_expira_em timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT public.tem_papel_empresa(_empresa,_ator,ARRAY['administrador','gestor','vendedor']::public.empresa_papel[]) THEN RAISE EXCEPTION 'acesso negado' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS (SELECT 1 FROM mimo_leads WHERE empresa_id=_empresa AND id=_lead) THEN RAISE EXCEPTION 'lead indisponível'; END IF;
 INSERT INTO mimo_tira_links_pedido(empresa_id,lead_id,token_hash,expira_em,criado_por) VALUES(_empresa,_lead,_token_hash,_expira_em,_ator);
 RETURN jsonb_build_object('token_hash',_token_hash,'expira_em',_expira_em);
END $$;
REVOKE ALL ON FUNCTION public.mimo_tira_link_criar(uuid,uuid,uuid,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_tira_link_criar(uuid,uuid,uuid,text,timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_tira_link_consultar(_token_hash text)
RETURNS TABLE(empresa_id uuid,lead_id uuid,lead_nome text,catalogo jsonb,expira_em timestamptz,usado_em timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
 SELECT l.empresa_id,l.lead_id,coalesce(ml.nome_empresa,ml.nome_contato,''),c.catalogo,l.expira_em,l.usado_em
 FROM mimo_tira_links_pedido l JOIN mimo_leads ml ON ml.empresa_id=l.empresa_id AND ml.id=l.lead_id
 JOIN mimo_tira_config c ON c.empresa_id=l.empresa_id WHERE l.token_hash=_token_hash;
$$;
REVOKE ALL ON FUNCTION public.mimo_tira_link_consultar(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_tira_link_consultar(text) TO service_role;

CREATE OR REPLACE FUNCTION public.mimo_tira_link_enviar(_token_hash text,_quantidades jsonb,_minimo integer)
RETURNS mimo_tira_pedidos LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE l record; c jsonb; p jsonb; itens jsonb:='[]'; avisos jsonb:='[]'; total integer:=0; q integer; pedido mimo_tira_pedidos; doc jsonb;
BEGIN
 SELECT * INTO l FROM mimo_tira_links_pedido WHERE token_hash=_token_hash FOR UPDATE;
 IF NOT FOUND OR l.usado_em IS NOT NULL OR l.expira_em<=now() THEN RAISE EXCEPTION 'link indisponível' USING ERRCODE='42501'; END IF;
 SELECT catalogo INTO c FROM mimo_tira_config WHERE empresa_id=l.empresa_id;
 FOR p IN SELECT * FROM jsonb_array_elements(c) LOOP
   q:=greatest(0,least(1000,coalesce((_quantidades->>(p->>'codigo'))::integer,0)));
   IF q>0 AND (p->>'ativo')::boolean AND (p->>'preco') IS NOT NULL THEN
     total:=total+q*(p->>'preco')::integer;
     itens:=itens||jsonb_build_object('id',p->>'codigo','codigo',p->>'codigo','nome',p->>'nome','unidade',p->>'unidade','tipo',p->>'tipo','quantidade',q,'precoOriginal',(p->>'preco')::integer,'precoNegociado',(p->>'preco')::integer,'desconto',jsonb_build_object('modo','percentual','valor',0),'brinde',false,'custoInterno',null,'pesoG',p->'pesoG');
     IF coalesce((p->>'semEstoque')::boolean,false) THEN avisos:=avisos||jsonb_build_array('Item sem estoque: '||(p->>'nome')); END IF;
   END IF;
 END LOOP;
 IF total<_minimo THEN avisos:=avisos||jsonb_build_array('Abaixo do mínimo de R$ '||translate(to_char(_minimo::numeric/100,'FM999,999,990.00'),',.','.,')); END IF;
 doc:=jsonb_build_object('leadId',l.lead_id,'cliente',(SELECT coalesce(nome_empresa,nome_contato,'') FROM mimo_leads WHERE id=l.lead_id),'responsavelId',(SELECT responsavel_id FROM mimo_leads WHERE id=l.lead_id),'itens',itens,'descontoGeral',jsonb_build_object('modo','percentual','valor',0),'volumes','[]'::jsonb,'origemCep','96085440','destinoCep','','endereco','','declarado',total,'declaradoProvisorio',true,'cotacoes','[]'::jsonb,'cotacaoId',null,'fretePagador',null,'pagamento',jsonb_build_object('forma','pix','parcelas',1,'taxaBps',0,'diasBoleto',jsonb_build_array('14'),'faturadoEm',null),'faturamento',jsonb_build_object('razaoSocial','','cnpj','','inscricaoEstadual','','email','','telefone',''),'origem','link_publico','observacoes','Pedido enviado pelo link público. Avisos: '||coalesce((SELECT string_agg(value #>> '{}','; ') FROM jsonb_array_elements(avisos)),'nenhum')||'.','status','rascunho');
 INSERT INTO mimo_tira_pedidos(id,empresa_id,lead_id,documento,total,produtos,frete,status) VALUES(gen_random_uuid(),l.empresa_id,l.lead_id,doc,total,total,0,'rascunho') RETURNING * INTO pedido;
 -- Todo pedido do link entra em aguardando pagamento, completo ou não (decisão do dono, 04/12/2026).
 UPDATE mimo_tira_pedidos SET status='aguardando_pagamento',documento=jsonb_set(documento,'{status}','"aguardando_pagamento"') WHERE id=pedido.id RETURNING * INTO pedido;
 UPDATE mimo_tira_links_pedido SET usado_em=now() WHERE id=l.id;
 RETURN pedido;
END $$;
REVOKE ALL ON FUNCTION public.mimo_tira_link_enviar(text,jsonb,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_tira_link_enviar(text,jsonb,integer) TO service_role;

-- Trava dos pedidos (cópia da 0064) com a exceção do link público em aguardando pagamento.
CREATE OR REPLACE FUNCTION public.mimo_tira_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE l public.mimo_leads; recebido bigint; totais jsonb; d jsonb; link boolean;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'pedidos não podem ser apagados'; END IF;
 d:=NEW.documento;
 -- Pedido do link público aguardando pagamento dispensa frete, endereço e cotação. A marca só é gravada por mimo_tira_link_enviar;
 -- o app descarta a chave ao salvar, então qualquer edição da equipe volta às regras normais.
 link:=NEW.status='aguardando_pagamento' AND coalesce(d->>'origem','')='link_publico';
 totais:=public.mimo_tira_totais(d);
 IF (NEW.total,NEW.produtos,NEW.frete) IS DISTINCT FROM ((totais->>'total')::bigint,(totais->>'produtos')::bigint,(totais->>'frete')::bigint) THEN RAISE EXCEPTION 'totais financeiros inconsistentes'; END IF;
 IF NEW.status NOT IN ('rascunho','cancelado') AND NOT link AND NOT public.mimo_tira_pronto(d) THEN RAISE EXCEPTION 'pedido incompleto ou cotação desatualizada'; END IF;
 SELECT * INTO l FROM public.mimo_leads WHERE id=NEW.lead_id;
 IF l.empresa_id IS DISTINCT FROM NEW.empresa_id THEN RAISE EXCEPTION 'cliente de outra empresa'; END IF;
 IF NEW.documento->>'leadId' IS DISTINCT FROM NEW.lead_id::text OR NEW.documento->>'status' IS DISTINCT FROM NEW.status THEN RAISE EXCEPTION 'documento inconsistente'; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.empresa_id<>OLD.empresa_id OR NEW.lead_id<>OLD.lead_id OR NEW.numero<>OLD.numero OR NEW.created_at<>OLD.created_at THEN RAISE EXCEPTION 'identidade imutável'; END IF;
  IF OLD.status IN ('entregue','cancelado') THEN RAISE EXCEPTION 'pedido encerrado'; END IF;
  IF NEW.status<>OLD.status AND NOT public.mimo_tira_transicao_ok(OLD.status,NEW.status) THEN RAISE EXCEPTION 'transição não permitida'; END IF;
  IF OLD.status NOT IN ('rascunho','aguardando_pagamento','confirmado') AND (NEW.documento - 'status' - 'pagamento')<>(OLD.documento - 'status' - 'pagamento') THEN RAISE EXCEPTION 'valores comerciais bloqueados após faturamento'; END IF;
  IF OLD.status NOT IN ('rascunho','aguardando_pagamento','confirmado') AND (NEW.total,NEW.produtos,NEW.frete)<>(OLD.total,OLD.produtos,OLD.frete) THEN RAISE EXCEPTION 'valores comerciais bloqueados após faturamento'; END IF;
 END IF;
 IF NEW.status IN ('faturado','enviado','entregue') AND NEW.documento->'pagamento'->>'forma'='pix' AND NEW.pix IS NULL THEN RAISE EXCEPTION 'PIX não confirmado'; END IF;
 IF NEW.documento->'pagamento'->>'faturadoEm' IS NOT NULL THEN PERFORM (NEW.documento->'pagamento'->>'faturadoEm')::date; END IF;
 IF NEW.status IN ('faturado','enviado','entregue') AND NEW.documento->'pagamento'->>'faturadoEm' IS NULL THEN RAISE EXCEPTION 'faturamento obrigatório'; END IF;
 IF NEW.status NOT IN ('rascunho','cancelado') AND NOT link AND EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.documento->'itens') x WHERE NOT public.mimo_tira_envio_separado(x)) AND coalesce(NEW.documento->>'fretePagador','') NOT IN ('mimo','cliente') THEN RAISE EXCEPTION 'responsabilidade do frete obrigatória'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.recebimentos) r WHERE coalesce(r->>'valor','') !~ '^\d+$' OR (r->>'valor')::numeric<=0 OR r->>'usuarioId' IS NULL OR r->>'confirmadoEm' IS NULL) THEN RAISE EXCEPTION 'recebimento inválido'; END IF;
 SELECT coalesce(sum((r->>'valor')::bigint),0) INTO recebido FROM jsonb_array_elements(NEW.recebimentos) r;
 IF recebido>NEW.total THEN RAISE EXCEPTION 'total inferior aos recebimentos'; END IF;
 RETURN NEW;
END $$;
