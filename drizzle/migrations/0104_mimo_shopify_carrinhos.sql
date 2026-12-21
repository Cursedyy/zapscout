-- Recuperação de carrinho pela Shopify (feedback de 21/12/2026). Aplicar só com backup novo.
-- A Shopify passa a gravar nas mesmas tabelas da Nuvemshop, com o id numérico da loja Shopify;
-- a loja Nuvemshop fica como histórico. A loja ativa vem dos segredos do servidor.

-- 1) Mais de uma loja por empresa (antes a chave era só empresa_id).
ALTER TABLE public.mimo_nuvem_lojas DROP CONSTRAINT mimo_nuvem_lojas_pkey;
ALTER TABLE public.mimo_nuvem_lojas ADD PRIMARY KEY (empresa_id, loja_id);

-- 2) Sincronização aceita a loja nova (sem a trava "Vínculo da loja não pode mudar").
CREATE OR REPLACE FUNCTION public.mimo_nuvem_sincronizar(_empresa uuid,_loja text,_ator uuid,_carrinhos jsonb,_pedidos jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE e jsonb;
BEGIN
 -- Only a trusted server calls this with the middleware-verified actor and configured binding.
 PERFORM 1 FROM public.empresas WHERE id=_empresa AND slug='mimo' AND ativa FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Acesso negado'; END IF;
 PERFORM 1 FROM public.empresa_membros WHERE empresa_id=_empresa AND user_id=_ator
   AND ativo AND papel IN ('administrador','gestor') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Acesso negado'; END IF;
 IF _loja IS NULL OR _loja !~ '^[1-9][0-9]{0,18}$' THEN RAISE EXCEPTION 'Loja inválida'; END IF;
 IF jsonb_typeof(_carrinhos) IS DISTINCT FROM 'array' OR jsonb_typeof(_pedidos) IS DISTINCT FROM 'array'
   OR jsonb_array_length(_carrinhos)>10000 OR jsonb_array_length(_pedidos)>10000 THEN RAISE EXCEPTION 'Lote inválido'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_empresa::text,0));
 INSERT INTO public.mimo_nuvem_lojas(empresa_id,loja_id,sincronizado_por) VALUES(_empresa,_loja,_ator)
 ON CONFLICT(empresa_id,loja_id) DO UPDATE SET sincronizado_em=clock_timestamp(),sincronizado_por=_ator;
 FOR e IN SELECT value FROM jsonb_array_elements(_carrinhos) LOOP
   IF EXISTS(SELECT 1 FROM public.mimo_nuvem_carrinhos WHERE empresa_id=_empresa AND loja_id=_loja
     AND checkout_id=e->>'checkout_id' AND token_hash<>e->>'token_hash') THEN RAISE EXCEPTION 'Identidade divergente'; END IF;
   INSERT INTO public.mimo_nuvem_carrinhos AS c(empresa_id,loja_id,checkout_id,token_hash,nome,email,telefone,total,moeda,url,itens,origem_created_at,origem_updated_at)
   VALUES(_empresa,_loja,e->>'checkout_id',e->>'token_hash',e->>'nome',e->>'email',e->>'telefone',(e->>'total')::bigint,e->>'moeda',e->>'url',e->'itens',(e->>'origem_created_at')::timestamptz,(e->>'origem_updated_at')::timestamptz)
   ON CONFLICT(empresa_id,loja_id,checkout_id) DO UPDATE SET nome=EXCLUDED.nome,email=EXCLUDED.email,
     telefone=EXCLUDED.telefone,total=EXCLUDED.total,moeda=EXCLUDED.moeda,url=EXCLUDED.url,itens=EXCLUDED.itens,
     origem_updated_at=EXCLUDED.origem_updated_at WHERE EXCLUDED.origem_updated_at>c.origem_updated_at;
 END LOOP;
 FOR e IN SELECT value FROM jsonb_array_elements(_pedidos) LOOP
   IF EXISTS(SELECT 1 FROM public.mimo_nuvem_pedidos WHERE empresa_id=_empresa AND loja_id=_loja
     AND pedido_id=e->>'pedido_id' AND token_hash<>e->>'token_hash') THEN RAISE EXCEPTION 'Identidade divergente'; END IF;
   INSERT INTO public.mimo_nuvem_pedidos AS p(empresa_id,loja_id,pedido_id,token_hash,numero,status,pagamento,total,moeda,origem_updated_at)
   VALUES(_empresa,_loja,e->>'pedido_id',e->>'token_hash',e->>'numero',e->>'status',e->>'pagamento',(e->>'total')::bigint,e->>'moeda',(e->>'origem_updated_at')::timestamptz)
   ON CONFLICT(empresa_id,loja_id,pedido_id) DO UPDATE SET status=EXCLUDED.status,pagamento=EXCLUDED.pagamento,
     total=EXCLUDED.total,moeda=EXCLUDED.moeda,origem_updated_at=EXCLUDED.origem_updated_at WHERE EXCLUDED.origem_updated_at>p.origem_updated_at;
 END LOOP;
 FOR e IN SELECT value FROM jsonb_array_elements(_pedidos) LOOP
 IF e->>'origem_created_at' IS NOT NULL THEN
 IF EXISTS(SELECT 1 FROM public.mimo_nuvem_pedidos WHERE empresa_id=_empresa AND loja_id=_loja AND pedido_id=e->>'pedido_id' AND origem_created_at IS NOT NULL AND origem_created_at<>(e->>'origem_created_at')::timestamptz) THEN RAISE EXCEPTION 'Data de origem divergente'; END IF;
 UPDATE public.mimo_nuvem_pedidos SET origem_created_at=(e->>'origem_created_at')::timestamptz WHERE empresa_id=_empresa AND loja_id=_loja AND pedido_id=e->>'pedido_id' AND token_hash=e->>'token_hash' AND origem_created_at IS NULL;
 END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.mimo_nuvem_sincronizar(uuid,text,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_nuvem_sincronizar(uuid,text,uuid,jsonb,jsonb) TO service_role;

-- 3) Trocar de loja reinicia o corte do automático: carrinhos acumulados só saem pelo envio manual.
CREATE OR REPLACE FUNCTION public.mimo_recuperacao_configurar(_empresa uuid,_loja text,_vinculo uuid,_ator uuid,_ativo boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.mimo_nuvem_oauth_acesso(_empresa,_ator);
 PERFORM pg_advisory_xact_lock(hashtextextended('mimo-recuperacao:'||_empresa::text,0));
 IF NOT EXISTS(SELECT 1 FROM public.mimo_nuvem_lojas WHERE empresa_id=_empresa AND loja_id=_loja)
 OR NOT EXISTS(SELECT 1 FROM public.mimo_whatsapp_vinculos WHERE id=_vinculo AND empresa_id=_empresa AND ativo AND public.tem_papel_empresa(empresa_id,confirmado_por,ARRAY['administrador']::public.empresa_papel[])) THEN RAISE EXCEPTION 'Conexões não confirmadas'; END IF;
 INSERT INTO public.mimo_recuperacao_config(empresa_id,loja_id,vinculo_id,ator_id,ativo,inicio_em)
 VALUES(_empresa,_loja,_vinculo,_ator,_ativo,clock_timestamp())
 ON CONFLICT(empresa_id) DO UPDATE SET loja_id=_loja,vinculo_id=_vinculo,ator_id=_ator,ativo=_ativo,
 inicio_em=CASE WHEN (NOT mimo_recuperacao_config.ativo AND _ativo) OR mimo_recuperacao_config.loja_id<>_loja THEN clock_timestamp() ELSE mimo_recuperacao_config.inicio_em END,atualizado_em=clock_timestamp();
END $$;
REVOKE ALL ON FUNCTION public.mimo_recuperacao_configurar(uuid,text,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_recuperacao_configurar(uuid,text,uuid,uuid,boolean) TO service_role;
