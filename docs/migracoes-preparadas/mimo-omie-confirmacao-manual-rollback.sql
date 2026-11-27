-- Rollback destrutivo da integração MiMo -> Omie.
-- Executar somente após desativar MIMO_OMIE_ENVIO_PEDIDO e restaurar o build anterior.
-- Exige backup verificado: remove evidências de envio e NF-e armazenadas nestas tabelas.
DROP TRIGGER IF EXISTS mimo_omie_bloquear_edicao_fiscal ON public.mimo_tira_pedidos;
DROP FUNCTION IF EXISTS public.mimo_omie_bloquear_edicao_fiscal();
DROP FUNCTION IF EXISTS public.mimo_omie_operar_nfe(
  uuid, uuid, uuid, integer, text, text, text, text, text, date
);
DROP FUNCTION IF EXISTS public.mimo_omie_registrar_envio(
  uuid, uuid, uuid, integer, text, text, bigint, text, text
);
DROP TABLE IF EXISTS public.mimo_omie_envios;
