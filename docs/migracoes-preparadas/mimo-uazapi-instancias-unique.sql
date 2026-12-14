-- PREPARADA, NÃO APLICADA. Aplicar só com backup do dia (11:40 UTC) e OK do responsável.
-- Corrige o erro "there is no unique or exclusion constraint matching the ON CONFLICT specification"
-- ao clicar em "Conectar WhatsApp próprio" (src/lib/uazapi-instancias.functions.ts faz
-- upsert com onConflict "user_id,tipo", que exige uma restrição única em (user_id, tipo)).
--
-- PASSO 0 (antes de tudo, só leitura): rode isto e confirme que devolve ZERO linhas.
--   SELECT user_id, tipo, count(*) FROM public.uazapi_instancias GROUP BY user_id, tipo HAVING count(*) > 1;
-- Se devolver linhas, NÃO aplique: o bloco abaixo aborta de propósito e nada muda.

BEGIN;

DO $$
DECLARE dup int;
BEGIN
  SELECT count(*) INTO dup FROM (
    SELECT 1 FROM public.uazapi_instancias GROUP BY user_id, tipo HAVING count(*) > 1
  ) d;
  IF dup > 0 THEN
    RAISE EXCEPTION 'Existem % pares (user_id, tipo) duplicados em uazapi_instancias; resolver antes', dup;
  END IF;
END $$;

-- Cria a restrição única só se ainda não existir (idempotente).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.uazapi_instancias'::regclass
      AND contype = 'u'
      AND conkey = (
        SELECT array_agg(a.attnum ORDER BY a.attnum)
        FROM pg_attribute a
        WHERE a.attrelid = 'public.uazapi_instancias'::regclass
          AND a.attname IN ('user_id', 'tipo')
      )
  ) THEN
    ALTER TABLE public.uazapi_instancias
      ADD CONSTRAINT uazapi_instancias_user_id_tipo_key UNIQUE (user_id, tipo);
  END IF;
END $$;

-- Conferência: deve aparecer a restrição nova.
SELECT conname, pg_get_constraintdef(oid) AS definicao
FROM pg_constraint
WHERE conrelid = 'public.uazapi_instancias'::regclass AND contype = 'u';

COMMIT;

-- REVERTER (só se necessário):
--   ALTER TABLE public.uazapi_instancias DROP CONSTRAINT uazapi_instancias_user_id_tipo_key;
