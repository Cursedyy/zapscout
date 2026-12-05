# Auditoria do histórico de migrações — #80

**05/12/2026 — formato do journal corrigido; banco não reconciliado.**

A aplicação do #80 continua bloqueada. A primeira migração pendente, 0068, está
efetivamente ausente. Outras têm definições presentes ou já substituídas por versões
posteriores. Não é seguro executar o lote inteiro nem marcar todas como aplicadas.

## O que foi corrigido

O usuário escolheu **“Corrigir e auditar histórico”**, sem executar ou registrar
alterações não comprovadas. Corrigi sete valores `idx` para coincidirem com a posição
no array, sem mudar tags, datas `when`, ordem ou SQL. São 83 entradas; a 0076 permanece
fora do journal e seu arquivo não foi executado.

- Correção em `main`: `30b53508ebcff066c4005bf338ec4da5caa8e448`.
- Mesmo patch na branch do PR #255: `55f30a6f`.
- `drizzle-kit check`: aprovado.
- Comparação automatizada: todos os campos, exceto `idx`, são idênticos antes/depois.
- Não foram inseridas linhas em `drizzle.__drizzle_migrations`.

O banco registra até `created_at=1796220000006`, correspondente à 0067. Há 15 tags
posteriores: 0068–0075 e 0077–0083. A 0076 não integra essa contagem.

## Fontes e método

Alvo: projeto Lovable Zapscout `20f307c2-3309-44e4-9aec-4535cdcee2be`, Supabase
`fpylwenjztsddwvznhot`. Leituras próprias e independentes em 05/12/2026, por catálogo,
sem execução de funções mutantes. Foram comparados corpos de funções, atributos,
grants e, nos grupos descritos abaixo, colunas, constraints, índices, RLS, políticas
e gatilhos. Não foram consultados conteúdo de conversas, documentos de clientes,
custos ou credenciais.

O revisor **#80 Revisão final do WhatsApp** examinou independentemente as patches
0068, 0070, 0072, 0075, 0080, 0081 e 0083. O autor examinou as outras oito entradas.
As conclusões do revisor estão registradas no #80 e no correio do projeto.

Primeiro comparei hashes SHA-256 de `pg_proc.prosrc`, normalizando apenas CRLF.
Quando divergiam, comparei texto ignorando comentários e espaços fora de literais,
preservando o conteúdo das strings. Isso diferencia formatação de alterações reais;
não prova quando ou por qual transporte o arquivo foi executado.

O conector recusou consultas adicionais ao atingir a quota MCP, sem executá-las.
Parte das leituras próprias foi feita pela interface SQL autorizada do Lovable;
o revisor encerrou suas leituras no limite do conector. As lacunas abaixo são
explicitadas, não preenchidas por suposição. Nenhuma consulta de auditoria alterou dados.

## Resultado por entrada

“Presente” descreve o estado observado, não uma certificação de execução histórica.
Não foi reparado nenhum marcador de aplicação.

| Entrada | Estado demonstrado | Evidência e limite | Tratamento necessário |
| --- | --- | --- | --- |
| 0068 — envio em trânsito | **Ausente** | As três transformações ainda estão na forma antiga: `enfileirar` testa `IN ('enviando','incerta')`; seleção do worker não exclui envio em trânsito; finalização depende apenas de `sequencia=f.sequencia`. Cada trecho antigo ocorre uma vez e o novo zero. | Não marcar aplicada. É mudança funcional do atendimento, separada do #80; precisa de decisão explícita antes de executar ou retirar do lote. |
| 0069 — TikTok Shop | Definição presente | Corpo integral de `mimo_pricing_salvar` igual ao SQL, incluindo canal novo; SECURITY DEFINER, caminho de busca e acesso autenticado observados. Não houve leitura de custos. | Candidata a reconciliação documentada depois de resolver o bloqueio anterior; não avançar cursor agora. |
| 0070 — follow-up em 48h | Funcionalidade presente, versão superada | Scheduler vivo coincide com a 0081 e mantém 48h/72h, cinco etapas e desfecho. Não é mais o scheduler antigo de três etapas. CHECK original não certificado. | Não reexecutar a versão antiga nem inferir execução histórica. Registrar a relação com 0081 numa regularização revisada. |
| 0071 — ficha do lead | Estrutura presente, função evoluída; backfill não comprovado | `estado`/`ramo`, limites e auditoria presentes. Funções auxiliares iguais, salvo formatação. `preencher_lead` contém a evolução da 0072. Vínculo do gatilho da conversa e execução do DO de preenchimento histórico não certificados nesta rodada. | Preservar versão posterior. Não refazer backfill nem marcar a migração inteira por existência das colunas. |
| 0072 — nome de empresa sem letras | Definição presente; backfill inconclusivo | Revisor confirmou corpo com `nome_empresa !~ '[[:alpha:]]'`, preservando proteção de campo manual. | Efeito histórico do DO não aparece no catálogo; não executar a função para “testar” em dados reais. |
| 0073 — prospecção da carteira | Estado estrutural/funcional compatível | Quatro funções iguais após excluir somente formatação/comentários; duas tabelas, colunas, constraints, três índices operacionais e políticas de leitura de gestão conferidos. | Candidata a reconciliação documentada; nenhuma campanha criada/ativada nem envio feito. |
| 0074 — teste de CFOP Omie | Estado estrutural/funcional compatível | Seis corpos de função idênticos. Três tabelas, limites, FKs, índices, RLS, leitura por gestão e gatilho de auditoria imutável conferidos; escrita service-only. | Não reexecutar CREATE TABLE de objetos existentes. Candidata a reconciliação documentada. |
| 0075 — líder de marketing | Cinco definições presentes; restante inconclusivo | Corpos de trigger/auditoria e três funções de gestão de membros iguais. Coluna/CHECK, ligação de trigger e UPDATE histórico dos membros não certificados. | Não alterar papéis nem marcar o conjunto como comprovado. |
| 0077 — análise de crédito | Base presente e evoluções posteriores | Cinco corpos iguais; registrar/decidir têm suporte de etapas e recusa `DECISAO_POR_ETAPAS`. Tabelas, constraints, políticas, índices e gatilhos de imutabilidade presentes, com colunas extras de etapas. View evoluída; bucket e política Storage não certificados. | Reexecutar as funções antigas pode remover a proteção de etapas. Preservar o estado posterior e completar auditoria Storage/view antes de reconciliação. |
| 0078 — comissão do time | Estrutura/funções presentes; seed não comprovado | Três tabelas, chaves/limites/RLS/políticas conferidos; duas funções iguais salvo formatação. Inserts iniciais de taxas e histórico não certificados. | Não inferir que a carga inicial ocorreu nem repeti-la sem verificar o estado esperado. |
| 0079 — histórico de auditorias | Estado estrutural/funcional compatível | Três corpos iguais; duas tabelas, constraints/índices/RLS/políticas e gatilhos de imutabilidade conferidos. | Candidata a reconciliação documentada, sem executar auditorias reais. |
| 0080 — cartão sem juros | Definição/atributos presentes | `mimo_tira_totais` igual salvo formatação, valida `semJurosAte` e só repassa taxa quando devido; IMMUTABLE, caminho public e service-only confirmados pelo revisor. | Candidata a reconciliação documentada; não houve cálculo com dados reais. |
| 0081 — follow-up até desfecho | Funções/patch presentes; DDL incompleto | Scheduler e reabertura iguais; exclusão dos lembretes do limite de gerações presente. Coluna id/PK, índices de ciclo/fila, CHECK 1..5, `desfecho_desde` e ligação de trigger não certificados pelo revisor. | Completar o catálogo antes de reconciliar o conjunto; preservar o scheduler novo. |
| 0082 — canal do vendedor Omie | Estado estrutural/funcional compatível | Corpo exato da função, duas tabelas, colunas, chaves, limites, RLS e políticas de gestão conferidos. | Candidata a reconciliação documentada; nenhum mapa comercial foi alterado. |
| 0083 — reabrir revenda | Definição/atributos presentes; trigger inconclusivo | Corpo integral igual, guardas de botões/pausa/lead/histórico, SECURITY DEFINER e grants restritos confirmados. Ligação e habilitação do trigger não certificadas. | Completar metadados do trigger; não forçar reabertura de leads. |

## Por que não reparar só as entradas que parecem prontas

O migrador usa o maior `created_at` registrado como referência. Inserir um marcador
posterior enquanto a 0068 está ausente pode fazer o migrador ignorar uma alteração
realmente pendente. Portanto, não foi feito `reconcile` parcial nem avanço manual
do cursor. “Objeto existe” também não comprova backfills, grants, gatilhos ou versões
atuais: a auditoria encontrou exemplos concretos de versões posteriores que seriam
sobrescritas por uma repetição automática.

## Estado do #80 e próximo passo

O SQL restrito do #80, aprovado em `c0bd0af5`, continua preparado e não instalado.
Seu corpo/grants não mudaram na correção de numeração. O RPC novo permanece ausente;
última verificação da tentativa manteve seis instâncias e quarenta referências,
com hashes agregados idênticos antes/depois.

Para prosseguir, é necessário resolver a 0068 explicitamente e completar os itens
inconclusivos. Só então preparar uma reconciliação que preserve as versões posteriores
e não alegue execução de efeitos históricos não demonstrados. A autorização de aplicar
o #80 já existe; ela não autoriza executar automaticamente essas mudanças antigas.

Nenhuma das quinze entradas foi executada, reconciliada ou desativada nesta auditoria.
Não houve publicação do aplicativo, alteração UAZAPI, limpeza de duplicatas ou mudança
de papéis. O relatório é uma avaliação do estado atual com limites explícitos, não uma
declaração de que todas as migrações foram aplicadas.
