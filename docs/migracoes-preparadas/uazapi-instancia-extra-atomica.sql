-- PREPARED ONLY (#80). Apply only after verified backup and explicit authorization.
-- Requires public.uazapi_instancias, public.profiles and auth.users.
-- No data is deduplicated, deleted, bound to MiMo or sent to a provider here.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
-- Preserve all existing indexes and legacy duplicate tokens/references. Production
-- already has UNIQUE(user_id,tipo) WHERE tipo IN ('prospeccao','secundaria').
-- Token serialization below protects participating RPC callers only, not legacy
-- writers outside this protocol; commercial confirmation still rejects ambiguity.

CREATE FUNCTION public.uazapi_instancia_extra_obter_ou_salvar(
  _ator uuid,
  _tipo text,
  _token text DEFAULT NULL,
  _anterior_id uuid DEFAULT NULL,
  _anterior_token text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  atual public.uazapi_instancias;
BEGIN
  -- The verified server middleware supplies _ator. Browsers cannot execute this RPC.
  IF _ator IS NULL OR _tipo IS NULL OR _tipo NOT IN ('prospeccao', 'secundaria') THEN
    RAISE EXCEPTION 'Identidade inválida' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM auth.users WHERE id = _ator FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501'; END IF;

  -- Transaction-scoped database lock: effective across participating server processes,
  -- including a slot that has no row. Keep the existing partial unique index intact.
  PERFORM pg_advisory_xact_lock(hashtextextended('uazapi-extra:' || _ator::text || ':' || _tipo, 0));
  SELECT * INTO atual FROM public.uazapi_instancias
    WHERE user_id = _ator AND tipo = _tipo
    ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE;

  IF _token IS NULL THEN
    -- Read/preflight: no provider call is allowed until this RPC is available.
    IF _anterior_id IS NOT NULL OR _anterior_token IS NOT NULL THEN
      RAISE EXCEPTION 'Identidade inválida' USING ERRCODE = '22023';
    END IF;
    IF atual.id IS NULL THEN RETURN NULL; END IF;
  ELSE
    IF length(btrim(_token)) = 0 OR length(_token) > 8192 THEN
      RAISE EXCEPTION 'Identidade inválida' USING ERRCODE = '22023';
    END IF;
    -- Revalidate the candidate inside the transaction, not from a prior HTTP read.
    -- The token lock serializes competing slots that use this same RPC protocol.
    PERFORM pg_advisory_xact_lock(hashtextextended('uazapi-token:' || _token, 0));
    IF EXISTS (SELECT 1 FROM public.profiles WHERE uazapi_instance_token = _token)
      OR EXISTS (SELECT 1 FROM public.uazapi_instancias
        WHERE token = _token AND id IS DISTINCT FROM atual.id) THEN
      RAISE EXCEPTION 'Identidade ambígua' USING ERRCODE = 'ZU002';
    END IF;

    -- Lost-response retry or concurrent adoption of the SAME token: return the
    -- already persisted row unchanged (including its connected status/number).
    IF atual.id IS NOT NULL AND atual.token = _token THEN
      RETURN jsonb_build_object('id', atual.id, 'token', atual.token,
        'status', atual.status, 'numero', atual.numero);
    END IF;
    -- Different concurrent candidate must never overwrite the winner.
    IF atual.id IS DISTINCT FROM _anterior_id
      OR atual.token IS DISTINCT FROM _anterior_token THEN
      RAISE EXCEPTION 'A conexão mudou' USING ERRCODE = 'ZU001';
    END IF;
    IF atual.id IS NULL THEN
      INSERT INTO public.uazapi_instancias(user_id, tipo, token, status)
        VALUES (_ator, _tipo, _token, 'connecting') RETURNING * INTO atual;
    ELSE
      UPDATE public.uazapi_instancias SET token = _token, status = 'connecting', numero = NULL
        WHERE id = atual.id RETURNING * INTO atual;
    END IF;
  END IF;

  -- Preserve the canonical commercial RPC's unambiguous-identity requirement.
  IF atual.token IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.profiles WHERE uazapi_instance_token = atual.token)
    OR (SELECT count(*) FROM public.uazapi_instancias WHERE token = atual.token) <> 1
  ) THEN RAISE EXCEPTION 'Identidade ambígua' USING ERRCODE = 'ZU002'; END IF;
  RETURN jsonb_build_object('id', atual.id, 'token', atual.token,
    'status', atual.status, 'numero', atual.numero);
END $$;

REVOKE ALL ON FUNCTION public.uazapi_instancia_extra_obter_ou_salvar(uuid,text,text,uuid,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.uazapi_instancia_extra_obter_ou_salvar(uuid,text,text,uuid,text)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
