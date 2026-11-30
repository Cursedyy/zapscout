# Faturar pedidos pelas NFs do Omie

Cartão **"Faturar pelas NFs do Omie"** no Painel de pedidos da MiMo. Aparece para quem pode faturar (administrador, gestor e administrativo) e precisa das credenciais do Omie (`OMIE_APP_KEY`, `OMIE_APP_SECRET`, `MIMO_OMIE_EMPRESA_ID`) e do Tira-pedido ativo.

## O que faz

1. Só consulta o Omie quando a pessoa clica em **Buscar NFs no Omie**. A consulta lê `produtos/nfconsultar/ListarNF` (resumo) com os mesmos filtros do faturamento por representante: NF-e de saída, finalidade normal, produção, sem cancelamento, denegação ou inutilização. Período de até 92 dias; o padrão são os últimos 60 dias.
2. Cruza cada pedido **confirmado** com as NFs pelo **CNPJ/CPF** do destinatário (campo "CNPJ ou CPF" dos dados de faturamento do pedido). Nome do cliente nunca é usado.
3. Mostra cada pedido com uma situação:
   - **NF encontrada**: há exatamente uma NF do cliente cujo valor confere com o total do pedido ou com o valor dos produtos (sem frete), e essa NF não confere com outro pedido confirmado do mesmo cliente. A NF já vem marcada.
   - **Escolha a NF**: há NFs do cliente, mas o cruzamento não é inequívoco (valor diferente, duas NFs possíveis ou dois pedidos do mesmo valor). Nada vem marcado.
   - **Sem NF no período**, **Pedido sem CNPJ/CPF**: não há o que sugerir.
   - **Não pode faturar**: a regra atual do botão "Faturar" recusa o pedido (por exemplo, PIX sem recebimento confirmado). O motivo aparece na linha.
4. **Faturar N pedido(s)** pede confirmação e fatura cada pedido escolhido pelo mesmo caminho do botão "Faturar" (`alterarStatusPedidoMimo` → RPC `mimo_tira_status`), com a **data de emissão da NF** como data de faturamento. Valem as mesmas permissões, validações, trava de versão e histórico. Falha em um pedido não desfaz os outros; o resultado de cada um aparece no cartão.

Valor "confere" = diferença de até R$ 1,00 ou 0,5% do valor, o que for maior.

Uma NF que já corresponde a um pedido faturado/enviado/entregue do mesmo CNPJ (data de faturamento igual à emissão e valor que confere) não é oferecida de novo. A mesma NF não pode ser escolhida para dois pedidos.

## O que não faz

- Não fatura nada sozinho nem em segundo plano: o banco não tem um usuário de sistema para o histórico do pedido, e faturar trava os valores do pedido.
- Não grava o número da NF no pedido (a RPC atual guarda só a data de faturamento). O número aparece na confirmação e no resultado.
- Não escreve nada no Omie. Não exige migração.
