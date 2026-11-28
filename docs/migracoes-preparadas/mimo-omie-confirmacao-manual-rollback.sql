-- Rollback destrutivo da integração MiMo -> Omie.
-- Executar somente após desativar MIMO_OMIE_ENVIO_PEDIDO e restaurar o build anterior.
-- Exige backup verificado: remove evidências de envio e NF-e armazenadas nestas tabelas.
BEGIN;
DROP TRIGGER IF EXISTS mimo_omie_bloquear_edicao_fiscal ON public.mimo_tira_pedidos;
DROP FUNCTION IF EXISTS public.mimo_omie_bloquear_edicao_fiscal();
DROP FUNCTION IF EXISTS public.mimo_omie_operar_nfe(
  uuid, uuid, uuid, integer, text, text, text, text, text, date
);
DROP FUNCTION IF EXISTS public.mimo_omie_registrar_envio(
  uuid, uuid, uuid, integer, text, text, bigint, text, text
);
DROP TABLE IF EXISTS public.mimo_omie_envios;
DELETE FROM drizzle.__drizzle_migrations
WHERE hash IN (
  'd16174c6d09624ed8c6ebc3af019c24811b7c56edf2f9ac3d547701b7106efc6',
  'adba62bd4b890c29f9fdd6ca866f9e43aab3f488fb90b947d7c0f4d17e4640ab'
);
COMMIT;
