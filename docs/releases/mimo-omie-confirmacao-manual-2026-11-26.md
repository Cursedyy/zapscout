# Runbook de publicação — MiMo / confirmação manual no Omie

Status: **preparado, não autorizado para produção**. Branch local `release/mimo-omie-confirmacao-manual-20261126`.

## Escopo e integração

- Base: `origin/main` em `a503817`.
- Integração aprovada: histórico de `codex/mimo-omie-confirmacao-manual`, incluindo `8ec1d26` e `d9796e5`.
- Conflitos: `mimo-painel-pedidos.tsx` e seu teste divergiam porque `origin/main` continha a remoção anterior do botão de teste, enquanto a branch aprovada acrescentava o fluxo Omie. A resolução adotou integralmente a versão aprovada: somente **Enviar ao Omie** e **Consultar autorização**, sem faturamento local ou emissão.
- RH e demais entregas fora do escopo não aparecem no diff contra `origin/main`.

## Pacote de migração

Aplicar nesta ordem, pelo migrador oficial e numa única janela controlada:

1. `docs/migracoes-preparadas/mimo-omie-envio-pedido.sql`
2. `docs/migracoes-preparadas/mimo-omie-faturamento-producao.sql`

Rollback de emergência: `docs/migracoes-preparadas/mimo-omie-confirmacao-manual-rollback.sql`.

Revisão:

- A primeira migração cria `mimo_omie_envios`, chave primária por pedido e unicidade do pedido Omie por aplicativo. A RPC bloqueia o pedido com `FOR UPDATE`, valida empresa, papel, versão, status e PIX antes da reserva e é executável apenas por `service_role`.
- RLS fica habilitado e não há acesso direto para `anon`/`authenticated`; navegador não lê nem grava a tabela.
- A segunda migração adiciona evidência verificável da NF-e, bloqueia qualquer transição para `faturado` sem chave/número/data e grava evidência + status na mesma transação.
- Os scripts de avanço não usam `IF NOT EXISTS`: não devem ser repetidos às cegas. O migrador precisa registrar execução única; colisão deve abortar a publicação.
- Dados existentes não são reclassificados. Pedidos já faturados permanecem como estão; novas transições após o trigger exigem evidência Omie.
- A validação local aplica os dois scripts e o rollback em PGlite. O rollback é destrutivo e remove todas as evidências Omie; preferir rollback apenas do aplicativo/flag. Executar o SQL destrutivo somente com decisão explícita e backup restaurável.
- Estado em produção: **pendente de confirmação**. Não há conexão de banco salva no AgentsRoom; nenhuma consulta ou escrita foi feita.

## Backup e restauração

Antes da janela, o operador autorizado deve criar um backup consistente pelo mecanismo oficial da hospedagem e registrar: identificador, horário UTC, retenção, tamanho e teste de restauração em ambiente isolado. Não copiar credenciais para logs.

Restauração:

1. Desativar `MIMO_OMIE_ENVIO_PEDIDO` e interromper o piloto.
2. Restaurar o deploy anterior.
3. Se não houve escrita Omie, manter as tabelas aditivas é o rollback preferido.
4. Se a migração comprometer o banco, restaurar o backup completo verificado. O SQL de rollback é a última opção porque apaga a trilha de auditoria.
5. Conferir contagem/status dos pedidos e integridade do journal antes de reabrir o sistema.

## Variáveis e segredos (somente nomes)

- `OMIE_APP_KEY`
- `OMIE_APP_SECRET`
- `MIMO_OMIE_EMPRESA_ID`
- `MIMO_OMIE_MODO`
- `MIMO_OMIE_ENVIO_PEDIDO`
- `MIMO_OMIE_VINCULOS_PRODUTOS`
- `MIMO_TIRA_PERSISTENCIA`

Nenhuma variável habilita faturamento ou emissão de NF-e pelo painel. `MIMO_OMIE_ENVIO_PEDIDO=ativo` habilita apenas `IncluirPedido` para conferência manual.

## Ordem da publicação

| Etapa | Responsável | Tempo | Verificação | Rollback |
|---|---|---:|---|---|
| Aprovação final | CEO | 5 min | OK explícito registrado | Não iniciar |
| Backup | Operador de banco | 15–30 min | ID + restauração isolada | Cancelar janela |
| Migrações | Operador de banco | 5 min | tabela, funções, grants, RLS e trigger | Restaurar backup; SQL destrutivo só se aprovado |
| Deploy Lovable | Operador de deploy | 10–20 min | commit desta branch e logs sem erro | Reimplantar versão anterior |
| Smoke autenticado | Administrador MiMo | 10 min | vendedor sem ação fiscal; administrativo vê envio; nenhum botão de emissão | Desativar flag e reimplantar |
| Ativação controlada | Operador de configuração | 2 min | `MIMO_OMIE_ENVIO_PEDIDO=ativo` e persistência ativa | Remover/desativar flag |
| Piloto | Administrativo + financeiro | 20–40 min | critérios abaixo | Desativar flag; não repetir envio |
| Observação | Operações | 30 min | logs, uma reserva, uma NF-e reconciliada | Desativar flag e investigar |

## Pedido piloto

- O CEO escolhe previamente um pedido real confirmado, de baixo risco, sem brinde, desconto geral ou acréscimo de cartão, com PIX confirmado quando aplicável.
- Um usuário `administrativo` autorizado confere cliente, SKU, embalagem, quantidade, preços, frete e envia uma única vez pelo botão **Enviar ao Omie**.
- O financeiro abre `MIMO-<número>` no Omie, confere dados/endereço/CFOP/impostos e fatura manualmente no Omie.
- O administrativo volta ao painel e usa **Consultar autorização**. Conferir número, chave de 44 dígitos, data, ambiente de produção, nota de saída única e status `faturado` no painel.
- Sucesso: um único pedido Omie, nenhuma emissão pelo ZapScout, evidência completa persistida e uma única transição de status.
- Falha/ambiguidade: não clicar novamente em envio, desativar a flag, preservar a reserva e reconciliar manualmente pelo código de integração. Não apagar evidência nem marcar faturado manualmente.

## Smoke autenticado

1. Vendedor não vê ação fiscal não autorizada.
2. Administrativo/gestor autorizado vê **Enviar ao Omie** somente em pedido confirmado.
3. Não existem “Faturar”, “Confirmar faturamento” ou “Solicitar emissão da NF-e”.
4. Com flag desligada, a UI informa indisponibilidade sem chamada de escrita.
5. Consulta de autorização aberta/cancelada/denegada não altera status.
6. Somente NF-e autorizada, de saída, produção e identidade estável grava evidência/status.

## Aprovações ainda necessárias do CEO

1. Autorizar backup e janela de mudança.
2. Autorizar aplicação das duas migrações em produção.
3. Autorizar deploy Lovable do commit final da branch de release.
4. Autorizar alteração de `MIMO_OMIE_ENVIO_PEDIDO` para `ativo`.
5. Escolher/autorizar o pedido piloto e as pessoas responsáveis.
6. Autorizar rollback destrutivo de banco, caso venha a ser necessário; restauração do backup é preferível.

Sem esses OKs, parar antes de backup, migração, deploy, alteração de configuração ou chamada real ao Omie.
