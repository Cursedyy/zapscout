-- PREPARADO, NAO APLICADO. Aplicar somente apos backup confirmado, depois de mimo-representantes-comissoes-nf.sql.
-- Comissao do representante por parcela (feedback de 10/12/2026): cada parcela da NF tem a sua data de pagamento
-- (dia 10 do mes seguinte ao vencimento dela). Guarda, por vencimento, o recebimento confirmado e a data em que
-- a parte da comissao foi paga:
--   parcelas = {"2026-10-01": {"recebida": true, "paga_em": "2026-11-10"}, ...}
-- Os campos da NF inteira (recebimento_confirmado, comissao_paga_em) continuam valendo para todas as parcelas.
-- So acrescenta a coluna e troca o RPC; nenhum lancamento existente muda. Permissoes e RLS continuam as mesmas.
BEGIN;

ALTER TABLE public.mimo_rep_comissoes_nf ADD COLUMN parcelas jsonb NOT NULL DEFAULT '{}'::jsonb
 CHECK(jsonb_typeof(parcelas)='object');

-- Igual ao anterior, mais "parcelas" (ausente em _dados = mantem o que esta gravado).
CREATE OR REPLACE FUNCTION public.mimo_rep_comissao_nf_salvar(_empresa uuid,_dados jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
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
 v_parc jsonb := _dados->'parcelas';
BEGIN
 ator := public.mimo_rep_exigir_gestao(_empresa);
 IF v_nf IS NULL OR v_nf<=0 OR length(v_obs)>500 OR (v_devol IS NOT NULL AND v_devol NOT BETWEEN 0 AND 100000000000) THEN RAISE EXCEPTION 'Dados invalidos'; END IF;
 IF v_entrega IS NOT NULL AND v_carreg IS NOT NULL AND v_entrega<v_carreg THEN RAISE EXCEPTION 'Entrega antes do carregamento'; END IF;
 IF v_parc IS NOT NULL THEN
  IF jsonb_typeof(v_parc)<>'object' THEN RAISE EXCEPTION 'Dados invalidos'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(v_parc))>60 OR EXISTS(
   SELECT 1 FROM jsonb_each(v_parc) e WHERE e.key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR jsonb_typeof(e.value)<>'object'
  ) THEN RAISE EXCEPTION 'Dados invalidos'; END IF;
  SELECT coalesce(jsonb_object_agg(to_char(e.key::date,'YYYY-MM-DD'),jsonb_build_object(
    'recebida',coalesce((e.value->>'recebida')::boolean,false),
    'paga_em',to_char(nullif(e.value->>'paga_em','')::date,'YYYY-MM-DD'))),'{}'::jsonb)
   INTO v_parc FROM jsonb_each(v_parc) e;
 END IF;
 SELECT * INTO c FROM public.mimo_rep_comissoes_nf WHERE empresa_id=_empresa AND omie_nf=v_nf FOR UPDATE;
 IF NOT FOUND THEN
  IF v_versao<>0 THEN RAISE EXCEPTION 'Lancamento alterado por outra pessoa; reabra antes de salvar'; END IF;
  INSERT INTO public.mimo_rep_comissoes_nf(empresa_id,omie_nf,numero_nf,data_carregamento,data_entrega,devolucao_centavos,recebimento_confirmado,comissao_paga_em,parcelas,observacao,atualizado_por)
   VALUES(_empresa,v_nf,v_numero,v_carreg,v_entrega,v_devol,v_receb,v_paga,coalesce(v_parc,'{}'::jsonb),v_obs,ator) RETURNING * INTO c;
  INSERT INTO public.mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,antes,depois,ator_id) VALUES(_empresa,'comissao_nf',v_nf::text,'criar',NULL,to_jsonb(c),ator);
 ELSE
  IF c.versao<>v_versao THEN RAISE EXCEPTION 'Lancamento alterado por outra pessoa; reabra antes de salvar'; END IF;
  antes := to_jsonb(c);
  UPDATE public.mimo_rep_comissoes_nf SET numero_nf=v_numero,data_carregamento=v_carreg,data_entrega=v_entrega,devolucao_centavos=v_devol,
   recebimento_confirmado=v_receb,comissao_paga_em=v_paga,parcelas=coalesce(v_parc,c.parcelas),observacao=v_obs,versao=versao+1,atualizado_por=ator,updated_at=clock_timestamp()
   WHERE empresa_id=_empresa AND omie_nf=v_nf RETURNING * INTO c;
  INSERT INTO public.mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,antes,depois,ator_id) VALUES(_empresa,'comissao_nf',v_nf::text,'editar',antes,to_jsonb(c),ator);
 END IF;
 RETURN to_jsonb(c);
END $$;

REVOKE ALL ON FUNCTION public.mimo_rep_comissao_nf_salvar(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mimo_rep_comissao_nf_salvar(uuid,jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
