-- Preparada para revisão/aplicação; não aplicar diretamente nem adicionar ao journal.
-- O campo é mantido no documento versionado para preservar o histórico do pedido.
-- Pedidos anteriores à migração permanecem sem canal e são exibidos como Sem canal.
CREATE OR REPLACE FUNCTION public.mimo_validar_canal_venda(_documento jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE c text := _documento->>'canalVenda';
BEGIN
  IF c IS NULL OR c = '' THEN RETURN _documento || jsonb_build_object('canalVenda','sem_canal'); END IF;
  IF c NOT IN ('venda_direta','venda_indireta','tele_vendas','ecommerce','mercado_livre','tiktok','amazon','sem_canal') THEN
    RAISE EXCEPTION 'canal de venda inválido';
  END IF;
  RETURN _documento;
END $$;
CREATE OR REPLACE FUNCTION public.mimo_tira_salvar(_empresa uuid,_ator uuid,_id uuid,_versao integer,_documento jsonb,_total bigint,_produtos bigint,_frete bigint,_origem integer DEFAULT NULL)
RETURNS public.mimo_tira_pedidos LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.mimo_tira_pedidos; l public.mimo_leads; novo text:=_documento->>'status'; c public.mimo_tira_config; taxa integer;
BEGIN
  PERFORM public.mimo_tira_ator(_empresa,_ator,(_documento->>'leadId')::uuid,false);
  IF novo NOT IN ('rascunho','aguardando_pagamento','confirmado') THEN RAISE EXCEPTION 'estado exige ação própria' USING ERRCODE='42501'; END IF;
  _documento := public.mimo_validar_canal_venda(_documento);
  SELECT * INTO l FROM public.mimo_leads WHERE id=(_documento->>'leadId')::uuid;
  _documento:=_documento||jsonb_build_object('cliente',l.nome_empresa,'responsavelId',l.responsavel_id);
  SELECT * INTO p FROM public.mimo_tira_pedidos WHERE id=_id FOR UPDATE;
  SELECT * INTO c FROM public.mimo_tira_config WHERE empresa_id=_empresa FOR SHARE;
  IF _documento->'pagamento'->>'forma'='cartao' THEN
    taxa:=CASE WHEN p.id IS NOT NULL AND p.documento->'pagamento'->>'forma'='cartao' AND p.documento->'pagamento'->>'parcelas'=_documento->'pagamento'->>'parcelas' THEN (p.documento->'pagamento'->>'taxaBps')::integer ELSE coalesce((c.taxas->>((_documento->'pagamento'->>'parcelas')::integer-1))::integer,CASE WHEN (_documento->'pagamento'->>'parcelas')::integer=1 THEN 313 WHEN (_documento->'pagamento'->>'parcelas')::integer<=6 THEN 368 ELSE 589 END) END;
    IF taxa IS DISTINCT FROM (_documento->'pagamento'->>'taxaBps')::integer THEN RAISE EXCEPTION 'taxa divergente'; END IF;
  END IF;
  IF p.id IS NULL THEN
    IF _versao<>0 THEN RAISE EXCEPTION 'conflito' USING ERRCODE='40001'; END IF;
    INSERT INTO public.mimo_tira_pedidos(id,empresa_id,lead_id,documento,total,produtos,frete,status) VALUES(_id,_empresa,l.id,_documento,_total,_produtos,_frete,novo) RETURNING * INTO p;
  ELSE
    IF p.empresa_id<>_empresa OR p.lead_id<>l.id THEN RAISE EXCEPTION 'acesso negado' USING ERRCODE='42501'; END IF;
    IF p.versao<>_versao THEN RAISE EXCEPTION 'conflito' USING ERRCODE='40001'; END IF;
    IF p.status NOT IN ('rascunho','aguardando_pagamento','confirmado') THEN RAISE EXCEPTION 'edição bloqueada' USING ERRCODE='42501'; END IF;
    UPDATE public.mimo_tira_pedidos SET documento=_documento,total=_total,produtos=_produtos,frete=_frete,status=novo,pix=CASE WHEN _total<>p.total OR _documento->'pagamento'->>'forma' IS DISTINCT FROM p.documento->'pagamento'->>'forma' THEN NULL ELSE p.pix END,versao=p.versao+1,updated_at=clock_timestamp() WHERE id=p.id RETURNING * INTO p;
  END IF;
  PERFORM public.mimo_tira_versionar(p,_ator,CASE WHEN _origem IS NOT NULL THEN 'restaurar' ELSE 'salvar' END,jsonb_build_object('versaoOrigem',_origem));
  RETURN p;
END $$;
REVOKE ALL ON FUNCTION public.mimo_tira_salvar(uuid,uuid,uuid,integer,jsonb,bigint,bigint,bigint,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_tira_salvar(uuid,uuid,uuid,integer,jsonb,bigint,bigint,bigint,integer) TO service_role;
