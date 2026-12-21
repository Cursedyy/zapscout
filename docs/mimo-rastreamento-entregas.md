# Rastreamento de entregas MiMo

Em **MiMo → Rastreamento**, abra o pedido e selecione **Ver rastreios Frenet**. Administrador, gestor e administrativo podem vincular ou editar o código da etiqueta e o código do serviço na Frenet. O serviço vem preenchido quando a cotação selecionada foi feita pela Frenet. Confira se o código corresponde ao serviço da etiqueta. Cada pedido aceita vários códigos de rastreio, por exemplo, para envios em volumes separados.

**Consultar movimentações** busca os eventos da etiqueta na Frenet e mostra descrição, data e local quando informados. A busca geral da tela continua usando número do pedido, cliente e código do serviço da cotação. Os estados comerciais do pedido e o prazo cotado continuam disponíveis na lista.

## Avisar cliente

Em pedidos faturados ou enviados, **Avisar cliente** mostra a mensagem pronta: faturado (com a NF, se digitada, e saída em até 3 dias úteis) ou enviado (transportadora, códigos de rastreio vinculados, link dos Correios quando o código é dos Correios e prazo cotado; sem código, o telefone da linha de atendimento). **Enviar pelo WhatsApp** usa a mesma fila e a linha de fechamento de quem envia, como as mensagens do painel, na conversa do lead do pedido. Cada pedido recebe um aviso por status: as chaves de solicitação são fixas por pedido e status (`mimo_agente_fila` é única por empresa e solicitação); enviado ou incerto não reenvia, e uma falha libera até 3 tentativas. Sem linha própria ou sem telefone do lead, a tela abre o WhatsApp manual com o telefone do lead ou do faturamento.

O aviso não sai sozinho ao mudar o status: a linha de envio é sempre a de quem envia, e quem fatura (administrativo) costuma não ter linha; enviar pela linha do gestor trocaria a conversa do vendedor de número. O aviso só aparece depois que o status do pedido é atualizado.

## Acesso e dados

- O fluxo se aplica a pedidos faturados, enviados ou entregues. Vendedores consultam apenas pedidos autorizados pela visão segura de pedidos. Marketing e liderança de marketing ficam fora desse fluxo.
- Os vínculos entre pedidos e etiquetas ficam em `mimo_frenet_remessas`, protegidos por RLS. O cadastro usa uma função restrita ao servidor, verifica o vínculo ativo do operador e registra o autor e o horário.
- O servidor reutiliza `MIMO_FRENET_TOKEN` e envia à Frenet somente o código do serviço e o código de rastreio. A consulta ocorre sob demanda e devolve os eventos exibidos na tela. O registro de etiquetas é manual e os eventos externos não alteram o status comercial.

## Ativação

1. Verificar o backup do banco compartilhado e aplicar `docs/migracoes-preparadas/mimo-frenet-rastreamento.sql` com a ferramenta de migração.
2. Publicar o código com `MIMO_TIRA_PERSISTENCIA` ativa e o token da MiMo em `MIMO_FRENET_TOKEN`.
3. Vincular a etiqueta de um envio já expedido, consultar as movimentações e comparar com a Frenet. Conferir a leitura como vendedor autorizado e a ausência de edição nesse perfil.

[Referência da consulta de rastreio da Frenet](https://docs.frenet.com.br/reference/trackorder)
