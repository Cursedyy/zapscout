# Runbook de publicação — MiMo / confirmação manual no Omie

Status: **preparado, não autorizado para produção**. Branch local `release/mimo-omie-confirmacao-manual-20261126`.

## Escopo e integração

- Base: `origin/main` em `a503817`.
- Integração aprovada: histórico de `codex/mimo-omie-confirmacao-manual`, incluindo `8ec1d26` e `d9796e5`.
- Conflitos: `mimo-painel-pedidos.tsx` e seu teste divergiam porque `origin/main` continha a remoção anterior do botão de teste, enquanto a branch aprovada acrescentava o fluxo Omie. A resolução adotou integralmente a versão aprovada: somente **Enviar ao Omie** e **Consultar autorização**, sem faturamento local ou emissão.
- RH e demais entregas fora do escopo não aparecem no diff contra `origin/main`.

## Pacote de migração

Entradas oficiais materializadas no Drizzle, nesta ordem:

1. `drizzle/migrations/0067_mimo_omie_envio_pedido.sql`
2. `drizzle/migrations/0068_mimo_omie_confirmacao_manual.sql`

Hashes calculados por `readMigrationFiles`: 0067 `d16174c6d09624ed8c6ebc3af019c24811b7c56edf2f9ac3d547701b7106efc6`; 0068 `adba62bd4b890c29f9fdd6ca866f9e43aab3f488fb90b947d7c0f4d17e4640ab`.

Os arquivos em `docs/migracoes-preparadas/` permanecem como fonte revisável. `meta/_journal.json` contém os índices 67/68, timestamps monotônicos e snapshots 0067/0068 encadeados ao snapshot 0066. Rollback de emergência: `docs/migracoes-preparadas/mimo-omie-confirmacao-manual-rollback.sql`.

Revisão:

- A primeira migração cria `mimo_omie_envios`, chave primária por pedido e unicidade do pedido Omie por aplicativo. A RPC bloqueia o pedido com `FOR UPDATE`, valida empresa, papel, versão, status e PIX antes da reserva e é executável apenas por `service_role`.
- RLS fica habilitado e não há acesso direto para `anon`/`authenticated`; navegador não lê nem grava a tabela.
- A segunda migração adiciona evidência verificável da NF-e, bloqueia qualquer transição para `faturado` sem chave/número/data e grava evidência + status na mesma transação.
- Executar com `drizzle-orm/pg-proxy/migrator`. O transporte deve receber um único bloco PostgreSQL: `BEGIN`, advisory lock exclusivo da migração, lock da tabela `drizzle.__drizzle_migrations`, conferência dos 67 hashes/timestamps anteriores, SQL 0067 + seu INSERT no journal, SQL 0068 + seu INSERT e `COMMIT`.
- Os scripts não usam `IF NOT EXISTS`: baseline, hash ou timestamp divergente, objeto preexistente e repetição devem abortar todo o bloco. Não ajustar o journal para contornar colisão.
- Dados existentes não são reclassificados. Pedidos já faturados permanecem como estão; novas transições após o trigger exigem evidência Omie.
- A validação local lê hashes pelo Drizzle, aplica 0067/0068 sob trava em um único bloco, comprova rollback integral após erro tardio e recusa reaplicação. O rollback funcional separado também foi executado em PGlite. O rollback SQL é destrutivo e remove evidências Omie; preferir rollback apenas do aplicativo/flag.
- Estado em produção: **pendente de confirmação**. Não há conexão de banco salva no AgentsRoom; nenhuma consulta ou escrita foi feita.

### Pré-checagem read-only do journal

Depois do OK do CEO e antes de abrir a janela, usar exclusivamente a conexão de produção salva no AgentsRoom para ler `id`, `hash` e `created_at` de `drizzle.__drizzle_migrations`, ordenados por `created_at, id`. Comparar os 67 registros, byte a byte, com `readMigrationFiles({ migrationsFolder: "drizzle/migrations" })`. A âncora histórica obrigatória é a migração 0018 com hash LF `eda673bf55ea6bafe0e50916ffb73985b69080e0d7e5aeae4b66133b1e9c566d`.

O repositório fixa `drizzle/migrations/*.sql` em LF via `.gitattributes`, inclusive em checkout Windows com `core.autocrlf=true`. Abortar antes do backup/janela se quantidade, ordem, timestamp ou qualquer hash divergir; não normalizar o journal, não aceitar hash CRLF e não recalcular a partir de um checkout sem a regra EOL. Como não há conexão salva nesta preparação, essa leitura continua pendente e não foi simulada como evidência de produção.

## Backup e restauração

No Lovable Cloud, um administrador autorizado abre **More → Database → Manage → Backups**. Antes da janela deve existir um snapshot concluído depois da última escrita comercial aceita e antes da migração 0067. Registrar em evidência: tela/ID do snapshot, horário UTC, estado `completed`/disponível, projeto, responsável que conferiu e política de retenção. Não copiar credenciais ou dados comerciais.

O CEO autoriza a janela e o operador de banco confirma o snapshot. Durante migração/deploy, suspender alterações no Tira-pedido e manter `MIMO_OMIE_ENVIO_PEDIDO` desativada. Abortar sem migrar se o snapshot estiver ausente, em andamento, com erro, anterior ao corte acordado, pertencente a outro projeto, sem retenção suficiente ou se a janela não comportar migração + smoke + restauração.

Restauração:

1. Desativar `MIMO_OMIE_ENVIO_PEDIDO` e interromper o piloto.
2. Restaurar o deploy anterior.
3. Se não houve escrita Omie, manter as tabelas aditivas é o rollback preferido.
4. Se a migração comprometer o banco, em **More → Database → Manage → Backups**, selecionar exatamente o snapshot registrado, solicitar restauração somente com autorização do CEO/operador responsável e aguardar conclusão. A restauração implica indisponibilidade e desfaz todas as escritas posteriores ao snapshot; comunicar o corte antes da ação.
5. O SQL de rollback é a última opção porque apaga a trilha de auditoria.
6. Conferir contagem/status dos pedidos e integridade do journal antes de reabrir o sistema.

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

| Etapa               | Responsável                 |     Tempo | Verificação                                                                      | Rollback                                                     |
| ------------------- | --------------------------- | --------: | -------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Aprovação final     | CEO                         |     5 min | OK explícito registrado                                                          | Não iniciar                                                  |
| Backup              | Operador de banco           | 15–30 min | ID + restauração isolada                                                         | Cancelar janela                                              |
| Migrações           | Operador de banco           |     5 min | tabela, funções, grants, RLS e trigger                                           | Restaurar backup; SQL destrutivo só se aprovado              |
| Merge/push `main`   | Operador Git                |     5 min | somente após OK; SHA remoto igual ao commit aprovado                             | Não iniciar deploy; reverter commit com novo commit aprovado |
| Deploy Lovable      | Operador de deploy          | 10–20 min | `latest_commit_sha` igual ao SHA aprovado; registrar `deployment_id` e conclusão | Reimplantar deployment anterior                              |
| Smoke autenticado   | Administrador MiMo          |    10 min | vendedor sem ação fiscal; administrativo vê envio; nenhum botão de emissão       | Desativar flag e reimplantar                                 |
| Ativação controlada | Operador de configuração    |     2 min | `MIMO_OMIE_ENVIO_PEDIDO=ativo` e persistência ativa                              | Remover/desativar flag                                       |
| Piloto              | Administrativo + financeiro | 20–40 min | critérios abaixo                                                                 | Desativar flag; não repetir envio                            |
| Observação          | Operações                   |    30 min | logs, uma reserva, uma NF-e reconciliada                                         | Desativar flag e investigar                                  |

## Pedido piloto

- O CEO escolhe previamente um pedido real confirmado, de baixo risco, sem brinde, desconto geral ou acréscimo de cartão, com PIX confirmado quando aplicável.
- Um usuário `administrativo` autorizado confere cliente, SKU, embalagem, quantidade, preços, frete e envia uma única vez pelo botão **Enviar ao Omie**.
- O financeiro abre `MIMO-<número>` no Omie, confere dados/endereço/CFOP/impostos e fatura manualmente no Omie.
- O administrativo volta ao painel e usa **Consultar autorização**. Conferir número, chave de 44 dígitos, data, ambiente de produção, nota de saída única e status `faturado` no painel.
- Sucesso: um único pedido Omie, nenhuma emissão pelo ZapScout, evidência completa persistida e uma única transição de status.
- Falha/ambiguidade: não clicar novamente em envio, desativar a flag, preservar a reserva e reconciliar manualmente pelo código de integração. Não apagar evidência nem marcar faturado manualmente.

## Fluxo real do deploy Lovable

1. Após o OK explícito do CEO e revisão final, integrar a branch de release em `main` e fazer push. Registrar o SHA completo resultante; nenhum push é autorizado durante a preparação.
2. Abrir o projeto correto no Lovable e consultar seu estado. Exigir que `latest_commit_sha` seja exatamente o SHA aprovado em `main`. Se divergir, parar; não publicar commit anterior, posterior ou de outra branch.
3. Registrar o `deployment_id` atualmente ativo para rollback.
4. Invocar `deploy_project` uma única vez. Registrar novo `deployment_id`, SHA, horário UTC e retorno inicial.
5. Acompanhar esse `deployment_id` até estado concluído. `pending` não significa sucesso; não repetir `deploy_project` enquanto o primeiro estiver em andamento.
6. Somente após conclusão executar smoke autenticado com a flag de envio desligada. Depois, mediante OK específico, ativar a flag e executar um único piloto.
7. Rollback de aplicação: desativar a flag, selecionar/publicar novamente o deployment anterior registrado, acompanhar seu novo estado até conclusão e repetir o smoke. Não alterar o journal do banco para simular rollback.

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
3. Autorizar merge/push em `main` e deploy Lovable do commit final aprovado, condicionado a `latest_commit_sha` idêntico.
4. Autorizar alteração de `MIMO_OMIE_ENVIO_PEDIDO` para `ativo`.
5. Escolher/autorizar o pedido piloto e as pessoas responsáveis.
6. Autorizar rollback destrutivo de banco, caso venha a ser necessário; restauração do backup é preferível.

Sem esses OKs, parar antes de backup, migração, deploy, alteração de configuração ou chamada real ao Omie.
