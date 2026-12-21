-- Recuperação por e-mail segue a loja ativa (Shopify desde 12/2026). Aplicar só com backup novo.
-- Chamada pelo servidor depois de cada sincronização: troca a loja do e-mail quando a loja ativa mudou
-- e reinicia o corte do automático, para os carrinhos já acumulados na loja nova saírem só por envio manual.
CREATE FUNCTION public.mimo_email_definir_loja(_empresa uuid,_ator uuid,_loja text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM public.mimo_nuvem_oauth_acesso(_empresa,_ator);
 IF NOT EXISTS(SELECT 1 FROM public.mimo_nuvem_lojas WHERE empresa_id=_empresa AND loja_id=_loja)
   THEN RAISE EXCEPTION 'Loja divergente'; END IF;
 UPDATE public.mimo_email_config SET loja_id=_loja,
   inicio_em=CASE WHEN inicio_em IS NULL THEN NULL ELSE clock_timestamp() END,atualizado_em=clock_timestamp()
 WHERE empresa_id=_empresa AND loja_id<>_loja;
 RETURN '{}'::jsonb;
END $$;
REVOKE ALL ON FUNCTION public.mimo_email_definir_loja(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_email_definir_loja(uuid,uuid,text) TO service_role;
