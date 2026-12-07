-- Apply after a verified backup. Not applied by publishing. Until it is applied, saving an order with the SUFRAMA
-- discount is refused with a clear message; every other order keeps working unchanged.
-- Run once, as a whole (single transaction). Idempotent.
-- MiMo Tira-pedido: desconto SUFRAMA de 7% (decisão de 07/12/2026). Documentos sem "suframa" somam como antes.
-- Só mimo_tira_totais muda; o resto da função segue igual à 0080.
CREATE OR REPLACE FUNCTION public.mimo_tira_totais(_d jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=public AS $$
DECLARE i jsonb; c jsonb; v jsonb; base numeric:=0; linha numeric; desconto numeric; produtos bigint; frete bigint:=0; total bigint; taxa integer; volumes jsonb; principal boolean; semjuros boolean:=false;
BEGIN
 FOR i IN SELECT * FROM jsonb_array_elements(_d->'itens') LOOP
  IF (i->>'quantidade')::integer<1 OR (i->>'precoNegociado')::bigint<0 THEN RAISE EXCEPTION 'item inválido'; END IF;
  IF (i->>'brinde')::boolean THEN CONTINUE; END IF;
  linha:=(i->>'precoNegociado')::numeric*(i->>'quantidade')::numeric;
  desconto:=CASE WHEN i->'desconto'->>'modo'='fixo' THEN (i->'desconto'->>'valor')::numeric ELSE round(linha*(i->'desconto'->>'valor')::numeric/10000) END;
  IF desconto<0 OR desconto>linha THEN RAISE EXCEPTION 'desconto inválido'; END IF;
  base:=base+linha-desconto;
 END LOOP;
 -- SUFRAMA: 7% após os descontos dos itens e antes do desconto geral (Pix), só com a marca gravada no documento.
 IF _d ? 'suframa' THEN
  IF (_d->'suframa'->>'bps') IS DISTINCT FROM '700' THEN RAISE EXCEPTION 'desconto SUFRAMA inválido'; END IF;
  base:=base-round(base*700/10000);
 END IF;
 desconto:=CASE WHEN _d->'descontoGeral'->>'modo'='fixo' THEN (_d->'descontoGeral'->>'valor')::numeric ELSE round(base*(_d->'descontoGeral'->>'valor')::numeric/10000) END;
 IF desconto<0 OR desconto>base THEN RAISE EXCEPTION 'desconto geral inválido'; END IF;
 produtos:=base-desconto;
 volumes:=public.mimo_tira_volumes_principais(_d);
 principal:=EXISTS(SELECT 1 FROM jsonb_array_elements(_d->'itens') x WHERE NOT public.mimo_tira_envio_separado(x));
 IF principal THEN
  SELECT x INTO c FROM jsonb_array_elements(_d->'cotacoes') x WHERE x->>'id'=_d->>'cotacaoId' AND public.mimo_tira_assinatura_ok(_d,x) LIMIT 1;
 END IF;
 IF c IS NOT NULL THEN
  IF c->>'modo'='remessa' THEN frete:=(c->>'valor')::bigint;
  ELSE
   IF (SELECT count(*) FROM jsonb_object_keys(c->'valoresVolumes'))<>jsonb_array_length(volumes) THEN RAISE EXCEPTION 'frete incompleto'; END IF;
   FOR v IN SELECT * FROM jsonb_array_elements(volumes) LOOP
    IF c->'valoresVolumes'->>(v->>'id') IS NULL THEN RAISE EXCEPTION 'frete incompleto'; END IF;
    frete:=frete+(c->'valoresVolumes'->>(v->>'id'))::bigint;
   END LOOP;
  END IF;
 END IF;
 IF frete<0 THEN RAISE EXCEPTION 'frete inválido'; END IF;
 taxa:=(_d->'pagamento'->>'taxaBps')::integer;
 IF taxa<0 OR taxa>=10000 THEN RAISE EXCEPTION 'taxa inválida'; END IF;
 -- Cartão sem juros: só com a marca semJurosAte gravada no documento (1 a 12) e parcelas dentro dela; a taxa é da MiMo.
 IF _d->'pagamento' ? 'semJurosAte' THEN
  IF jsonb_typeof(_d->'pagamento'->'semJurosAte')<>'number' OR (_d->'pagamento'->>'semJurosAte')::numeric NOT IN (1,2,3,4,5,6,7,8,9,10,11,12) THEN RAISE EXCEPTION 'parcelamento sem juros inválido'; END IF;
  semjuros:=(_d->'pagamento'->>'parcelas')::integer<=(_d->'pagamento'->>'semJurosAte')::integer;
 END IF;
 total:=CASE WHEN _d->'pagamento'->>'forma'='cartao' AND NOT semjuros THEN ceil(produtos::numeric*10000/(10000-taxa))::bigint ELSE produtos END;
 IF _d->>'fretePagador'='cliente' THEN total:=total+frete; END IF;
 IF total<0 OR total>100000000 THEN RAISE EXCEPTION 'total inválido'; END IF;
 RETURN jsonb_build_object('total',total,'produtos',produtos,'frete',frete);
END $$;
REVOKE ALL ON FUNCTION public.mimo_tira_totais(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_tira_totais(jsonb) TO service_role;
