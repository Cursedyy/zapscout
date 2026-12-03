-- Preparada para revisão/aplicação; não aplicar diretamente nem adicionar ao journal.
-- O campo é mantido no documento versionado para preservar o histórico do pedido.
-- Pedidos anteriores à migração permanecem sem canal e são exibidos como Sem canal.
CREATE OR REPLACE FUNCTION public.mimo_validar_canal_venda(_documento jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE c text := _documento->>'canalVenda';
BEGIN
  IF c IS NULL OR c = '' THEN RETURN _documento || jsonb_build_object('canalVenda','sem_canal'); END IF;
  IF c NOT IN ('venda_direta','venda_indireta','tele_vendas','ecommerce','mercado_livre','tiktok','amazon','sem_canal') THEN
    RAISE EXCEPTION 'canal de venda inválido';
  END IF;
  RETURN _documento;
END $$;
-- Na função mimo_tira_salvar, após receber _documento, usar:
-- _documento := public.mimo_validar_canal_venda(_documento);
