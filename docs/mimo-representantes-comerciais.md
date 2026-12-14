# Representantes comerciais MiMo — desempenho e comissão

Pedido do cliente: “Gestão Representantes Comerciais: acompanhamento de performance por representante (faturamento, clientes da carteira e % de comissão)”.

Página `/mimo/representantes-comerciais` (menu **Representantes comerciais**), separada da lista de candidatos de `/mimo/representantes` (formulário público), que continua igual.

## Decisões

- Representantes são **pessoas externas, sem login**. Não viram membros do painel.
- Comissão é um **percentual fixo por representante**, guardado em pontos-base inteiros (`comissao_bps`, 1% = 100; 3,5% = 350; 5% = 500).
- Território por **UF**. Uma UF pode ter um **principal** e secundários; um representante pode cobrir várias UFs.
- **Regra de atribuição** (definida pela liderança técnica):
  1. Cada cliente (unidade da carteira) recebe automaticamente o **principal ativo** da sua UF.
  2. A gestão pode **atribuir manualmente** outro representante a um cliente; a atribuição manual vence a regra da UF, exige motivo e fica no histórico. Voltar ao automático também é auditado.
  3. Secundários e representantes inativos não recebem clientes automaticamente (só por atribuição manual; inativos não podem ser escolhidos em novas atribuições).
  4. Cliente sem UF, ou cuja UF não tem principal ativo, aparece em **Sem representante**.
- Na planilha de origem, PR e SC têm dois representantes cada: a linha com `CONTAR UF = 1` é o principal, a com `0` é o secundário.

## Acesso

Somente **administrador** e **gestor** (comissão e faturamento são dados de gestão). A regra é repetida no menu (`PAGINAS_POR_PAPEL`), em cada função de servidor (`exigirMimo` + papel), na RLS de leitura das tabelas e dentro de cada RPC de escrita.

## Banco

`docs/migracoes-preparadas/mimo-representantes-comerciais.sql` (somente ASCII; fora do journal do Drizzle). Aplicada em produção após a entrega do PR #82; o faturamento pelo Omie **não** exige nova migração (nada do Omie é gravado no banco).

- `mimo_rep_comerciais`: nome, chave normalizada (única por empresa), ativo, `comissao_bps`, telefone/e-mail/observações opcionais, `versao` otimista, autor/data.
- `mimo_rep_comerciais_territorios`: (empresa, UF, representante), `principal`, região/estado da planilha. Índice único parcial garante **no máximo um principal por UF**.
- `mimo_rep_comerciais_clientes`: atribuição manual por unidade da carteira (`representante_id` nulo = automático), motivo e `versao`.
- `mimo_rep_comerciais_historico`: append-only (gatilhos bloqueiam UPDATE/DELETE/TRUNCATE), registra antes/depois e ator de cada alteração e de cada importação.
- Leitura: RLS somente para administrador/gestor da empresa. Navegador não tem INSERT/UPDATE/DELETE.
- Escrita somente por RPCs `SECURITY DEFINER` que conferem empresa MiMo ativa e papel de gestão do chamador, travam o vínculo e serializam escritas da empresa (`pg_advisory_xact_lock`):
  - `mimo_rep_comercial_salvar` — cria/edita com versão otimista e substitui as UFs do representante; recusa nome duplicado e segundo principal na mesma UF.
  - `mimo_rep_comerciais_importar` — importação idempotente (abaixo).
  - `mimo_rep_comercial_cliente` — atribuição manual com motivo, versão otimista e representante ativo.

## Importação da planilha

Colunas: `REGIÃO | ESTADO | UF | REPRESENTANTE(S) | COMISSÕES % | CONTAR UF` (uma linha por representante e UF). Aceita `.xlsx` (lido no navegador com `read-excel-file`; usa a primeira aba que tenha o cabeçalho), `.csv` ou linhas coladas do Excel.

- Comissão: número menor que 1 é fração (0,035 → 3,5%); de 1 a 100 é percentual; `%` explícito é percentual. Valores que não cabem exatamente em pontos-base são recusados (sem arredondar).
- Pré-visualização obrigatória com erros (UF inválida, comissão inválida, mesmo representante com comissões diferentes, dois principais na UF, UF com vários representantes sem `CONTAR UF`) e avisos (UF sem representante, UF sem principal). Com erro, o botão de importar fica bloqueado.
- **Idempotente**: representante reconhecido pela chave do nome (sem acento/caixa/espaços extras); cria se não existir ou atualiza só a comissão. Para cada UF do arquivo, o conjunto de representantes passa a ser exatamente o da planilha; UFs ausentes do arquivo, situação ativo/inativo, contatos e atribuições manuais não mudam. Reimportar o mesmo conteúdo não altera dados (só registra a tentativa no histórico, com hash SHA-256 do conteúdo normalizado).
- A planilha real **não** está no repositório; os testes usam somente dados sintéticos.

## Desempenho

Filtro de período (padrão: mês atual até hoje; máximo 1 ano), datas comerciais `AAAA-MM-DD`. O período só é aplicado ao clicar em **Consultar** (evita uma consulta ao Omie a cada dígito da data).

A aba tem duas fontes de faturamento, escolhidas por um seletor:

1. **Omie (notas fiscais)** — padrão e fonte oficial dos números de destaque (faturamento, comissões, notas). O faturamento real da MiMo é emitido no Omie; os pedidos do painel cobrem só uma fração (em 2026, 2 pedidos faturados).
2. **Pedidos do painel** — visão secundária mantida para conferência, com a regra anterior (abaixo).

“Clientes na carteira” é igual nas duas fontes: unidades da carteira atribuídas (todas, independentemente do período), com quantas são manuais.

### Faturamento pelo Omie

Consulta ao vivo, **somente leitura**, pela mesma porta `chamarOmie` e lista `CHAMADAS_PERMITIDAS` do painel de inadimplência (`src/lib/mimo-inadimplencia.server.ts`; credenciais `OMIE_APP_KEY`, `OMIE_APP_SECRET`, `MIMO_OMIE_EMPRESA_ID`). Foram acrescentadas à lista apenas duas consultas:

| Endpoint | Chamada | Uso |
| --- | --- | --- |
| `produtos/nfconsultar/` | `ListarNF` | NF-e do período: `dEmiInicial`/`dEmiFinal` (dd/mm/aaaa), `tpNF: "1"` (saída), `filtrar_por_status: "N"` (não canceladas), `cApenasResumo: "S"` (sem itens), `registros_por_pagina: 100` (máximo da API) |
| `geral/clientes/` | `ListarClientes` | UF (`estado`) e `cnpj_cpf` dos clientes das notas, em lotes de 50 códigos (`clientesPorCodigo`) |
| `geral/clientes/` | `ConsultarCliente` (já permitida) | Somente para clientes que o lote não devolveu, até 100 por consulta |

Por que `ListarNF` e não `ListarPedidos`: a nota fiscal traz numa única resposta a **data de emissão** (`ide.dEmi`), o **valor total** (`total.ICMSTot.vNF`), o **cliente** (`nfDestInt.nCodCli` e `cnpj_cpf`) e a **situação fiscal** (`ide.dCan`, `ide.cDeneg`, `ide.dInut`, `ide.finNFe`, `ide.tpNF`). O pedido de venda não tem data nem situação fiscal confiáveis do faturamento (um pedido pode ser faturado parcialmente, devolvido ou ter a nota cancelada depois).

**Entra no faturamento** cada NF-e (`compl.nIdNF` sem repetição) que seja:

- de **saída** (`tpNF = 1`), de **finalidade normal** (`finNFe = 1`), não homologação (`tpAmb ≠ 2`);
- **não cancelada** (`dCan` vazio), **não denegada** (`cDeneg ≠ S`), **não inutilizada** (`dInut` vazio);
- com **emissão** (`dEmi`, data do Omie no horário de Brasília/São Paulo) dentro do período.

Valor = `vNF` (valor total da nota, incluindo frete, IPI/ST e descontos como destacados na nota), convertido para **centavos inteiros**. **Não entram**: notas de devolução (`finNFe = 4`), complementares (`2`) e de ajuste (`3`), notas de entrada; a página mostra quantas notas e quanto ficou fora por motivo. **Devoluções recebidas de clientes não são abatidas** (faturamento bruto emitido). Notas sem os campos obrigatórios são ignoradas com aviso (nunca completadas); se todas vierem assim, nada é calculado.

**Atribuição de cada nota** (pelo cliente do Omie):

1. **Atribuição manual vence**: se o CNPJ/CPF do destinatário da nota (ou do cadastro do cliente no Omie), só dígitos, for igual ao `cnpj` de uma unidade da carteira **com atribuição manual**, a nota vai para esse representante. CNPJ com 12–13 dígitos é completado com zeros à esquerda; outros tamanhos não casam. Se o mesmo documento estiver em unidades com representantes manuais **diferentes**, a nota vai para Sem representante (“atribuições manuais diferentes”), sem dividir.
2. Senão, **UF do cadastro do cliente no Omie** (`estado`) → **principal ativo** dessa UF (secundários e inativos não recebem automaticamente).
3. Senão, **Sem representante** com motivo: cliente sem UF válida (vazia ou `EX`), UF sem principal ativo, ou cliente do Omie que não pôde ser consultado (aviso na página).

A UF da unidade da carteira **não** é usada para notas do Omie: vale o cadastro do Omie. Clientes cujo documento já casou com uma atribuição manual não são consultados (economiza chamadas).

**Números**: faturamento por representante = soma das notas; **clientes Omie faturados** = códigos de cliente distintos com nota no período; **comissão** = total do período × `comissao_bps` / 10000, uma vez por representante, em BigInt, meio centavo para cima (mesma função `calcularComissaoCentavos`).

**Limites e estados honestos**:

- Credenciais ausentes ou de outra empresa → mensagem “Integração Omie indisponível”, sem números.
- Mais de 5.000 notas no período (50 páginas × 100) → erro pedindo período menor; nada é calculado com dados parciais. Lista que muda durante a leitura → erro pedindo nova consulta.
- Pausa de 400 ms entre chamadas; tempo total máximo de 110 s; limite de consumo do Omie (“consumo redundante/indevido”, HTTP 429) e credenciais recusadas viram mensagens claras.
- Resultado guardado no navegador por 5 minutos (mesmo período não reconsulta o Omie, exceto ao clicar em Consultar).
- Exportação CSV própria (`representantes-omie-…csv`) com a coluna Fonte, Sem representante e Total.

### Faturamento pelos pedidos do painel (visão secundária)

- **Faturamento**: soma de `total` (centavos inteiros) dos pedidos da visão canônica segura `mimo_tira_pedidos_seguros` com estado **faturado/enviado/entregue** e **data de faturamento** (`documento.pagamento.faturadoEm`) dentro do período. Pedidos sem data de faturamento registrada não entram. São valores atuais do pedido, não recebimentos.
- Ligação pedido → cliente: o lead do pedido vinculado à unidade pela negociação da carteira (`mimo_carteira_negociacoes`). Nenhum valor é copiado para `mimo_leads`.
- Pedido cujas unidades vinculadas pertencem a **representantes diferentes** não é dividido nem duplicado: vai para Sem representante (“unidades de representantes diferentes”). Também vão para lá pedidos sem unidade da carteira e pedidos de unidades sem representante. A página mostra os motivos.
- **Clientes**: unidades da carteira atribuídas (todas, independentemente do período), com quantas são manuais; **clientes faturados**: unidades com pedido faturado no período.
- **Comissão** = faturamento do período × `comissao_bps` / 10000, calculada uma vez sobre o total do representante, em BigInt, arredondando meio centavo para cima. Sem ponto flutuante.
- Exportação CSV (`;`, BOM UTF-8) com proteção contra fórmulas igual à exportação de candidatos; inclui linhas Sem representante e Total.
- Limite de leitura: 20 mil registros por fonte; acima disso a consulta é recusada pedindo período menor.

## Clientes e comissões

Aba no modelo da planilha **“Gestão Executiva | Representantes”** (feedback de dez/2026): **uma linha por NF-e de venda do Omie feita por representante**, com as colunas Representante, Data Faturamento, Data Carregamento, Nº NF, Cliente, Valor TT Produtos, Prazo, Data/Vencimento, Devolução, % Comissão, Comissão, Data Pgto Comissão, Status Comissão, Data Entrega e Status Entrega. Dentro da linha, **uma sublinha por parcela** com vencimento, comissão, data de pagamento e status. Lógica pura em `src/lib/mimo-representantes-comissoes-nf.ts`; leitura do Omie em `mimo-representantes-comissoes-nf.server.ts`.

### Representante da NF

Vem do **vendedor do pedido no Omie** (`informacoes_adicionais.codVend`), não da UF: é o que o Omie registra na venda e casou exatamente com as NFs da planilha. O nome no Omie nem sempre é o do representante (ex.: a empresa do representante cadastrada como vendedor), por isso o vínculo **vendedor do Omie → representante** é explícito, no quadro “Vendedores do Omie → representantes” da própria aba (tabela `mimo_rep_comerciais_vendedores_omie`). Vendedores internos (televendas) ficam sem vínculo e suas NFs não entram; NFs sem vendedor no pedido também não.

### Colunas

| Coluna | Fonte |
| --- | --- |
| Data Faturamento, Nº NF, Cliente | NF (`ListarNF`): `dEmi`, `nNF`, `cRazao` |
| Valor TT Produtos | NF: `vProd − vDesc` (sem frete, IPI ou ST) — confere com a planilha (NF com frete e NF com desconto) |
| Prazo, Data/Vencimento | Contas a receber (`ListarContasReceber`) da NF, pela chave da NF-e (sem chave: pedido + número da NF). Prazo = dias da emissão até cada parcela (“30/45/60”). Títulos cancelados só contam se a NF não tiver nenhum outro título |
| Devolução | Pedido do Omie marcado como devolvido (`devolvido`/`devolvido_parcial`) + **valor lançado no painel** (o Omie não liga a NF de devolução à NF original) |
| % Comissão | Cadastro do representante |
| Comissão | (Valor TT Produtos − devolução lançada) × %, em centavos, meio centavo para cima, calculada uma vez na NF e **dividida pelas parcelas na proporção do valor de cada título** (a soma das partes é sempre a comissão da NF) |
| Data Pgto Comissão | **Dia 10 do mês seguinte ao vencimento de cada parcela** (ou a data em que aquela parte foi paga, se lançada) |
| Data Carregamento | Lançada no painel; sem lançamento, data de saída da NF (`dSaiEnt`) |
| Data / Status Entrega | Lançada no painel (o Omie não registra entrega). Pedido na etapa 70 do Omie aparece como “Em entrega” |

### Status da comissão

Regra (feedback “Regra pagamento Representante Comercial”, 10/12/2026): com a venda parcelada ou em parcela única, a comissão é paga **sempre no dia 10 do mês subsequente ao vencimento de cada parcela**. Antes, a NF parcelada esperava o último vencimento. As condições anteriores continuam, agora por parcela: entrega realizada integralmente, **aquela parcela** recebida (não mais o valor total da NF) e devolução resolvida.

Parcela = um vencimento da NF no Omie (títulos com o mesmo vencimento contam como uma). O status é de cada parcela:

- **Paga**: data de pagamento da comissão lançada.
- **Programada**: o dia 10 ainda não chegou (as pendências aparecem abaixo do status).
- **A pagar**: chegou o dia 10 e não há pendência.
- **Retida**: chegou o dia 10 e falta algo: entrega não confirmada; aquela parcela em aberto; comissão já paga de um vencimento que não existe mais no Omie (título refeito; evita pagar duas vezes); título cancelado no Omie sem confirmação de recebimento; devolução marcada no Omie sem valor lançado; sem título.
- **Sem vencimento**: a NF ainda não tem título a receber no Omie.

“Recebido” = título da parcela `RECEBIDO`/`LIQUIDADO` no Omie, **ou** recebimento confirmado no painel. Atenção: na MiMo muitos títulos aparecem como **CANCELADO** no Omie antes do vencimento (dez/2026: 707 de 932), então o painel não trata cancelado como recebido; a gestão confirma no lançamento da NF.

### Lançamentos por NF

Botão **Lançar** em cada linha (administrador/gestor): data de carregamento, data de entrega, valor devolvido, observação e, **por parcela**, recebimento confirmado e data em que a comissão foi paga. Tabela `mimo_rep_comissoes_nf` (chave = `nIdNF` do Omie), escrita só pelo RPC `mimo_rep_comissao_nf_salvar` (versão otimista, histórico append-only em `mimo_rep_comerciais_historico`, entidade `comissao_nf`).

O que é por parcela fica na coluna `parcelas` (`{"AAAA-MM-DD do vencimento": {"recebida", "paga_em"}}`), da migração `docs/migracoes-preparadas/mimo-representantes-comissoes-parcelas.sql`. Enquanto ela não é aplicada, datas e valores já saem por parcela, mas recebimento e pagamento valem para a NF inteira (`recebimento_confirmado`, `comissao_paga_em`) e a aba avisa. Lançamentos antigos da NF inteira continuam valendo para todas as parcelas e passam para elas ao salvar.

Migração: `docs/migracoes-preparadas/mimo-representantes-comissoes-nf.sql` (depois de `mimo-representantes-comerciais.sql`). Antes de aplicada, a aba avisa e não mostra NFs (não há vínculos).

### Consulta

Período pela data de faturamento (padrão: do 1º dia de 5 meses atrás até hoje; máximo 1 ano). A aba consulta o Omie ao abrir e depois só em **Consultar** (resultado guardado 5 minutos). Chamadas, todas de leitura e da lista permitida: `ListarNF` (resumo), `ListarPedidos` (resumo, por data de faturamento), `ListarContasReceber` e `ListarVendedores`. Lançar ou vincular não reconsulta o Omie. Indicadores (valor, comissão total, a pagar, retida, programada, paga), agenda dos próximos dias 10, filtros (representante, status, vencimento, data de pagamento, busca por cliente/NF/CNPJ) e CSV com as colunas da planilha. Status, vencimento e data de pagamento filtram **parcelas**: o total do filtro é o que se paga naquela data. O CSV tem uma linha por parcela (coluna “Parcela”); valor dos produtos e devolução saem só na primeira linha de cada NF, para não somar em dobro.

## Testes

`node node_modules/vitest/vitest.mjs run --config vitest.representantes.config.ts --configLoader runner`

- `src/lib/mimo-representantes-comerciais.test.ts`: comissão em pontos-base, arredondamento, planilha (PR/SC com principal/secundário, erros e avisos, texto colado/CSV), atribuição (principal, manual, secundário, inativo, sem UF), desempenho e Sem representante, CSV, período e acesso por papel.
- `src/lib/mimo-representantes-comerciais-db.test.ts`: SQL preparado executado em PGlite — papéis, empresa, reimportação idempotente, troca de principal auditada, recusa de dois principais, versão otimista, atribuição manual com motivo, RLS e histórico imutável.
- `src/lib/mimo-representantes-omie.test.ts`: regras de inclusão de notas (canceladas, denegadas, inutilizadas, entrada, devolução, complementar/ajuste, homologação, fora do período, duplicadas, inválidas), centavos, CNPJ/CPF, atribuição (manual por documento vence UF, divergentes, sem UF, UF sem principal, não consultado), comissão sobre o total e CSV.
- `src/lib/mimo-representantes-omie.server.test.ts`: `fetch` simulado (o Omie real nunca é chamado) — paginação e filtros do `ListarNF`, só chamadas da lista, lote de clientes e consulta individual, limite de notas, lista que muda, credenciais recusadas, limite de consumo, prazo total.
- `src/lib/mimo-representantes-omie.functions.test.ts`: papel revalidado antes de qualquer consulta, indisponibilidade honesta, CNPJ só das unidades manuais da empresa, período validado.
- `src/lib/mimo-representantes-comissoes-nf.test.ts`: produtos − desconto (sem frete), pedidos, títulos, vendedores, prazo/vencimentos, dia 10 do mês seguinte, status (programada, a pagar, retida, paga, sem vencimento), títulos cancelados, devolução, filtros, totais, agenda e CSV.
- `src/lib/mimo-representantes-comissoes-nf-db.test.ts`: SQL em PGlite — papéis, vínculo de vendedor (inativo recusado, histórico), lançamento com versão otimista, datas e RLS.
- `src/lib/mimo-representantes-comissoes-nf.server.test.ts`: `fetch` simulado — só chamadas permitidas, filtros de período, títulos e pedidos só das NFs do período.
- `src/components/mimo-representantes-comerciais-page.test.tsx`: Omie como fonte padrão (notas, exclusões, avisos), indisponível sem números, erro, Consultar, troca para pedidos do painel, importação colada, bloqueio com erros, atribuição manual e cadastro.

## Para liberar

1. Conferir no servidor as variáveis `OMIE_APP_KEY`, `OMIE_APP_SECRET` e `MIMO_OMIE_EMPRESA_ID` (as mesmas da inadimplência).
2. Abrir **Desempenho** com um mês fechado e comparar o total com o relatório de NF-e emitidas do Omie no mesmo período (mesmos filtros: saída, finalidade normal, autorizadas).
3. Conferir “Sem representante”: clientes do Omie sem UF e documentos de unidades manuais. Se a carteira não tiver o CNPJ de uma unidade com atribuição manual, a nota segue a UF do Omie.
4. Confirmar com a MiMo se a comissão deve incidir sobre `vNF` (total da nota) ou só sobre produtos; e se devoluções devem ser abatidas. Hoje: `vNF`, sem abater devoluções.
