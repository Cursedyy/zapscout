-- Preparada para aplicação após backup verificado. Aplicar ANTES de publicar o código que pede os dados no link.
-- Exige mimo-link-publico-pedido.sql. Não altera a função em uso: cria outra, que envia o pedido e grava os dados
-- do cliente na mesma transação (se algo falhar, o link continua valendo). O total não muda.
CREATE OR REPLACE FUNCTION public.mimo_tira_link_enviar_dados(_token_hash text,_quantidades jsonb,_minimo integer,_dados jsonb)
RETURNS public.mimo_tira_pedidos LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE pedido public.mimo_tira_pedidos; campo text;
BEGIN
 FOREACH campo IN ARRAY ARRAY['razaoSocial','cnpj','inscricaoEstadual','email','telefone','cep','endereco','formaPagamento'] LOOP
  IF coalesce(btrim(_dados->>campo),'')='' THEN RAISE EXCEPTION 'dados incompletos: %',campo; END IF;
 END LOOP;
 IF _dados->>'cep' !~ '^\d{8}$' OR _dados->>'formaPagamento' NOT IN ('pix','cartao','boleto') THEN RAISE EXCEPTION 'dados inválidos'; END IF;
 pedido:=public.mimo_tira_link_enviar(_token_hash,_quantidades,_minimo);
 UPDATE public.mimo_tira_pedidos SET documento=documento||jsonb_build_object(
  'faturamento',jsonb_build_object('razaoSocial',_dados->>'razaoSocial','cnpj',_dados->>'cnpj','inscricaoEstadual',_dados->>'inscricaoEstadual','email',_dados->>'email','telefone',_dados->>'telefone'),
  'destinoCep',_dados->>'cep','endereco',_dados->>'endereco',
  'pagamento',(documento->'pagamento')||jsonb_build_object('forma',_dados->>'formaPagamento','semJurosAte',3),
  'observacoes',(documento->>'observacoes')||CASE WHEN coalesce(_dados->>'suframa','')<>'' THEN ' SUFRAMA informada pelo cliente: '||(_dados->>'suframa')||'.' ELSE '' END)
 WHERE id=pedido.id RETURNING * INTO pedido;
 RETURN pedido;
END $$;
REVOKE ALL ON FUNCTION public.mimo_tira_link_enviar_dados(text,jsonb,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_tira_link_enviar_dados(text,jsonb,integer,jsonb) TO service_role;
