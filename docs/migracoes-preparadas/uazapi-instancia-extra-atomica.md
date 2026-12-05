# #80 — gravação atômica de instâncias extras

**Preparado, não aplicado.** A versão do aplicativo que usa este RPC depende de
`uazapi-instancia-extra-atomica.sql`. A publicação funcional está bloqueada até
verificação do backup, avaliação das duplicatas existentes e autorização para
aplicar o SQL pela ferramenta de migrações. Este arquivo não autoriza aplicação.

## Causa e contrato canônico

A revisão de `cdea44c3` reproduziu duas requisições que consultam a ausência de um
token, adotam a mesma instância órfã e inserem duas referências. A seleção da linha
mais recente não resolve a ambiguidade.

O contrato usado nos testes vem da função real `mimo_comercial_vincular` em
`drizzle/migrations/0043_mimo_comercial_numeros_avisos.sql`, com a alteração de
papéis da migração `0076_mimo_whatsapp_fechamento_por_ator.sql`. A confirmação exige
uma única referência ao token em `uazapi_instancias` e nenhuma em `profiles`.
Essa guarda não foi modificada. O DDL original da tabela está em
`supabase/migrations/20260714120000_ia_engine_hardening.sql`: inclui a chave
primária `id` e `UNIQUE(user_id,tipo)`, mas não `UNIQUE(token)`.

O cenário legado testado remove apenas `UNIQUE(user_id,tipo)`, conforme o erro
`ON CONFLICT` observado em produção. Não houve introspecção remota de constraints
ou da definição atual do RPC nesta rodada; os arquivos acima são o contrato
versionado, não uma certificação do schema vivo.

## Alteração preparada

- Índice único parcial para tokens não nulos em `uazapi_instancias`, protegendo
  inclusive inserções/atualizações fora do novo RPC. Tokens nulos continuam
  permitidos. Não altera a constraint de usuário/tipo.
- RPC `uazapi_instancia_extra_obter_ou_salvar`, executável apenas por `service_role`.
  O servidor passa o ator verificado pelo middleware, nunca pelo formulário.
- A chamada sem candidato lê a conexão atual e verifica a disponibilidade da
  atualização antes de qualquer chamada ao provedor. Se o RPC estiver ausente,
  o aplicativo informa a atualização pendente; não usa INSERT como alternativa.
- A gravação trava usuário/tipo no PostgreSQL, inclusive sem linha existente,
  trava a linha atual e revalida as referências ao candidato dentro da transação.
  Trava por token e índice único protegem tentativas de outros slots/processos.
- Mesmo candidato já persistido para o slot retorna a mesma linha, sem apagar
  número/status. Candidato diferente com snapshot antigo é recusado. A conexão
  comercial continua dependendo da confirmação explícita e do RPC canônico.

O limite de unicidade do novo índice é a tabela `uazapi_instancias`. Referências
em `profiles` são revalidadas no RPC, sem uma nova constraint entre tabelas. O RPC
comercial continua recusando qualquer identidade ambígua causada por escritores
legados de profiles; não se relaxa essa proteção.

## Verificações antes de uma aplicação autorizada

1. Verificar o backup do banco compartilhado e confirmar o schema/definição vivos
   contra o contrato versionado.
2. Avaliar tokens repetidos sem exportar seus valores. Exemplo de leitura:

   ```sql
   SELECT encode(sha256(convert_to(token, 'UTF8')), 'hex') AS token_hash,
          count(*) AS referencias
   FROM public.uazapi_instancias
   WHERE token IS NOT NULL
   GROUP BY token
   HAVING count(*) > 1;
   ```

3. Para cada repetição, verificar proprietário, conversas e vínculos referenciando
   os IDs. A preparação deliberadamente **não escolhe nem apaga uma duplicata**.
   O índice aborta a transação se houver repetição; a resolução dos dados precisa
   de procedimento específico autorizado, preservando referências legítimas.
4. Planejar a aplicação: a criação do índice bloqueia escritas durante a operação.
   O SQL instala índice e RPC na mesma transação e notifica o cache do PostgREST.
5. Após aplicação autorizada, conferir grants e testar com fixtures isoladas;
   publicar o aplicativo somente com a dependência satisfeita. Nunca inserir
   tokens reais em arquivos de teste ou documentação.

## Testes e limites

`uazapi-instancias-atomicas-db.test.ts` executa o SQL preparado e a função canônica
em PGlite, com dados sintéticos e sem UNIQUE(user_id,tipo). Reproduz a recusa antiga,
exercita duas chamadas do helper com uma barreira após ambas lerem ausência,
confirma uma única referência e executa a confirmação comercial posterior. Também
cobre concorrência entre usuários/tipos, candidatos distintos, snapshot antigo,
idempotência, conflitos com profiles, permissões e recusa de migração com duplicatas.

PGlite serializa os comandos num único backend: esse teste não simula dois backends
PostgreSQL reais. A garantia entre processos é implementada por travas transacionais
do PostgreSQL e pelo índice único, não por uma trava em memória no aplicativo.

Criações simultâneas com candidatos distintos ainda podem consumir duas vagas no
provedor antes que uma gravação seja recusada. Não há exclusão automática nem retry
agressivo; a solução não afirma eliminar esse risco residual de capacidade.

Nenhum SQL remoto, alteração UAZAPI, merge ou deploy foi executado nesta rodada.
