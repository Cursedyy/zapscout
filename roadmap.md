# IA de Vendas — Gustavo

## MiMo — brindes externos com envio separado
- [x] Identificar pela origem/cadastro, sem nome ou peso; manter produtos próprios no fluxo normal.
- [x] Excluir envios separados das caixas, do frete e das validações no cliente e no servidor, inclusive volumes antigos mistos.
- [x] Mostrar nome, quantidade e Envio separado no pedido/logística; cobrir caso exclusivamente separado.
- [x] Aplicar a migração 0064 após backup confirmado e validar totais/prontidão com dados sintéticos, sem gravar pedidos reais.

## MiMo — erro ao atribuir Líder de marketing (26/11)
- [x] Confirmar que o banco ativo não reconhecia o cargo; identificar as regras e funções vigentes antes da aplicação.
- [x] Verificar o backup de 26/11 às 11:40:40 UTC e aplicar as migrações 0062/0063 pelo migrador oficial, sem atribuir o cargo a usuários.
- [x] Conferir enum, 9 regras e 4 funções ativas, sem acesso indevido a custos/vendas; validar com testes sintéticos isolados.

## MiMo — divergência de totais com envio separado (26/11)
- [x] Confirmar no banco ativo a validação antiga e a ausência da migração de envio separado.
- [x] Reproduzir em banco isolado a recusa de totais e validar salvar/confirmar com e sem brinde após o SQL preparado.
- [x] Aplicar a migração 0064 pelo migrador oficial após confirmação do backup.
- [x] Conferir por leitura e cálculo sintético no banco ativo: com e sem envio separado, total 12840, produtos 11340 e frete 1500; sem gravar pedidos reais.

## MiMo — WhatsApp pessoal do vendedor
- [x] Liberar pareamento e confirmação pessoal, mantendo a gestão compartilhada restrita ao administrador.
- [x] Preparar ativação e conversa pelo próprio vínculo de fechamento, somente para leads existentes.
- [ ] Disponibilizar atendimento pessoal: verificar backup compartilhado, aplicar a migração autorizada e publicar depois.

## MiMo — escopo operacional do Administrativo no Tira-pedido
- [x] Permissões e ajuda na interface, validação no servidor e SQL preparado com a autorização equivalente.
- [x] Faturamento direto no painel por meio da ação de status já autorizada.
- [x] 30/11/2026: Administrativo também envia, entrega e cancela pedidos; confirmação de recebimentos segue só com administrador/gestor. O banco já permitia (0041); a migração preparada que restringia foi descartada.

## MiMo — segunda fatia comercial compartilhada
- [ ] Acesso compartilhado cliente/servidor e SQL/RPC preparado, mantendo custos e áreas pessoais restritas.
- [ ] Múltiplos vínculos comerciais de entrada/fechamento e captura com identidade confirmada.
- [ ] Estrutura de avisos internos ao responsável do follow-up, sem ativação/envio.
- [ ] Indicadores canônicos separados do legado, testes sintéticos e documentação de configuração/ativação.
- [ ] Aplicação/publicação: bloqueadas até revisão, backup verificado e autorização posterior.

## MiMo — contexto e follow-ups internos para 19/11
- [x] Contexto comercial seguro no detalhe do lead, contatos confirmados e pedidos canônicos.
- [x] Follow-ups internos com São Paulo, responsáveis autorizados, versões, auditoria e painel acionável.
- [x] SQL somente preparado, contrato de tipos e ausência de capacidade explícita.
- [x] Testes sintéticos de banco/servidor/interface e documento de prontidão.
- [ ] Ativação: aguarda backup verificado e aplicação autorizada; publicação pelo usuário.
- [x] Decisão recebida: CRM comercial compartilhado e quatro números; implementação na segunda fatia.

## Correções móveis de influenciadores — 13/11
- [x] Sincronizar os nove arquivos fornecidos, mantendo banco, permissões, CSP e bun.lock intactos.
- [x] Verificar 49 testes de influenciadores, 15 de representantes, validação automática e prévia com storage bloqueado e POST nativo interceptado.
- [ ] Publicar: aguarda revisão e publicação pelo usuário.

## Identidade visual MiMo em todo o painel — 30/10, 19:35 UTC
- [x] Design system `.mimo-app` com paleta oficial (laranja #FC6C12, marrom #612808, creme #F8F3DD, off-white #FFFCF7) aplicado às 8 abas, subtelas, modais e estados vazios.
- [x] Sidebar com wordmark "MiMo. Esse Pode!" (sem inventar logo), PDF da proposta na paleta oficial, dashboard com cartões brancos arredondados.
- [x] 269 testes, TypeScript e build aprovados; prévia verificada em desktop e celular; CRM pessoal intacto. Nada publicado, nenhuma migração.
- [ ] Logo e fotos oficiais: aguardam arquivos originais do usuário.

## Conclusão das interfaces e segurança — 30/10, 17:53 UTC
- [x] Integrar ações de estado/PIX, histórico/comparação/restauração e propostas às telas.
- [x] Concluir brindes, caixas e lista paginada com busca/filtros/ordenação.
- [x] Restringir custos no servidor e SQL preparado; cálculos e matriz testados sem banco (SQL/RLS real aguardam ativação).
- [x] Executar testes sem gravação: 256 passaram, 2 ignorados; 2 arquivos E2E persistentes excluídos. Prévia/CRM e relatório conferidos.
- [ ] Ativação permanece bloqueada: backup e autorização explícita posteriores.

## Finalização segura do Tira-pedido — 30/10
- [x] Concluir regras de estado/permissões, versões, propostas privadas, configurações e paginação no código.
- [x] Preparar SQL, testes sem escrita e documentação. Telas de estado/propostas integradas; operação real fica para a ativação.
- [ ] Ativar persistência: BLOQUEADO por backup não confirmado e autorização posterior.

## Tira-pedido MiMo — solicitação completa de 30/10
- [x] Catálogo, modelos, cálculo preciso, descontos e bonificações em edição.
- [x] Caixas, cotação manual, pagamentos e prévia PDF/WhatsApp em edição.
- [x] Telas integradas e indicadores separados; gravação e histórico preparados.
- [x] 26 testes novos, TypeScript, inspeção visual e relatório docs/mimo-tira-pedido-entrega.md; sem publicar.
- [ ] Aplicação das estruturas e validação persistente/RLS: bloqueadas por confirmação do backup do banco compartilhado.
- [ ] Logo/fotos oficiais: aguardam arquivos originais.
- [x] Código de arquivo privado/versionado de propostas, brindes, caixas e paginação concluído; operação persistente e armazenamento aguardam autorização.

## MiMo — Etapa 6
- [x] Dashboard com 8 indicadores, filtros, gráficos, campanhas, avisos e permissões; 9 testes; docs/mimo-etapa-6.md.
- [ ] Conferir com dados reais: aguarda leads e CSV reais da MiMo.

## MiMo — Etapa 5
- [x] Importar CSV do Meta Ads com prévia, validação, deduplicação, histórico e permissões; 9 testes + banco + prévia verificados; docs/mimo-etapa-5.md.
- [ ] Confirmar importação real pela tela: aguarda CSV real da MiMo.

## MiMo — Etapa 4
- [x] Preparar vínculo explícito do WhatsApp comercial e recebimento idempotente isolado.
- [x] Integrar ao webhook sem mudar o processamento atual de outras contas; registrar diagnóstico seguro.
- [x] Executar 48 testes, validar transação real desfeita, isolamento, campos comerciais e endpoint não autorizado; documentar em docs/mimo-etapa-4.md.
- [ ] Ativar vínculo e testar mensagem real: aguarda número comercial e conta conectada confirmados pelo usuário.

## MiMo — Etapa 3
- [x] Criar leads e histórico exclusivos, com telefone normalizado e permissões por papel.
- [x] Implementar cadastro, edição, pesquisa, filtros e histórico em /mimo/leads.
- [x] Executar 32 testes, validar banco com transação desfeita, conferir listagem/cadastro/filtros com administrador e visitante, documentar em docs/mimo-etapa-3.md.
- [ ] Validar gravação/reabertura/histórico pela interface com um lead real fornecido: não criar dados fictícios na produção compartilhada.

## MiMo — Etapa 2
- [x] Criar área exclusiva, navegação e estados vazios, reutilizando autenticação e identidade visual.
- [x] Validar vínculo ativo no servidor e proteger todas as páginas MiMo.
- [x] Executar 12 testes automatizados; verificar administrador, visitante, navegação e painel atual na aplicação; verificar helper de vínculo inexistente no banco.
- [ ] Validar gestor, vendedor e usuário autenticado sem vínculo na aplicação real: não existem membros gestor/vendedor e não há sessão autorizada de uma conta sem vínculo disponível; não criar vínculos nem alterar papéis reais para testes.

- [x] Corrigir entrada de contatos novos na IA sem cadastro prévio no CRM (3 testes aprovados).
- [x] Verificar configuração de recebimento da instância do Gustavo (estava ausente; registrada e confirmada).
- [x] Testar salvamento na conta do Gustavo e abertura da aba de conversas; verificar cron ativo a cada 5 segundos.
- [ ] Confirmar entrega e exibição no WhatsApp: segunda resposta aceita pelo provedor em 27/10 às 14:42 UTC; aguarda confirmação do destinatário.
- [x] Adicionar e verificar lista de números excluídos das respostas automáticas da IA (testes aprovados; salvar, reabrir e remover verificados na conta autenticada).
- [x] Adicionar imagens e PDFs privados, gerenciamento e seleção por pedido; upload, reabertura, desativação e exclusão verificados, com testes aprovados.
- [ ] Confirmar envio real de catálogo e fotos no WhatsApp: depende da publicação e de um pedido real do cliente com anexos cadastrados.- [x] Escalar de verdade quando o cliente pede uma pessoa ou a IA promete encaminhar; responsáveis por assunto; "digitando"; tom sem emojis/travessões (testes aprovados).
- [ ] Confirmar no WhatsApp real o "digitando" e o aviso chegando ao responsável certo: depende de publicar.

## MiMo — Etapa 7
- [x] Relatórios semanais, comparação, exportação CSV segura; 9 testes; docs/mimo-etapa-7.md.
- [ ] Validar com dados reais e com gestor/vendedor: aguarda dados e membros reais.

## MiMo — Etapa 8
- [x] Auditoria, testes integrados (191 automatizados, banco desfeito, navegador, 4 downloads), docs/mimo-etapa-8.md.
- [ ] Publicar: aguarda aprovação do usuário.
- [ ] Ativar WhatsApp MiMo, testar gestor/vendedor reais, validar com CSV e leads reais: aguardam dados/pessoas reais.

## Evolução comercial MiMo (documento de 29/10)
- [x] 1. Vendedor vê só os próprios leads no banco; agregados da equipe sem registros individuais
- [x] 1b. Tela de membros (convite, desativação, reatribuição) e registro de ações administrativas
- [ ] 2. Meta Marketing API + fila de revisão de leads (bloqueado: credenciais/permissões do app Meta)
- [ ] 3. WhatsApp MiMo: conversas, sugestões da IA com aprovação (bloqueado: número comercial)
- [x] 4. CRM: motivos de perda padrão, duplicados, priorização sugerida (93 testes + permissões no banco com teste desfeito)
- [ ] 5. Fila de follow-ups com confirmação
- [ ] 6. Metas mensais com histórico e projeção
- [ ] 7. Relatórios ampliados
