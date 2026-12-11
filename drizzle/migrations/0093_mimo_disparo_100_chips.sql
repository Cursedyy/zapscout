-- Números de disparo: até 100 espaços de conexão comercial adicional por administrador
-- (comercial_1 a comercial_100; antes eram 3). O plano da UAZAPI comporta 100 conexões.
-- Muda só a regra do campo tipo e a validação do espaço na reserva. Nada é criado ou enviado.
-- Os tipos existentes (prospeccao, secundaria, principal, pool, comercial_1..3) continuam válidos.

ALTER TABLE public.uazapi_instancias DROP CONSTRAINT IF EXISTS uazapi_instancias_tipo_check;
ALTER TABLE public.uazapi_instancias ADD CONSTRAINT uazapi_instancias_tipo_check
 CHECK (tipo IN ('prospeccao','secundaria','principal','pool') OR tipo ~ '^comercial_([1-9][0-9]?|100)$');

CREATE OR REPLACE FUNCTION public.mimo_comercial_auxiliar_reservar(_empresa uuid,_ator uuid,_slot text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE i public.uazapi_instancias;
BEGIN
 PERFORM 1 FROM public.empresas WHERE id=_empresa AND slug='mimo' AND ativa FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Acesso negado'; END IF;
 PERFORM 1 FROM public.empresa_membros WHERE empresa_id=_empresa AND user_id=_ator AND ativo AND papel::text='administrador' FOR SHARE;
 IF NOT FOUND OR _slot IS NULL OR _slot !~ '^comercial_([1-9][0-9]?|100)$' THEN RAISE EXCEPTION 'Acesso negado'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(_ator::text||_slot,0));
 SELECT * INTO i FROM public.uazapi_instancias WHERE user_id=_ator AND tipo=_slot FOR UPDATE;
 IF i.id IS NOT NULL THEN RETURN jsonb_build_object('id',i.id,'criada',false); END IF;
 INSERT INTO public.uazapi_instancias(user_id,tipo,nome,status) VALUES(_ator,_slot,_slot,'criacao_incerta') RETURNING * INTO i;
 RETURN jsonb_build_object('id',i.id,'criada',true);
END $$;
REVOKE ALL ON FUNCTION public.mimo_comercial_auxiliar_reservar(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mimo_comercial_auxiliar_reservar(uuid,uuid,text) TO service_role;
