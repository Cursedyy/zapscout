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
| Receita bruta | Faturamento exclusivo da unidade, por competência | Entrada mensal; fonte contábil ainda a confirmar com Financeiro | Não usar receita operacional automaticamente |
| Descontos e devoluções | Deduções da receita bruta | Orçado por percentual; realizado em R$ | Ausência permanece pendente |
| Tributos de venda | ICMS, PIS, COFINS, ST/DIFAL/FCP, IPI/outros, CBS/IBS | Valor apurado em R$ prevalece sobre taxa efetiva mensal; taxa usada somente se informada | Nenhuma taxa é presumida; zero deve ser explícito |
| Receita líquida | Receita bruta menos descontos, devoluções e tributos de venda | Derivada | Depende de todas as deduções conhecidas |
| CMV orçado | Receita bruta × (1 − margem antes das deduções) | Parâmetro mensal editável; não confundir com margem bruta final | Sem parâmetro, CMV orçado pendente |
| CMV e cartão realizados | Valores próprios da unidade | Entradas financeiras, sem custo inventado dos pedidos | Não preencher automaticamente |
| Lucro bruto | Receita líquida − CMV − taxas de cartão | Derivado | Sem despesa conhecida, não completar com zero |
| Contribuição | Lucro bruto − fretes − comissões − bonificações − inadimplência − outras variáveis | Orçado por percentuais; realizado em R$ | Fonte mensal pendente de definição |
| EBITDA gerencial ajustado | Contribuição − brindes − captação − salários − consultorias − sistemas − rateios − outras fixas − antecipação | Modelo específico da planilha | Rótulo mantém “gerencial ajustado”; não apresentar como EBITDA contábil padrão |
| EBIT | EBITDA ajustado − depreciação/amortização | Derivado | Ausência da depreciação não é zero |
| Antes de IRPJ/CSLL | EBIT + receitas financeiras | Derivado | Depende da receita financeira informada |
| Tributos do resultado | IRPJ, adicional de IRPJ e CSLL | Apurado prioritário sobre taxa efetiva × faturamento, conforme modelo | Sem inferência de legislação ou regime fiscal |
| Resultado líquido | Resultado antes dos tributos − IRPJ − adicional − CSLL | Derivado | Não chamar de validado pelo simples cálculo |
| Margens | Resultado correspondente / faturamento bruto | Mesma base em DRE, resumo e histórico | Denominador zero gera indefinido, não zero |
| Carga tributária | Soma dos nove tributos; taxa efetiva = soma / faturamento bruto | Derivada | Tributo faltante mantém soma pendente |
| Clientes únicos faturados | Contagem mensal informada | Fonte/identidade canônica ainda a confirmar | Não somar únicos diários para inventar únicos mensais |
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
| Capturados/qualificados/convertidos | Orçado, realizado, cobertura e delta | Preservar coorte existente até decisão explícita |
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

## Decisões encaminhadas ao coordenador

1. Fonte inicial dos realizados da DRE: proposta de preenchimento mensal pela gestão
   com dados e referência fornecidos pelo Financeiro, sem nova integração ERP.
2. Autoridade/evidência de validação e fechamento: proposta de versão imutável após
   confirmação autorizada, autoria/data/referência financeira, alteração posterior
   por nova revisão com motivo. Ainda não implementada como regra aprovada.
3. Coorte e taxas de leads: manter coorte atual, separar planejado/realizado; confirmar
   tratamento do delta inconsistente e futuras alterações de base temporal.
4. Fonte do consolidado: modelo visual agora disponível; falta confirmar o estado de
   fechamento/validação mensal, não o layout.

Até essas respostas, não há indicação automática de “validado”, importação de dados
reais, persistência financeira, RPC nova ou rota publicada. Foram preparados apenas
domínios de cálculo e componentes de apresentação puros, com testes sintéticos.

## Estado da implementação

- `mimo-televendas-dre.ts`: linhas e cálculos canônicos, pendências, tributos e precisão.
- `mimo-televendas-dre-visoes.tsx`: DRE, resumo executivo e histórico mensal sobre o
  mesmo cálculo; estados sem dados/incompletos/estimativas explícitos.
- `mimo-televendas-indicadores.ts`: comparação, ticket e taxas planejadas/realizadas,
  com consolidação mensal sem somar contagens únicas indevidamente.
- Testes locais cobrem cálculos, ausência/zero, estimativas/apurado, prejuízo,
  competência, taxas, duplicação de mês e transição das três visões.

O trabalho não está concluído: faltam integração com leituras autorizadas, edição e
rastreabilidade persistentes, definição da validação financeira, testes de permissão
nas camadas finais e revisão independente. SQL eventual ficará apenas preparado fora
do journal. O #80 não foi modificado por esta tarefa.
