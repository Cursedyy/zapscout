# Inteligência de mercado para a MiMo

## Resumo executivo

Sim, agentes de IA podem ajudar a MiMo a criar uma visão de mercado. Eles conseguem localizar bases, organizar arquivos, cruzar informações, comparar cidades e construir estimativas. Mas a IA não cria vendas que não foram observadas: para saber quanto uma categoria, marca ou fabricante realmente vendeu no varejo, é necessário contratar uma fonte de auditoria de sell-out, como Scanntech ou NielsenIQ (NIQ).

A recomendação é trabalhar em duas etapas:

1. **Começar agora com um mapa de potencial estimado**, usando população, consumo domiciliar, presença de varejistas e indústrias, vendas do Omie e leads do painel MiMo.
2. **Pedir uma proposta-piloto à Scanntech**, com uma categoria, poucos recortes geográficos prioritários e um período definido. O piloto serve para medir o erro da estimativa pública e decidir se uma assinatura mais ampla se paga.

O mapa estimado é útil para priorizar regiões, vendedores e revendedores. Ele não deve ser chamado de “tamanho auditado do mercado” nem usado sozinho para afirmar participação de mercado.

## O que cada fonte pode entregar

“Indústria”, nesta análise, pode significar duas coisas diferentes: (a) vendas por fabricante/marca dentro de uma categoria; ou (b) presença de estabelecimentos industriais por atividade econômica. As auditorias comerciais atendem melhor ao primeiro caso. CNPJ e RAIS atendem ao segundo, mas não informam vendas.

| Fonte | O que entrega | Região | UF | Cidade | Fabricante / indústria | Forma de acesso | Custo público | Prazo de acesso |
|---|---|:---:|:---:|:---:|---|---|---|---|
| **Scanntech** | Sell-out do varejo a partir de transações reais; vendas em valor e volume, preço, promoção, sortimento, distribuição e desempenho até loja e SKU. A empresa informa dashboards diários e dados de nível loja/SKU. | **A confirmar no contrato** | Sim, a confirmar no contrato | Potencialmente sim, por agregação das lojas; cobertura e liberação precisam constar na proposta | Sim, quando fabricante, marca e SKU estiverem classificados na categoria contratada | Contrato comercial e plataforma; eventual exportação ou integração deve ser negociada | **Não divulgado** | **Não divulgado**; depende de proposta, classificação da categoria e implantação |
| **NielsenIQ (NIQ RMS)** | Medição de varejo com dados de ponto de venda, canais, mercados locais e informação em nível loja. Vendas são confirmadas publicamente; volume, participação, preço, distribuição e promoções devem ser **confirmados na proposta** para a categoria e o produto contratados. | Depende do desenho contratado | Depende do desenho contratado | Mercados locais e informação em nível loja são anunciados; cidade específica deve ser confirmada | Produto e marca são dimensões usuais da solução; fabricante e taxonomia exata devem ser confirmados na proposta | Contrato e portal NIQ Discover; extrações para data lake/BI estão disponíveis. O portal de APIs informa que as APIs de Retail Measurement não estão sendo oferecidas a novos clientes | **Não divulgado** | **Não divulgado** |
| **Kantar Worldpanel** | Painel contínuo de domicílios sobre compra, uso e consumo, com leituras por categorias, marcas, regiões, canais e demografia. Penetração, frequência, quantidade, gasto e ocasiões devem ser **confirmados na proposta** do estudo contratado. | Sim | Pode existir em estudos/desenhos específicos; confirmar amostra | Cidade e robustez da amostra devem ser confirmadas formalmente; não há cobertura municipal garantida nas fontes consultadas | Sim, por marca nas categorias cobertas; fabricante e taxonomia exata devem ser confirmados. É comportamento do comprador, não leitura censitária de caixas | Contrato, relatórios e portal Worldpanel; análises sob medida | **Não divulgado** | **Não divulgado** |
| **Circana** | Dados de ponto de venda, recibos e consumidores; vendas, participação e outros indicadores nos setores cobertos | A confirmar | A confirmar | A confirmar | A confirmar por categoria | Contrato e soluções da empresa | **Não divulgado** | **Não divulgado** |
| **IBGE — POF** | Estrutura de consumo e despesas das famílias, inclusive grupos de alimentos, renda e diferenças regionais; é uma pesquisa amostral domiciliar | Sim | Sim em resultados selecionados | Não é adequada para estimar categorias por cada cidade; alguns resultados históricos cobrem capitais e regiões metropolitanas | Não informa sell-out por fabricante | Download de tabelas, microdados e documentação | Gratuito | Imediato para dados publicados; tratamento e modelagem exigem trabalho analítico |
| **IBGE — população** | População e estrutura demográfica para transformar consumo por pessoa ou domicílio em potencial territorial | Sim | Sim | Sim | Não | API e downloads do IBGE | Gratuito | Imediato |
| **IBGE — PAM** | Produção agrícola, área, quantidade, rendimento e valor da produção por produto primário | Sim | Sim | Sim | Mostra produção agropecuária local, não vendas de alimento industrializado nem fabricante | SIDRA/API e downloads | Gratuito | Imediato; atualização é anual |
| **RAIS e Novo CAGED** | A RAIS é a referência anual consolidada de vínculos e estabelecimentos formais; seu manual oficial contém campos de município, UF e CNAE do empregador. O Novo CAGED acompanha mensalmente admissões e desligamentos e atualiza a leitura conjuntural do emprego formal; **não é um cadastro censitário mensal de estabelecimentos**. | Sim | Sim | Sim | Identificam localização, atividade econômica e emprego formal; não trazem faturamento ou sell-out por fabricante | Microdados em TXT e consulta online; RAIS tem divulgação anual e Novo CAGED, mensal | Gratuito | Imediato para microdados publicados; consulta online pode exigir cadastro |
| **CNPJ da Receita Federal** | Cadastro de estabelecimentos, situação, CNAE, UF e município; permite contar indústrias, distribuidores e varejistas ativos por território | Sim | Sim | Sim | Sim para presença cadastral por CNAE; não informa vendas, produção ou participação | Arquivos de dados abertos para download | Gratuito | Imediato para a versão publicada; os arquivos exigem preparação |
| **Vendas próprias — Omie** | Pedidos, notas, produtos, clientes, quantidade, receita e histórico real da MiMo; permite analisar mix e desempenho por cliente/localidade quando o cadastro está completo | Conforme cadastro | Conforme cadastro | Conforme cadastro | Somente MiMo e seus produtos; não mostra concorrentes | Exportações do sistema ou API oficial, mediante credenciais e permissões da MiMo | Custo incremental **não divulgado**; depende do plano atual | Pode começar após autorizar o acesso e conferir a qualidade dos cadastros |
| **Leads do painel MiMo** | Interesse comercial, origem, cidade, responsável, etapa do funil e conversão, conforme os campos realmente preenchidos | Conforme cadastro | Conforme cadastro | Conforme cadastro | Não mede concorrentes nem mercado; mede demanda observada pela MiMo | Banco interno, com acesso autorizado e dados agregados | Sem compra de base externa; custo interno **não divulgado** | Pode começar após definir acesso, finalidade e qualidade mínima dos campos |

### Leitura prática das fontes comerciais

**Scanntech** é a primeira empresa a consultar para o canal alimentar. A própria empresa declara capturar sell-out “ticket a ticket”, oferecer análises até loja e SKU e entregar dashboards atualizados diariamente. Isso é adequado para responder quanto vende uma categoria, como preço e promoção mudam a venda e como marcas/fabricantes se comparam. A possibilidade de abrir Região, UF e Cidade deve constar expressamente na proposta: granularidade técnica não significa que todo recorte esteja incluído em qualquer contrato.

**NIQ** é a alternativa mais comparável para auditoria de varejo. Seu Retail Measurement Services usa dados de ponto de venda e informa vendas, canais, mercados locais e nível loja. A disponibilidade de volume, participação, preço, distribuição, promoção e dos recortes geográficos para a categoria da MiMo deve ser confirmada na proposta; as páginas públicas consultadas não demonstram conjuntamente todos esses indicadores.

**Kantar Worldpanel** responde a perguntas sobre compradores, categorias, marcas, regiões, canais e demografia e é complementar à auditoria de lojas. **Inferência metodológica:** por ser um painel amostral de domicílios, a robustez tende a diminuir à medida que o recorte geográfico fica menor; isso não foi declarado dessa forma nas páginas consultadas. Portanto, município, tamanho de amostra, margem de erro e indicadores como penetração, frequência, quantidade, gasto e ocasiões devem ser validados formalmente na proposta da Kantar.

**Circana** tem operação no Brasil e informa medir vendas, participação e outros indicadores a partir de pontos de venda, recibos e consumidores. Entretanto, a página pública brasileira não demonstra cobertura do canal alimentar equivalente à anunciada por Scanntech e NIQ. Por isso, vale pedir confirmação de categoria e geografia antes de incluí-la numa concorrência comercial.

## O que os agentes de IA fazem de verdade

### Buscar

O agente pode localizar bases públicas, acompanhar novas divulgações, baixar tabelas autorizadas, ler documentação e reunir estudos setoriais. Também pode organizar propostas de fornecedores e apontar diferenças de cobertura, periodicidade e conceito.

### Cruzar

O agente pode padronizar nomes de cidades, produtos e clientes; ligar município a UF e Região; agrupar CNAEs; cruzar vendas do Omie com população, consumo, empregos, estabelecimentos e leads; e produzir mapas e rankings. O resultado depende da qualidade dos cadastros e das permissões de acesso.

### Estimar

O agente pode construir um modelo explícito de potencial: por exemplo, partir do consumo domiciliar de uma categoria ou grupo semelhante, distribuir esse potencial pela população e perfil de renda, ajustar pela presença de canais e comparar com a venda real da MiMo. Cada premissa deve ficar visível, com faixa de incerteza e data da fonte.

### O que a IA não faz

A IA não observa automaticamente os caixas dos supermercados e não conhece as vendas dos concorrentes. Busca na internet também não resolve isso: notícias e relatórios gratuitos mostram tendências ou números agregados, não uma base completa e comparável de sell-out.

**Estimativa** é uma conta baseada em amostras, indicadores indiretos e premissas. Ela ajuda a priorizar onde investigar e vender, mas pode errar quando o mix, preço, canal ou comportamento local foge da média.

**Auditoria de mercado** parte de vendas observadas em uma rede de pontos de venda, com classificação e metodologia do fornecedor, projeções para o universo coberto e regras consistentes ao longo do tempo. Ainda possui limites de cobertura, mas é a referência adequada para mercado, share e comparação competitiva.

Em uma frase: **a IA melhora o uso dos dados; ela não substitui a coleta do dado auditado**.

## Proposta de “mercado estimado” para começar já

### Objetivo

Criar um mapa de **potencial comercial estimado**, por Região, UF e Cidade, para priorizar expansão. O nome importa: o painel deve exibir “potencial estimado”, fonte, data e nível de confiança, nunca “mercado auditado”.

### Construção sugerida

1. **Definir a categoria sem ambiguidade.** Listar os produtos MiMo, unidade de medida, faixa de preço, ocasiões de consumo e produtos concorrentes que pertencem ou não à categoria.
2. **Criar a base territorial.** Usar população do IBGE por município e agregar para UF e Região.
3. **Definir uma âncora de consumo.** Selecionar na POF o grupo de alimentos mais próximo da categoria. Se não houver correspondência aceitável, não inventar a divisão: usar uma categoria mais ampla e declarar a limitação.
4. **Adicionar indicadores de canal.** Contar, pelos dados do CNPJ, estabelecimentos ativos de varejo alimentar, atacado, distribuição e indústria nos CNAEs escolhidos. A RAIS pode complementar com o estoque anual de vínculos e estabelecimentos formais por município e CNAE; o Novo CAGED serve para acompanhar fluxos mensais de admissões e desligamentos, não para substituir esse cadastro anual.
5. **Adicionar contexto de oferta.** Usar a PAM somente quando a matéria-prima agrícola tiver relação real com a categoria. Produção agrícola não é consumo nem venda de produto acabado.
6. **Adicionar a realidade da MiMo.** Agregar Omie por produto, cliente, mês e município; agregar leads por município e estágio. Antes, conferir endereços, duplicidades, cancelamentos, devoluções e unidades de medida.
7. **Gerar indicadores, não uma falsa precisão.** Exemplos: vendas MiMo por habitante, clientes ativos por município, conversão de leads, crescimento, cobertura de cidades, densidade de pontos de venda e diferença entre potencial relativo e vendas próprias.
8. **Classificar confiança.** Alta onde cadastro e série própria são consistentes; média onde há bons indicadores públicos; baixa onde a categoria da POF é ampla ou o cadastro é incompleto.

### O que esse modelo responde

- Onde a MiMo já vende bem em relação ao potencial relativo.
- Onde existe população e canal, mas pouca presença da MiMo.
- Quais cidades merecem prospecção, revendedor ou teste comercial.
- Onde leads existem, mas a conversão ou cobertura comercial é baixa.
- Como vendas e interesse da MiMo evoluem ao longo do tempo.

### O que ele não responde

- O valor real vendido por toda a categoria em cada cidade.
- O share real da MiMo.
- A venda, preço, distribuição ou promoção de cada concorrente.
- O tamanho de mercado de um SKU quando a base pública só oferece um grupo amplo de alimentos.

## O que exigiria contratar a Scanntech

Para transformar o mapa de potencial em leitura auditada do canal alimentar, a proposta da Scanntech deve cobrir, no mínimo:

- definição exata da categoria, marcas, fabricantes, SKUs e equivalências de unidade;
- vendas em valor e volume;
- preço médio e faixa de preço;
- distribuição, lojas com venda e velocidade de venda;
- efeitos de promoção e sazonalidade;
- Região, UF e cidades prioritárias, com regra de cobertura e supressão de amostras pequenas;
- período histórico e frequência de atualização;
- cobertura do universo e metodologia de projeção;
- forma de entrega: dashboard, exportação e, se disponível no contrato, integração;
- direitos de uso, número de usuários e possibilidade de levar dados agregados ao painel MiMo;
- implantação, suporte, renovação e preço total.

O piloto deve comparar os resultados auditados com o mapa estimado. Assim, a MiMo descobre em quais geografias a estimativa é útil, onde ela erra e quanto valor a auditoria adiciona às decisões.

## Recomendação de próximo passo

### Decisão recomendada

**Fazer um piloto duplo:** construir o mapa estimado internamente e, em paralelo, solicitar uma proposta delimitada à Scanntech. Não é recomendável começar por uma contratação nacional ampla sem primeiro fechar categoria, cidades prioritárias e decisões que o dado precisa sustentar.

### Perguntas para o comercial

1. Qual é a categoria exata? Quais SKUs MiMo entram e quais produtos concorrentes devem entrar ou ficar fora?
2. “Indústria” significa fabricante/marca concorrente ou presença de fábricas e distribuidores por CNAE?
3. O canal analisado é supermercado, atacarejo, conveniência, food service, revendedores ou uma combinação? Qual deles é prioritário?
4. Quais UFs e cidades são prioritárias para a primeira decisão comercial?
5. A pergunta principal é tamanho da categoria, share da MiMo, preço, distribuição, concorrentes, promoção ou potencial de expansão?
6. Qual período histórico e qual frequência de atualização são necessários?
7. Qual é o orçamento anual disponível para dados e qual teto faria sentido para um piloto?
8. A MiMo precisa apenas consultar dashboards ou também levar dados agregados para seu próprio painel?
9. Os cadastros do Omie têm município, produto, quantidade, valor, cancelamentos e devoluções de forma consistente?
10. Os leads do painel têm cidade, origem, responsável e estágio preenchidos de maneira confiável?

## Fontes consultadas

- [Scanntech — site institucional e descrição das soluções](https://www.scanntech.com.br/)
- [Scanntech — histórico de dados em nível loja e SKU](https://www.scanntech.com.br/sobre/nossas-liderancas/)
- [NielsenIQ — Retail Measurement Services](https://nielseniq.com/global/pt/solutions/retail-measurement-services/)
- [NielsenIQ — plataforma Discover e formas de entrega](https://nielseniq.com/global/pt/products/discover/)
- [NielsenIQ — portal de APIs](https://portal.developer.nielseniq.com/)
- [Kantar — pesquisas e soluções Worldpanel no Brasil](https://www.kantar.com/brazil/Campaigns/WP/2022/Pesquisas-Kantar-Worldpanel)
- [Kantar — expansão do painel de domicílios no Brasil](https://www.kantar.com/brazil/Campaigns/WP/2025/Mosaico)
- [Circana Brasil — operação e soluções](https://www.circana.com/pt-br)
- [IBGE — Pesquisa de Orçamentos Familiares 2017-2018](https://www.ibge.gov.br/estatisticas/sociais/saude/24786-pof-2017-2018.html)
- [IBGE — API de dados e agregados](https://servicodados.ibge.gov.br/api/docs/)
- [IBGE — série da Produção Agrícola Municipal no SIDRA](https://www.ibge.gov.br/comunicados/16980-ibge-disponibiliza-serie-historica-completa-da-pesquisa-agricola-municipal.html)
- [Ministério do Trabalho e Emprego — microdados RAIS e CAGED](https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/estatisticas-trabalho/microdados-rais-e-caged)
- [Ministério do Trabalho e Emprego — acesso e periodicidade de RAIS/CAGED](https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/acoes-e-programas/programas-projetos-acoes-obras-e-atividades/estatisticas-trabalho/perguntas-frequentes)
- [Ministério do Trabalho e Emprego — Manual de Orientação da RAIS 2024 (município, UF e CNAE)](https://www.rais.gov.br/sitio/rais_ftp/ManualRAIS2024.pdf)
- [Ministério do Trabalho e Emprego — Novo CAGED: movimentação mensal e estoque de referência da RAIS](https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/acoes-e-programas/programas-projetos-acoes-obras-e-atividades/estatisticas-trabalho/comunicados/comunicado-estoque-de-referencia-de-2026)
- [Receita Federal — repositório de dados abertos](https://www.gov.br/receitafederal/dados)
- [Receita Federal — Novo Layout para os Dados Abertos do CNPJ (PDF)](https://www.gov.br/receitafederal/dados/cnpj-metadados.pdf/@@download/file)
- [Omie — catálogo oficial de APIs](https://developer.omie.com.br/service-list/)

## Nota de cautela

Preços das fontes comerciais, prazos de implantação e recortes exatos não são publicados de forma verificável nas páginas consultadas; por isso foram registrados como **não divulgados**. Toda proposta deve informar cobertura, método, direitos de uso e granularidade antes da contratação. Nenhum dado real de vendas, custos, leads ou clientes da MiMo foi usado neste estudo.
