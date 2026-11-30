# Árvore Comercial MiMo

Tela `/mimo/arvore-comercial`, exclusiva de administrador e gestor. É um estudo de preços independente do Tira-pedido: nenhuma tabela de pedidos, propostas ou preços operacionais é alterada.

## Modelo (versão 2)

Segue a planilha `Arvore_Comercial_MiMo_V1.xlsx`. Cada aba da planilha virou uma aba da tela:

| Aba da tela | Aba da planilha | O que faz |
| --- | --- | --- |
| Árvore | ARVORE COMERCIAL | Produto × canal: custo fábrica, preço MiMo, custos variáveis, margem R$ e %, preço ao consumidor e observação. Editável. |
| Parâmetros por canal | PARAMETROS CANAL | Impostos, FIDC, logística, comissão, RSNF e outros, em % do preço MiMo. Editável. |
| Direto × Indireto | FORMAÇÃO POR CANAL + COMPARATIVO D x I | Margem ou markup do varejo (direto), do distribuidor e do varejo (indireto); comparação até o consumidor. Editável. |
| Comparar canais | COMPARATIVO CANAIS | Dois cenários (canal + ajuste no preço MiMo + ajuste no consumidor). Simulação, não grava. |
| Matriz de preços | MATRIZ PREÇOS CANAIS | Preço MiMo nos seis canais e diferença entre dois deles. |
| Histórico | — | Versões gravadas, origem (planilha ou edição) e autor. |

Canais: Venda Direta, Distribuidor, Televendas, E-commerce, Marketplace e TikTok Shop. O canal Broker do modelo anterior saiu; o banco ainda o aceita para preservar o histórico.

## Importação

**Importar planilha** lê o `.xlsx` no navegador (até 5 MB). As abas e colunas são localizadas pelos títulos, não pela posição. Só são usados os valores já calculados e salvos pelo Excel: fórmulas nunca são executadas. Fórmula sem valor salvo, número negativo, etapa com margem e markup ao mesmo tempo, canal desconhecido ou faltante e linha produto × canal repetida bloqueiam a importação com mensagem.

Antes de gravar, uma prévia mostra produtos, linhas, novas/alteradas/removidas em relação à base atual, canais com percentuais alterados e pendências (produto sem custo ou preço, custo diferente entre canais). **Confirmar importação** grava a nova versão com o hash do conteúdo; a mesma planilha não é importada duas vezes. A base do modelo antigo é substituída e continua no histórico.

## Cálculos

`src/lib/mimo-arvore.ts`, decimal fixo com 12 casas (BigInt), compartilhado entre tela e servidor. Percentuais são frações (`0.15` = 15%).

- Custos variáveis = preço MiMo × soma dos percentuais do canal.
- Margem MiMo = preço MiMo − custo fábrica − custos variáveis; margem % = margem ÷ preço MiMo.
- Margem (etapa) = preço ÷ (1 − taxa); markup = preço × (1 + taxa). Margem de 100% não gera preço.
- Direto: preço MiMo da Venda Direta → varejo. Indireto: preço MiMo do Distribuidor → distribuidor → varejo.
- Nos demais canais o preço ao consumidor é o "Preço final sugerido" da linha, informado na planilha ou na tela.
- Valores ausentes ficam pendentes; nada é inferido. Médias consideram só produtos com os valores necessários.

As médias das abas COMPARATIVO CANAIS e MATRIZ da planilha V1 cobrem um intervalo fixo de linhas (19 produtos); a tela usa todos os produtos importados, então os totais podem diferir dos da planilha.

## Persistência e segurança

Tabelas `mimo_pricing_documentos` (uma base por empresa, `dados.modelo = 2`) e `mimo_pricing_historico` (todas as versões, origem, hash, autor e data), criadas em `0020`–`0022`. A gravação passa só pela RPC `mimo_pricing_salvar`, que confere papel, versão (concorrência otimista), linhas duplicadas, canais e hash; o navegador não tem INSERT/UPDATE/DELETE. A migração `0069_mimo_arvore_tiktok_shop` só acrescenta TikTok Shop à lista de canais da RPC.

O repositório é público: custos reais ficam só no banco, com RLS de leitura para administração/gestão. Os testes usam dados fictícios montados no próprio teste.

## Verificação

`node node_modules/vitest/vitest.mjs run --config vitest.pricing.config.ts --configLoader runner`

- `mimo-arvore.test.ts`: leitura de um `.xlsx` fictício (ZIP com entradas comprimidas e não comprimidas, valores salvos de fórmula, `&`), erros de importação, fórmulas de margem/markup, direto × indireto, comparação de canais, matriz, revisão da prévia, entrada numérica pt-BR e acesso por cargo.
- `mimo-arvore-db.test.ts`: Postgres em memória; sem a 0069 TikTok Shop é recusado, com ela aceito; hash repetido, conflito de versão e bloqueio de vendedor.
- `mimo-arvore-page.test.tsx`: prévia antes de gravar, erros da planilha, edição de preço recalculando a margem e salvamento da versão aberta.
- `mimo-pricing-db.test.ts`: regras originais da RPC (modelo anterior).

Os cálculos foram conferidos localmente contra a planilha real V1 (fora do repositório).
