# Runbook de publicação — MiMo / confirmação manual no Omie

Status em 28/11/2026: **preparado para revisão, não autorizado para produção**. Branch de revisão `release/mimo-omie-main-20261128`.

## Escopo e integração

- Base: `origin/main` em `ac06add`.
- Integração aprovada: histórico de `codex/mimo-omie-confirmacao-manual`, incluindo `8ec1d26` e `d9796e5`.
- Atualização do pacote aprovado `46fa0d3` (base anterior `a503817`) por cherry-pick do merge de integração e dos quatro commits de preparação, sem merge em main.
- Conflito no painel: preservados `responsavelDoPedido` (#95) e `MimoVendasVendedor`; incorporada a operação Omie, sem o atalho local de faturamento. O faturamento por representante baseado nas NF-e Omie (#86) permanece intacto.
- Conflito no journal: preservadas as entradas 0067/0068 da main e acrescentadas 0069/0070 do Omie. Como a main não continha snapshots 0067/0068, foram acrescentados snapshots vazios no padrão existente para ligar 0066 → 0067 → 0068 → 0069 → 0070. Nenhum SQL anterior foi alterado.
- Achado adicional na atualização: o editor do Tira-pedido ainda oferecia “Faturar”. A ação foi removida e o endpoint genérico de status agora recusa `faturado`; apenas a reconciliação Omie pode solicitar esse estado. Testes de interface e servidor cobrem esse caminho.
- RH e demais entregas fora do escopo não aparecem no diff contra `origin/main`.

## Pacote de migração

Entradas oficiais materializadas no Drizzle, nesta ordem:

1. `drizzle/migrations/0069_mimo_omie_envio_pedido.sql`
2. `drizzle/migrations/0070_mimo_omie_confirmacao_manual.sql`

Hashes calculados por `readMigrationFiles`: 0069 `d16174c6d09624ed8c6ebc3af019c24811b7c56edf2f9ac3d547701b7106efc6`; 0070 `adba62bd4b890c29f9fdd6ca866f9e43aab3f488fb90b947d7c0f4d17e4640ab`.

Os arquivos em `docs/migracoes-preparadas/` permanecem como fonte revisável. `meta/_journal.json` contém os índices 69/70, timestamps 1796220000008/1796220000009 e snapshots 0069/0070 encadeados ao snapshot 0068. Os bytes SQL e hashes são os mesmos de `46fa0d3`; só a numeração mudou. SQL e metadados ficam em LF. Rollback de emergência: `docs/migracoes-preparadas/mimo-omie-confirmacao-manual-rollback.sql`.

### Dependências e ordem da janela

1. Antes de qualquer publicação, concluir e conferir o #53: `docs/migracoes-preparadas/mimo-revenda-minimo-1000.sql`, que cria `mimo_inscrever_revenda_v2`. A main contém o PR #101 e o formulário novo depende dessa RPC. Esta preparação não aplica esse SQL.
2. Com OK do CEO, realizar pré-checagem somente leitura do journal real. Não presumir que a main representa o estado do banco. Conferir o prefixo aplicado, sem lacunas ou hashes divergentes, e registrar os pendentes.
3. Conferir `0067_mimo_campanha_desenhos`; se ainda pendente, aplicar somente com autorização própria antes da 0068.
4. `0068_mimo_agente_envio_em_transito` (PR #99) está pendente em produção segundo a coordenação de 28/11, adiada pelo CEO para 30/11 com backup. Não antecipar nem incorporá-la silenciosamente ao lote Omie. Cumprir seu runbook e conferir a conclusão.
5. Após backup verificado e congelamento do Tira-pedido, exigir baseline exato de 69 registros (0000–0068). Aplicar 0069 → 0070 em um único lote atômico pelo migrador oficial. O lote Omie não deve transportar SQL de pendências anteriores; abortar se o migrador propuser algo diferente dessas duas entradas.
6. Conferir 71 registros (0000–0070), funções, grants e trigger. Só depois do OK específico integrar/publicar o aplicativo, com envio desligado, executar smoke e então autorizar ativação/piloto.

A janela, os operadores, o backup, as aplicações, o merge, o deploy e o piloto ainda dependem do CEO. Não foi consultado banco, executada migração externa ou chamado o Omie nesta atualização.

Revisão:

- A primeira migração cria `mimo_omie_envios`, chave primária por pedido e unicidade do pedido Omie por aplicativo. A RPC bloqueia o pedido com `FOR UPDATE`, valida empresa, papel, versão, status e PIX antes da reserva e é executável apenas por `service_role`.
- RLS fica habilitado e não há acesso direto para `anon`/`authenticated`; navegador não lê nem grava a tabela.
- A segunda migração adiciona evidência verificável da NF-e, bloqueia qualquer transição para `faturado` sem chave/número/data e grava evidência + status na mesma transação.
- Executar com `drizzle-orm/pg-proxy/migrator`. O transporte deve receber um único bloco PostgreSQL: `BEGIN`, advisory lock exclusivo da migração, lock da tabela `drizzle.__drizzle_migrations`, conferência dos 69 hashes/timestamps anteriores, SQL 0069 + seu INSERT no journal, SQL 0070 + seu INSERT e `COMMIT`.
- Os scripts não usam `IF NOT EXISTS`: baseline, hash ou timestamp divergente, objeto preexistente e repetição devem abortar todo o bloco. Não ajustar o journal para contornar colisão.
- Dados existentes não são reclassificados. Pedidos já faturados permanecem como estão; novas transições após o trigger exigem evidência Omie.
- A validação local lê hashes pelo Drizzle, aplica 0069/0070 sob trava em um único bloco, comprova rollback integral após erro tardio e recusa reaplicação. O rollback funcional separado também foi executado em PGlite. O rollback SQL é destrutivo e remove evidências Omie; preferir rollback apenas do aplicativo/flag.
- Estado em produção: **pendente de confirmação por consulta autorizada**. O registro anterior de 27/11 não dispunha de conexão salva; nesta atualização nenhuma consulta ou escrita externa foi feita.

### Pré-checagem read-only do journal

Depois do OK do CEO e antes de abrir a janela, usar exclusivamente a conexão de produção salva no AgentsRoom para ler `id`, `hash` e `created_at` de `drizzle.__drizzle_migrations`, ordenados por `created_at, id`. Comparar o prefixo aplicado com `readMigrationFiles({ migrationsFolder: "drizzle/migrations" })`, registrando se 0067 e 0068 já constam. Depois de concluir os pré-requisitos 0067/0068, exigir exatamente os primeiros 69 registros, byte a byte. A âncora histórica obrigatória é a migração 0018 com hash LF `eda673bf55ea6bafe0e50916ffb73985b69080e0d7e5aeae4b66133b1e9c566d`.

O repositório fixa `drizzle/migrations/*.sql` e `drizzle/migrations/meta/*.json` em LF via `.gitattributes`, inclusive em checkout Windows com `core.autocrlf=true`. Abortar antes do backup/janela se o prefixo aplicado, ordem, timestamp ou qualquer hash divergir; não normalizar o journal, não aceitar hash CRLF e não recalcular a partir de um checkout sem a regra EOL. A leitura continua pendente de autorização e não foi simulada como evidência de produção.

## Backup e restauração

No Lovable Cloud, um administrador autorizado abre **More → Database → Manage → Backups**. Antes da janela deve existir um snapshot concluído depois da última escrita comercial aceita e antes da migração 0069. Registrar em evidência: tela/ID do snapshot, horário UTC, estado `completed`/disponível, projeto, responsável que conferiu e política de retenção. Não copiar credenciais ou dados comerciais.

O CEO autoriza a janela e o operador de banco confirma o snapshot. Durante migração/deploy, suspender alterações no Tira-pedido e manter `MIMO_OMIE_ENVIO_PEDIDO` desativada. Abortar sem migrar se o snapshot estiver ausente, em andamento, com erro, anterior ao corte acordado, pertencente a outro projeto, sem retenção suficiente ou se a janela não comportar migração + smoke + restauração.

Restauração:

1. Desativar `MIMO_OMIE_ENVIO_PEDIDO` e interromper o piloto.
2. Restaurar o deploy anterior.
3. Se não houve escrita Omie, manter as tabelas aditivas é o rollback preferido.
4. Se a migração comprometer o banco, em **More → Database → Manage → Backups**, selecionar exatamente o snapshot registrado, solicitar restauração somente com autorização do CEO/operador responsável e aguardar conclusão. A restauração implica indisponibilidade e desfaz todas as escritas posteriores ao snapshot; comunicar o corte antes da ação.
5. O SQL de rollback é a última opção porque apaga a trilha de auditoria.
6. Conferir contagem/status dos pedidos e integridade do journal antes de reabrir o sistema.

Antes de executar qualquer `DROP` do rollback:

- Pedidos já faturados mantêm seu status, mas ficam sem o vínculo local com a NF-e, pois `mimo_omie_envios` será removida.
- A reserva que impede envio duplicado ao Omie também será perdida. Se a integração for reaplicada, não reativar envios antes de reconciliar os vínculos exportados com os pedidos existentes no Omie.
- Exportar integralmente `public.mimo_omie_envios` antes do rollback. Em uma sessão `psql` autorizada no banco correto, com acesso integral à tabela apesar da RLS, executar o comando abaixo. O arquivo é gravado no diretório local do operador: usar uma pasta de backup protegida, fora do repositório, e guardar junto ao snapshot. Conferir o retorno `COPY N`, a contagem esperada e a leitura do CSV; se a exportação falhar ou estiver incompleta, não executar o rollback.

```sql
\copy (SELECT * FROM public.mimo_omie_envios ORDER BY pedido_id) TO 'mimo_omie_envios-pre-rollback.csv' WITH (FORMAT csv, HEADER true, ENCODING 'UTF8')
```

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

## Validação local da atualização de 28/11

- `bun install --frozen-lockfile` com lock canônico, sem alteração de dependências.
- `bun run test:regression -- --reporter=json --outputFile=<arquivo-local>` executado tanto na release quanto em uma worktree limpa da base `ac06add`.
- Release: **1.992 passaram, 4 falharam, 2 ignorados** em 222 arquivos. Base: **1.972 passaram, 5 falharam, 2 ignorados** em 217 arquivos, além de falha de carregamento do teste do painel por mock incompleto de `@tanstack/react-start`. A release adapta os mocks ao painel de vendas preservado. Nenhuma falha nova por arquivo/nome do teste.
- Os **300 testes de 27 arquivos** de Omie, pedidos, Tira-pedido e representantes passaram. Incluem os **27 testes do pacote anterior**: painel (8), envio (5), autorização/reconciliação (9), banco de envio (1), journal/hashes (3), rollback (1).
- #86: 44 testes de representantes/Omie passaram; #95: 8 testes de responsável próprio passaram. Os arquivos de domínio desses recursos não foram alterados.
- As quatro falhas comuns são duas asserções de texto/região em `mimo-brindes-envio-separado.test.tsx`, uma asserção de texto em `mimo-frete-interface.test.tsx` e o enum `lider_marketing` ausente no fixture de `mimo-feedbacks-db.test.ts`. São anteriores à atualização e ficaram fora do escopo.
- A quinta falha da base, em `mimo-pedidos-painel.test.ts`, não ocorre na release porque o pacote já corrigia a expectativa de acesso para `lider_marketing`; nenhuma permissão foi ampliada.
- `bunx tsc --noEmit`: passou. O teste novo recusa `faturado` no endpoint genérico sem leitura/escrita de banco; a interface mantém envio/entrega após um estado previamente reconciliado.
- `bun run build`: passou, código de saída nativo 0; avisos de `inputValidator`, diretivas `use client`, chunks e configuração Wrangler não bloquearam a geração. `git diff --check ac06add` acusa o CRLF preexistente de `mimo-tira-interface.test.tsx`; a conferência compatível com esse arquivo, `git -c core.whitespace=cr-at-eol diff --check ac06add`, passou. A alteração automática de `routeTree.gen.ts` foi descartada somente nesta worktree.
- Conferência byte a byte: 0000–0068 iguais à base; 0069/0070 iguais ao pacote `46fa0d3`, hashes fixos e LF. Testes cobrem cadeia de snapshots, atomicidade e rollback local em PGlite.
- Busca em código de produção sem `FaturarPedidoVenda`, `ValidarPedidoVenda` ou botão local “Faturar”. Nenhum navegador, banco externo ou Omie real foi utilizado.

## Aprovações ainda necessárias do CEO

1. Autorizar backup e janela de mudança.
2. Autorizar aplicação das duas migrações em produção.
3. Autorizar merge/push em `main` e deploy Lovable do commit final aprovado, condicionado a `latest_commit_sha` idêntico.
4. Autorizar alteração de `MIMO_OMIE_ENVIO_PEDIDO` para `ativo`.
5. Escolher/autorizar o pedido piloto e as pessoas responsáveis.
6. Autorizar rollback destrutivo de banco, caso venha a ser necessário; restauração do backup é preferível.

Sem esses OKs, parar antes de backup, migração, deploy, alteração de configuração ou chamada real ao Omie.
