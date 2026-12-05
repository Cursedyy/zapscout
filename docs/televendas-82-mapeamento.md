# #82 — mapeamento dos modelos de Tele Vendas

Leitura local em 05/12/2026. Este documento registra estrutura e fórmulas, sem valores
reais, metas, taxas privadas, clientes ou cópia das planilhas. Nenhum arquivo original
foi alterado ou importado no banco.

## Fontes confirmadas

| Arquivo fornecido | Estrutura lida | Papel no produto |
| --- | --- | --- |
| MiMo_Televendas_DRE_EBITDA.xlsx | DRE, Resumo e Histórico; pares meta/realizado por mês; sem vínculos externos | Demonstrativo financeiro por competência, resumo executivo e evolução mensal |
| Indicadores Dash - Tele Vendas.xlsx | Quadro diário, totais semanais e mensal; faturamento, clientes e ticket médio | Acompanhamento operacional, incluindo meta de clientes vendidos |
| Novo acompanhamento Lead's Dash - Tele Vendas.xlsx | Capturados, qualificados e convertidos; orçado/realizado, cobertura, delta e taxas | Acompanhamento de leads com bases separadas |
| Painel de Performance Consolidado - Tele Vendas.xlsx | Quadro mensal, faturamento/clientes/ticket/qualificados/convertidos/taxas; sem fórmulas | Modelo visual do consolidado mensal, localizado posteriormente pelo coordenador |

O quarto arquivo resolve a falta do modelo visual de consolidado. Como não contém
fórmulas, não resolve sozinho a origem dos números ou o processo de fechamento.

## DRE

O Histórico é a base de alimentação. O DRE escolhe o par de colunas do mês e o Resumo
referencia as mesmas linhas. Ano e mês são explícitos; nenhum período é inferido a
partir da data de um pedido. Custos e despesas de entrada são positivos.

| Indicador | Definição encontrada | Entrada/fonte e edição | Ausência e validação |
| --- | --- | --- | --- |
| Receita bruta | Faturamento exclusivo da unidade, por competência | Financeiro, preenchimento mensal confirmado pelo usuário | Não usar receita operacional automaticamente |
| Descontos e devoluções | Deduções da receita bruta | Orçado por percentual; realizado em R$ | Ausência permanece pendente |
| Tributos de venda | ICMS, PIS, COFINS, ST/DIFAL/FCP, IPI/outros, CBS/IBS | Valor apurado em R$ prevalece sobre taxa efetiva mensal; taxa usada somente se informada | Nenhuma taxa é presumida; zero deve ser explícito |
| Receita líquida | Receita bruta menos descontos, devoluções e tributos de venda | Derivada | Depende de todas as deduções conhecidas |
| CMV orçado | Receita bruta × (1 − margem antes das deduções) | Parâmetro mensal editável; não confundir com margem bruta final | Sem parâmetro, CMV orçado pendente |
| CMV e cartão realizados | Valores próprios da unidade | Entradas financeiras, sem custo inventado dos pedidos | Não preencher automaticamente |
| Lucro bruto | Receita líquida − CMV − taxas de cartão | Derivado | Sem despesa conhecida, não completar com zero |
| Contribuição | Lucro bruto − fretes − comissões − bonificações − inadimplência − outras variáveis | Orçado por percentuais; realizado em R$ | Financeiro, preenchimento mensal confirmado |
| EBITDA gerencial ajustado | Contribuição − brindes − captação − salários − consultorias − sistemas − rateios − outras fixas − antecipação | Modelo específico da planilha | Rótulo mantém “gerencial ajustado”; não apresentar como EBITDA contábil padrão |
| EBIT | EBITDA ajustado − depreciação/amortização | Derivado | Ausência da depreciação não é zero |
| Antes de IRPJ/CSLL | EBIT + receitas financeiras | Derivado | Depende da receita financeira informada |
| Tributos do resultado | IRPJ, adicional de IRPJ e CSLL | Apurado prioritário sobre taxa efetiva × faturamento, conforme modelo | Sem inferência de legislação ou regime fiscal |
| Resultado líquido | Resultado antes dos tributos − IRPJ − adicional − CSLL | Derivado | Não chamar de validado pelo simples cálculo |
| Margens | Resultado correspondente / faturamento bruto | Mesma base em DRE, resumo e histórico | Denominador zero gera indefinido, não zero |
| Carga tributária | Soma dos nove tributos; taxa efetiva = soma / faturamento bruto | Derivada | Tributo faltante mantém soma pendente |
| Clientes únicos faturados | Contagem mensal informada | Contagem mensal fornecida pelo Financeiro | Não somar únicos diários para inventar únicos mensais |
| Cobertura | Realizado / orçado | Derivada | Meta zero/ausente não produz percentual |
| Desvio | Realizado − orçado; margens em pontos percentuais | Derivado | Cobertura alta de custo/tributo não implica melhora |
| Análise vertical | Cada valor monetário / faturamento bruto; diferença em p.p. | Derivada | Preserva base bruta da planilha |

O modelo permite que SUM ignore células vazias e apresenta aviso de tributos
pendentes. A implementação evita interpretar desconhecido como zero: totais que
dependem de itens ausentes permanecem pendentes. Zero informado continua válido.
Essa distinção atende ao limite explícito do ticket.

Precisão: a convenção decimal fixa de 12 casas da Árvore Comercial é reutilizada.
Entradas monetárias aceitam até centavos; percentuais são frações decimais sem
valores padrão. Multiplicações/divisões usam BigInt; arredondamento monetário para
duas casas ocorre na apresentação, sem aritmética binária nos cálculos.

## Indicadores e leads

| Grupo | Definição do modelo | Regra de implementação independente |
| --- | --- | --- |
| Faturamento/clientes | Orçado, realizado, cobertura e delta por dia/semana/mês | Cada período recebe totais de sua fonte; não misturar origens |
| Ticket médio | Faturamento realizado / clientes realizados | Sem clientes ou sem faturamento, indefinido |
| Capturados/qualificados/convertidos | Orçado, realizado, cobertura e delta | Preservar coorte de entrada existente |
| Taxas da planilha de leads | Convertidos orçados/capturados orçados; qualificados orçados/capturados orçados; convertidos orçados/qualificados orçados | Identificar como planejadas; manter realizadas separadas, sem trocar silenciosamente o significado |
| Delta semanal de qualificados | A célula J10 referencia G10, diferindo das demais fórmulas H−G | Divergência registrada; cálculo canônico proposto é realizado−orçado, sem alterar original |
| Percentuais acumulados | Algumas células do modelo somam percentuais diários | Recalcular a razão pelos totais do período, nunca somar percentuais |
| Consolidado | Uma linha por competência com mesmos grupos | Não duplicar meses nem inferir meses ausentes; quadro visual não tem fórmulas próprias |

## Fontes existentes no código

- `mimo-vendas-mensais`: realizado manual/importado + pedidos por criação desde a
  data de corte já definida; evita somar novamente os pedidos dos meses importados.
- `mimo-vendas-canal`: pedidos do painel pertencem a Tele Vendas; canais externos
  têm fontes próprias. Rascunhos, cancelados e amostras seguem regras existentes.
- `mimo-dashboard`: coorte de leads que entraram no período; não misturar datas de
  entrada e datas de eventos sem decisão.
- `mimo-comercial-conversao.functions`: conversão canônica por primeira confirmação
  de pedido; deve ser reutilizada na integração, com a mesma política de acesso.

Essas fontes operacionais **não comprovam faturamento bruto contábil por competência**.
Não foram ligadas automaticamente à DRE. Nenhum valor foi escrito nos campos legados
`mimo_leads.valor_pedido` ou `conversao_em`.

## Decisões confirmadas em 05/12/2026

O usuário definiu “Financeiro, preenchimento mensal” para os realizados e “Gestão
com comprovação financeira” para a validação. Administrador/gestor preenche a DRE,
identifica a fonte e valida explicitamente a versão salva com nome do responsável
financeiro e referência da comprovação. Não há integração nova com ERP nem importação
dos arquivos reais. O nome e a referência são declarações da gestão; o sistema não
afirma ter realizado uma auditoria externa nem verifica o conteúdo de documentos.

Uma revisão de versão validada exige motivo, cria rascunho e conserva a versão
validada no histórico. Cada gravação tem autor, data e versão. A validação exige
entradas completas, inclusive zeros explícitos; não exige razões matematicamente
indefinidas em um mês zerado. Taxas tributárias informadas continuam identificadas
como estimativas mesmo quando a gestão valida a versão.

Coorte existente mantida; taxas planejadas e realizadas separadas. Delta é realizado
menos orçado. Nenhum indicador operacional é copiado para os realizados financeiros.

## Estado da implementação

- `mimo-televendas-dre.ts`: linhas e cálculos canônicos, pendências, tributos e precisão.
- `mimo-televendas-dre-visoes.tsx`: DRE, resumo executivo e histórico mensal sobre o
  mesmo cálculo; estados sem dados/incompletos/estimativas explícitos.
  O histórico compara somente as linhas do resumo executivo, não todas as linhas
  detalhadas de custos e tributos da planilha. Para esse detalhamento, selecionar a
  competência e abrir DRE. Cada coluna mensal conserva estado e versão salvos e
  identifica tributos estimados/pendentes separadamente no orçado e realizado,
  independentemente do mês selecionado. A validação pela gestão não remove a
  indicação de estimativa. Custos/despesas ausentes também geram aviso por mês.
- `mimo-televendas-indicadores.ts`: comparação, ticket e taxas planejadas/realizadas,
  com consolidação mensal sem somar contagens únicas indevidamente.
- `/mimo/televendas`, menu Gestão → Tele Vendas: edição por competência, validação,
  consulta de versões, três visões da DRE, indicadores por dia/semana/mês, metas
  explícitas e performance consolidada mensal. Administrador/gestor apenas.
- `mimo-televendas.server.ts`: acesso ativo da empresa MiMo em toda operação;
  leituras com cliente do usuário, RPC de escrita com ator obtido do middleware.
- `docs/migracoes-preparadas/mimo-televendas.sql`: tabelas isoladas por empresa,
  RLS, RPC exclusiva do serviço, bloqueios de associação/competência, versão
  otimista e histórico sem permissão de alteração/exclusão. **Não aplicada.**
- Indicadores operacionais: pedidos do painel por criação em São Paulo, excluindo
  rascunhos, cancelados e amostras. Clientes únicos por lead no período; pedido sem
  lead torna clientes/ticket indisponíveis. Leads usam entrada no período e primeira
  confirmação dentro da competência. Leituras paginadas exigem contagem completa.
- Validação preserva a fotografia operacional calculada no servidor. O navegador
  não envia essa fotografia. Consultas operacionais falhas não viram zeros e impedem
  validar; salvar a DRE manual continua possível. Histórico mensal da DRE exibe a
  versão corrente de cada competência, com rascunhos identificados; versões
  anteriores continuam acessíveis na competência correspondente.
- Testes sintéticos cobrem cálculo, ausência/zero, estimativas/apurado, prejuízo,
  competência, taxas, coorte, únicos, precisão, campos inválidos, papéis, ator,
  conflitos, SQL executável, RLS, escrita direta negada e revisão com histórico.

## Como verificar e ativação pendente

Após aplicar a estrutura em um ambiente de teste autorizado, abrir Gestão → Tele
Vendas com administrador/gestor. Selecionar uma competência, informar fonte e dados
sintéticos nos dois lados, salvar, informar responsável/referência e validar. Iniciar
revisão com motivo; a versão anterior deve continuar validada no seletor de versões.
Repetir com vendedor/marketing: nem a rota nem as funções/leitura de custos permitem
acesso. Sem a estrutura, a tela informa configuração pendente e não grava valores.

O SQL permanece fora do journal. Produção não foi alterada, nenhuma planilha real foi
importada e o PR aguarda revisão independente antes de integração ou publicação.
O #80 não foi modificado por esta tarefa.

O preflight posterior encontrou grants técnicos herdados incompatíveis com a escrita
exclusiva por RPC. O pacote preparado foi corrigido apenas nos quatro objetos novos:
ver [política de privilégios, ensaios e hash SQL](televendas-82-permissoes.md).
Essa correção exige nova revisão independente e revalidação operacional; não altera
os bloqueios de backup/executor/histórico compartilhado nem autoriza aplicação.

## Verificação local

Em 05/12/2026, no checkout exclusivo do #82: 32 testes passaram em sete arquivos
de Tele Vendas; TypeScript (`tsc --noEmit`), ESLint dos arquivos TS/TSX da entrega
e build de produção passaram. O teste SQL usa PGlite e dados sintéticos, incluindo
papel sem acesso, gestor de outra empresa, associação inativa, gravação direta
negada, conflito otimista e preservação da comprovação após revisão.

Não foi feito teste de gravação em banco remoto: a migração ainda precisa de revisão,
verificação de backup e aplicação pelo fluxo autorizado. Não há números reais
pré-carregados nem afirmação de validação pelo Financeiro dos dados do usuário.

Retrabalho da revisão independente: teste de interface com histórico de competência
validada estimada, competência apurada e rascunho pendente; alterna o mês selecionado
entre apurado, estimado e ausente e verifica que as sinalizações das colunas não
mudam. O teste usa o mesmo adaptador de histórico da rota, preservando estado/versão.
Nesta rodada, os 14 testes direcionados de visões/cálculo, TypeScript, ESLint dos
arquivos alterados e build de produção passaram no checkout do #82.
