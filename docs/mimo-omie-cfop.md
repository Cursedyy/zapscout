# MiMo / OMIE: prévia de CFOP

## Escopo entregue

O fluxo fiscal relatado em #6 pertence ao OMIE, um SaaS externo. Não foi identificada nem corrigida a causa interna da perda de alíquota no OMIE. Conforme a autorização posterior, esta entrega adiciona uma integração **somente de consulta e simulação**, em `/mimo/omie`, acessível a administrador/gestor ativos da empresa fixa MiMo. #2 (indicador de feedback) e #8 (filtro de seguidores) permanecem no mesmo worktree.

O usuário informa o código interno do pedido (`codigo_pedido`, diferente do número comercial) e os CFOPs aprovados pela contabilidade. O servidor consulta o documento completo, valida os IDs dos itens e cria uma cópia alterando apenas `det[n].produto.cfop`. Não calcula impostos, escolhe códigos, preenche dados ausentes nem remove campos desconhecidos. Pedidos faturados/cancelados, itens duplicados e operações de exclusão são recusados. Bloco fiscal ausente é erro, não um objeto vazio presumido.

A tela exibe somente identificação do pedido, descrição/ID dos itens e CFOP. Credenciais, documento fiscal completo e blocos de impostos nunca são retornados ao navegador ou gravados nos logs da integração.

## Configuração e ativação da simulação

Variáveis exclusivamente no servidor:

- `OMIE_APP_KEY` e `OMIE_APP_SECRET`: credenciais do aplicativo OMIE da MiMo.
- `MIMO_OMIE_EMPRESA_ID`: UUID da empresa MiMo à qual essas credenciais pertencem. A administração deve conferir o vínculo do aplicativo antes de configurar; não há inferência pelo nome.
- `MIMO_OMIE_MODO=simulacao`: único modo aceito nesta versão; ausência também significa simulação. Qualquer outro valor torna a integração indisponível. **Não existe chave que habilite escrita nesta entrega.**

Sem credenciais/vínculo válido, a tela informa indisponibilidade de configuração. A auditoria precisa da migração preparada `docs/migracoes-preparadas/mimo-omie-cfop-simulacao.sql`, que **não foi aplicada**. Usar o migrador oficial somente após autorização e verificação do backup; não executar SQL avulso no banco compartilhado. Sem as tabelas, a tela também fica indisponível.

## Prévia e auditoria

Cada prévia possui ID gerado no banco, ator verificado, empresa, pedido, hash do documento/aplicativo/empresa, diferenças mínimas dos CFOPs e expiração em dez minutos. O banco registra eventos append-only: `previa`, `simulada`, `obsoleta` ou `expirada`. Não armazena o documento fiscal completo nem credenciais.

A criação usa uma chave idempotente derivada da versão integral e do diff normalizado, com unicidade por empresa, ator e pedido. Reenvios e disputas concorrentes retornam a mesma prévia e não duplicam eventos. A criação da prévia e do primeiro evento ocorre na mesma transação; qualquer falha desfaz ambos (rollback lógico). A confirmação também é serializada por bloqueio de linha e repetições retornam o estado terminal já gravado.

Na confirmação explícita, o servidor carrega apenas uma prévia do mesmo ator/empresa, consulta novamente o pedido completo e compara o hash. A RPC bloqueia o registro, revalida a associação/papel ativos e grava a simulação ou a recusa por alteração/expiração atomicamente. Repetir uma confirmação concluída retorna o resultado já registrado sem novo evento. O navegador não pode gravar diretamente nas tabelas nem executar as RPCs; só o servidor pode invocá-las, usando identidade obtida pelo middleware autenticado. A auditoria é legível somente pela gestão MiMo; prévias são legíveis somente pelo próprio gestor/administrador.

## Limites de escrita e validação externa

O único método remoto invocado é `ConsultarPedido` (POST de leitura na API oficial), com prazo de 15 segundos e redirects recusados. Não há chamada a `AlterarPedidoVenda`, simulação de impostos, emissão, cancelamento ou escrita real. Não há retentativas automáticas do adaptador.

A [documentação oficial de Pedidos de Venda](https://app.omie.com.br/api/v1/produtos/pedido/) informa que o retorno `pedido_venda_produto` contém campos exclusivos de consulta, como `ide.id_ordem_producao`, `imposto.icms_efet` e `numero_pedido`. Portanto, **a cópia completa preservada para simulação não é um payload de alteração homologado**. O contrato de envio, possíveis recálculos do provedor e conflitos entre edições externas precisam de validação específica antes de qualquer habilitação futura. Um teste de igualdade local não prova o resultado remoto.

Uma etapa futura de escrita exigirá autorização, ambiente/pedido de teste, mapeamento dos campos aceitos sem perda fiscal, reserva durável antes do envio, tratamento de respostas ambíguas sem repetição automática e leitura posterior para conferência. Nada disso deve ser ativado apenas trocando uma variável desta versão.

## Critérios de homologação e ativação futura

Esta entrega pode homologar apenas **consulta e simulação** quando: a migração preparada tiver revisão e backup verificado; o aplicativo OMIE estiver vinculado ao UUID fixo da MiMo; administrador/gestor conseguirem consultar e demais papéis forem negados; fixtures confirmarem preservação byte lógica de ICMS e de todos os campos dos itens fora de `produto.cfop`; reenvio/concorrência produzirem um único ID/evento; mudança externa, expiração e falha de banco não produzirem sucesso falso; e regressões, TypeScript, lint, build, audit e diff-check estiverem aprovados.

A escrita real permanece **não homologada e tecnicamente indisponível**. Para ativá-la em outra entrega serão obrigatórios: aprovação fiscal e de segurança; contrato oficial de `AlterarPedidoVenda` validado em tenant/pedidos descartáveis sem dados reais; lista exata de campos aceitos e prova de que ICMS/dados de itens não são apagados nem recalculados indevidamente; feature flag server-side separada com padrão desligado e kill switch; reserva idempotente durável antes da chamada; estados explícitos para aceite certo, rejeição e resultado ambíguo sem retry automático; leitura posterior e reconciliação; trilha de auditoria; plano de rollback operacional; observabilidade sem segredos; e autorização coordenada após a conclusão do #12. Não fazer deploy isolado desta integração.

## Verificações locais

Fixtures exclusivamente sintéticas; rede OMIE mockada. A suíte cobre igualdade profunda de todos os campos exceto CFOP, perda de campos fiscais/de item, IDs/seleções inválidas, papéis, vínculo com empresa, respostas e erros seguros, consulta prévia/confirmatória, invalidação por mudança, expiração, reenvio concorrente, colisão idempotente, rollback transacional sem resíduos, RLS/RPC e auditoria imutável em PGlite, além do fluxo de confirmação na interface.

Comando: `npx vitest run --config vitest.mimo-omie.config.ts --configLoader runner`.

## Alteração real em um único pedido de teste (dezembro/2026)

Autorizada pelo usuário como teste em **um pedido**, com conferência da contabilidade antes de qualquer liberação para os demais. A simulação acima continua igual; a escrita é um caminho separado.

- **Trava**: migração `drizzle/migrations/0074_mimo_omie_cfop_pedido_teste.sql` (inclui a auditoria preparada acima, sem alterações, e a tabela `mimo_omie_escrita_teste`). Sem linha nessa tabela não existe escrita. Só administrador indica o pedido (`mimo_omie_teste_autorizar`, digitando AUTORIZO na tela); a autorização vale 7 dias e é consumida na reserva.
- **Uma vez**: depois de uma alteração que chegou ao OMIE (`aplicada`, `divergente` ou `incerta`, inclusive reserva sem resultado), nenhuma outra é enviada nem reautorizada por esta versão. Só uma recusa clara do OMIE (falha `SOAP-ENV:Client`, nada gravado) permite nova tentativa.
- **Corpo enviado** (`payloadAlteracaoCfop`): o pedido consultado, com todos os itens, `det[].imposto` completo e apenas `produto.cfop` trocado. Conforme a documentação oficial de `AlterarPedidoVenda`: o pedido é localizado por `cabecalho.codigo_pedido`; `numero_pedido` é recusado; o item é localizado por `ide.codigo_item`; "caso essa estrutura [imposto] não seja enviada, o Omie irá identificar a regra de imposto" de novo. Ficam fora os campos só de consulta: `infoCadastro`, `total_pedido`, `cabecalho.encerrado/enc_*/origem_pedido`, `ide.id_ordem_producao`, `ide.regra_impostos`, `imposto.icms_efet/cbs/ibs/ibs_cbs/trib_reg`, `tributavel` além de `cUnidTrib/nQuantTrib/cEanTrib`, e `lista_parcelas` quando a condição não é "999". A documentação não diz o que ocorre com itens não enviados; por isso todos vão.
- **Ordem**: nova consulta e comparação de versão -> reserva durável -> uma chamada `AlterarPedidoVenda` (sem repetição) -> nova consulta -> `diferencasAposCfop` lista caminho, valor anterior e valor novo de tudo o que mudou além do CFOP (ignora o carimbo `infoCadastro.dAlt/hAlt/uAlt`). O resultado fica na tabela do teste e na auditoria.
- **Não validado**: o comportamento real do OMIE só será conhecido no pedido de teste. Se o OMIE recusar alguma tag, a mensagem dele aparece na tela e nada é gravado.
