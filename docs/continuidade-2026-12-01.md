# Continuidade — painel MiMo (01/12/2026)

Contexto para retomar o trabalho em outra máquina. Este repositório é público: aqui só há estado
técnico. Dados de clientes, números do negócio e anotações pessoais ficaram fora de propósito.

## Como retomar

1. `git clone https://github.com/Cursedyy/zapscout` (ou `git pull` em `main`) e `bun install`.
2. Abra o Claude Code na pasta do repositório e peça: "leia `docs/continuidade-2026-12-01.md` e
   continue de onde parou".
3. O primeiro passo pendente é o item 1 de "O que falta", que depende de uma ação manual no banco.

## Onde paramos

A tarefa era conferir seis feedbacks da página de feedbacks do painel, dizer quais já podiam ser
marcados como concluídos e fazer os que faltavam.

| Feedback | Situação | Onde está |
|---|---|---|
| RELATÓRIO (líquido por nota) | Pronto e conferido em produção | Relatórios Omie > "Líquido por NF" |
| RESUMO de PEDIDOS | Pronto e conferido em produção | Relatórios Omie > "Separar estoque" |
| Representantes – Faturamento x Cliente | Mesclado (#157); falta conferir em produção | Representantes comerciais > "Faturamento x Cliente" |
| Gestão de Estoque | Mesclado (#159); nunca rodou contra o Omie real | Relatórios Omie > "Gestão de estoque" |
| Prospecção franquias homologadas | Mesclado (#160) e publicado; **migração 0073 ainda não aplicada** | Carteira > "Prospecção em massa" |
| FATURAMENTO DE NOTAS (CFOP) | Mesclado (#161), publicado e migração 0074 aplicada; falta o teste | `/mimo/omie` > "Alteração real · um pedido de teste" |

Também saiu nesta rodada, fora da lista: busca única de cliente/lead no Tira-pedido (#158) e a
correção do nome da empresa do lead quando vem só emoji (#156, migração 0072 já aplicada).

Conferido em produção no fim do dia 01/12/2026:

- `/mimo/omie` mostra o bloco do pedido de teste com "Nenhum pedido de teste autorizado" (0074 ativa).
- Carteira > "Prospecção em massa" mostra "Falta aplicar a migração 0073". A consulta
  `to_regclass('public.mimo_prospeccao_campanhas')` devolveu `null`: a 0073 não entrou no banco.

## O que falta

1. **Aplicar a migração 0073** (ação do dono do projeto, no SQL Editor do Supabase): copiar todo o
   conteúdo de `drizzle/migrations/0073_mimo_prospeccao_carteira.sql`. Pode ser rodada de novo sem
   problema. O editor avisa sobre "operação destrutiva" por causa de `DROP POLICY`/`REVOKE`; as
   tabelas são novas. Conferência:

   ```sql
   NOTIFY pgrst, 'reload schema';
   SELECT to_regclass('public.mimo_prospeccao_campanhas') AS campanhas,
          to_regclass('public.mimo_prospeccao_envios') AS envios;
   ```

   Se der erro ao aplicar, a mensagem do erro é o ponto de partida.
2. **Prospecção**: conectar um segundo número em WhatsApp > Números comerciais com finalidade
   "Entrada" (o número do agente de atendimento é recusado de propósito). Criar uma campanha
   pequena, filtrada, e clicar em "Iniciar envio". Conferir o primeiro envio na lista "Ver envios".
3. **CFOP**: escolher com a contabilidade um pedido não faturado; um administrador informa o
   código interno do pedido (o `codigo_pedido` da API, não o número exibido) e digita AUTORIZO;
   depois consultar o pedido, gerar a prévia e "Aplicar no OMIE". O painel relê o pedido e lista o
   que mudou além do CFOP. O comportamento real do Omie só será conhecido nesse teste.
4. **Conferir em produção** as telas de Faturamento x Cliente e Gestão de estoque (os números da
   Gestão de estoque nunca foram comparados com o Omie).
5. Marcar os feedbacks como concluídos no painel à medida que cada um for conferido.

## Decisões já tomadas (não reabrir)

- Prospecção em massa: envio automático por um número de WhatsApp separado do agente, com limite
  diário. Não usar o número do agente.
- CFOP: alteração real testada em um único pedido. **Liberar para os demais pedidos é uma entrega
  nova e só depois do OK do dono do projeto e da contabilidade.** A trava está no banco
  (`mimo_omie_escrita_teste`): depois de uma alteração que chegou ao Omie, nada mais é enviado.

## Como este projeto é trabalhado

Combinados registrados nesta sessão. Ao retomar em outra máquina, confirme com o dono do projeto
antes de tratá-los como permanentes.

- Respostas em português.
- PRs do zapscout: abrir, mesclar com squash (`gh pr merge N --repo Cursedyy/zapscout --squash`)
  e sempre dizer o que foi mesclado.
- Migrações em `drizzle/migrations` **não** são aplicadas pelo publish. Quem aplica é o dono do
  projeto, à mão: entregar o SQL completo no chat e em arquivo. O mesmo vale para publicar no
  Lovable: não publicar por conta própria.
- Se houver outra sessão trabalhando no checkout principal, usar `git worktree` e não trocar o
  branch dela.
- Repositório público: só dados sintéticos em testes e documentos (ver `AGENTS.md`).

## Notas técnicas que economizam tempo

- Typecheck: `./node_modules/.bin/tsc --noEmit --pretty false` (`npx tsc` não funciona aqui).
  Erros que já existiam e não são desta rodada: `mimo-dashboard-page.tsx`,
  `mimo-mercado.functions.ts`, `mimo-omie.server.test.ts`.
- Testes: `npx vitest run <caminhos>`. Suíte do Omie:
  `npx vitest run --config vitest.mimo-omie.config.ts --configLoader runner`.
  Testes de tela usam `// @vitest-environment happy-dom`; regras de banco são testadas com PGlite
  carregando o próprio arquivo da migração.
- No Windows (Git Bash), heredoc perde barras invertidas duplas: arquivos com regex devem ser
  escritos por ferramenta de edição, não por heredoc. Muitos arquivos são CRLF; o lint acusa
  centenas de erros `prettier` de fim de linha que já existiam.
- Omie: leitura passa por `chamarOmie` (`src/lib/mimo-inadimplencia.server.ts`) com lista de
  chamadas permitidas. A única escrita é `alterarPedidoOmie` (`src/lib/mimo-omie.server.ts`).

## Onde está cada coisa desta rodada

**Prospecção em massa (#160)**

- `drizzle/migrations/0073_mimo_prospeccao_carteira.sql` — fila, limite diário por número, horário
  comercial, um envio por telefone, quem já é lead fica fora.
- `src/lib/mimo-prospeccao.ts` — lista de contatos e texto da mensagem (`{nome}`, `{unidade}`,
  `{Olá|Oi}`).
- `src/lib/mimo-prospeccao-worker.server.ts` — um envio por execução; roda dentro do hook
  `src/routes/api/public/hooks/process-mimo-recuperacao.ts` (cron de 5 minutos, sem job novo).
- `src/lib/mimo-prospeccao-remetente.server.ts` — recusa o número do agente e números pessoais.
- `src/lib/mimo-prospeccao.functions.ts`, `src/components/mimo-prospeccao-aba.tsx`.
- Resposta do contato vira lead sozinha quando o número tem finalidade "Entrada"
  (`mimo_receber_whatsapp_comercial`).

**CFOP em um pedido de teste (#161)**

- `drizzle/migrations/0074_mimo_omie_cfop_pedido_teste.sql` — auditoria da simulação + trava do
  teste.
- `src/lib/mimo-omie-escrita.ts` — corpo do `AlterarPedidoVenda` e comparação antes/depois.
- `src/lib/mimo-omie.functions.ts` — `autorizarTesteCfopMimo`, `aplicarCfopTesteMimo`.
- `docs/mimo-omie-cfop.md` — contrato conferido na documentação oficial e o que não foi validado.

**Demais**

- Estoque (#159): `src/lib/mimo-estoque.ts`, `src/lib/mimo-estoque.server.ts`,
  `src/components/mimo-estoque-aba.tsx`.
- Faturamento x Cliente (#157): `src/lib/mimo-representantes-omie.ts`,
  `src/components/mimo-representantes-comerciais-page.tsx`.
- Tira-pedido (#158): `src/lib/mimo-tira-clientes.ts`, `src/components/mimo-cliente-picker.tsx`.

## Riscos conhecidos

- A alteração de CFOP foi testada só com dados sintéticos. Se o Omie recusar algum campo, nada é
  gravado e o motivo aparece na tela; a correção é ajustar `payloadAlteracaoCfop`.
- Envio em massa pelo WhatsApp sempre tem risco de bloqueio do número. Por isso o número é
  separado, o limite padrão é 40 por dia e nada é reenviado automaticamente.
- A Gestão de estoque usa por padrão o custo médio do Omie; o valor de venda vem da Árvore
  Comercial (canal Venda Direta). Itens sem correspondência aparecem como "Insumo/outros".
