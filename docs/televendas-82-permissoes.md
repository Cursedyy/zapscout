# #82 — privilégios dos objetos novos da DRE

Correção preparada em 05/12/2026, **não aplicada**. Complementa o mapeamento do #82;
não substitui nem altera o plano operacional do revisor. Nenhum dado real utilizado.

## Evidência e contrato da plataforma

O preflight independente de 20:14–20:21 UTC registrou no alvo Cloud
`fpylwenjztsddwvznhot` default ACL de postgres/public/tabelas concedendo SELECT e
INSERT a `sandbox_exec`, papel LOGIN, BYPASSRLS, não superuser, com USAGE em public.
As tabelas/RPCs da DRE ainda estavam ausentes. Fonte: delegação de preflight do #82,
documento `plano-operacional-televendas-82.md`, consultas 2, 3 e 6. Esses resultados
foram recebidos do revisor; esta rodada não fez consultas nem INSERTs remotos.

A documentação oficial do [backend Lovable](https://docs.lovable.dev/features/cloud)
descreve a infraestrutura gerenciada baseada em Supabase. A [documentação de segurança](https://docs.lovable.dev/features/security)
atribui ao desenvolvedor responsabilidade pela proteção de dados. Nas páginas e
busca oficial consultadas nesta rodada, não foi localizado contrato específico de
`sandbox_exec` que exija leitura de custos ou escrita direta nas novas tabelas da DRE.
Isso é uma **lacuna documental**, não prova de que o papel seja dispensável para a
plataforma inteira. Não foi usada descrição de terceiros como contrato oficial.

O comportamento dos defaults e grants é documentado pelo PostgreSQL:
[ALTER DEFAULT PRIVILEGES](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html),
[privilégios](https://www.postgresql.org/docs/17/ddl-priv.html),
[RLS e BYPASSRLS](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) e
[privilégios efetivos e associação a papéis](https://www.postgresql.org/docs/17/functions-info.html).
Revogar só PUBLIC e os papéis usuais não remove grants explícitos de outros papéis;
RLS não limita um papel BYPASSRLS que já tenha SELECT/INSERT.

Não há necessidade funcional desse papel no código da DRE: leituras usam o cliente
autenticado e escritas usam o serviço verificado. A política abaixo retira acesso
apenas aos objetos novos. Se uma ferramenta da plataforma depender desse acesso,
suas operações sobre a DRE ficarão negadas; não se deve reabrir acesso financeiro
silenciosamente. O coordenador deve obter um requisito técnico concreto e revisão
de alternativa restrita antes de mudar essa política. Não é uma decisão a delegar
ao CEO por suposição.

## Política explícita

| Papel | Tabelas meses/histórico | RPC gravar | Helper verificar |
| --- | --- | --- | --- |
| authenticated | SELECT, sujeito à RLS de gestão ativa da MiMo | Negado | Negado |
| service_role | SELECT; nenhuma escrita direta | EXECUTE; ator e associação revalidados | Negado |
| anon / PUBLIC | Sem acesso | Negado | Negado |
| sandbox_exec / grupos com defaults extras | Sem acesso | Negado | Negado |
| Proprietário dos objetos / superuser | Administração confiável, fora do bloqueio de usuário | Administração | Administração |

O SQL reconstrói ACLs **somente** em `mimo_televendas_meses`,
`mimo_televendas_historico`, `mimo_televendas_gravar` e `mimo_televendas_verificar`.
Enumera todos os destinatários dos grants originados pelos defaults, inclusive
grupos, retira os grants não pertencentes ao proprietário e PUBLIC, e concede
novamente apenas a política acima. A mesma limpeza cobre defaults de funções,
incluindo o EXECUTE público padrão. Tudo ocorre na transação de criação, antes do
commit; não há objeto novo parcialmente liberado entre etapas.

Não altera `sandbox_exec`, grupos, associações, ALTER DEFAULT PRIVILEGES, schema,
objetos alheios, journal ou cursor. Se o papel técnico não existir, a criação
continua normalmente, ainda limpando grants de outros papéis.

Após reconstruir ACLs, verifica permissões **efetivas** dos papéis de aplicação.
Para sandbox_exec verifica também todos os papéis dos quais é membro, inclusive
NOINHERIT (potencial SET ROLE). Associação que alcança proprietário, papéis do app
ou papéis globais como pg_read_all_data/pg_write_all_data aborta a transação. O teste
MEMBER é conservador: pode exigir revisão mesmo se uma associação tiver SET FALSE.
Não corrige o grafo global de papéis automaticamente.

Proprietário/postgres e superuser continuam capazes de administrar e reatribuir
privilégios; não se promete proteção contra esse limite de confiança. Alterações
posteriores de grants/heranças exigem nova checagem operacional. O pacote não pode
impedir um administrador confiável de mudar sua política depois de aplicado.

## Ensaios locais e bytes do pacote

O SQL real foi executado em PGlite com fixtures sintéticas. Os oito testes de
`src/lib/mimo-televendas-db.test.ts` passaram, abrangendo:

- Presença e ausência de sandbox_exec; LOGIN/BYPASSRLS e defaults SELECT/INSERT reais
  equivalentes, acrescidos de grupo com ALL em tabelas e EXECUTE em funções.
- Matriz has_table_privilege/has_function_privilege após o SQL e ACL nominal das
  tabelas: apenas SELECT de authenticated/service_role além do proprietário.
- INSERT/UPDATE/DELETE diretos negados nas duas tabelas para sandbox_exec, anon,
  authenticated e service_role; SELECT de custos negado ao papel técnico/anon;
  helper negado a todos esses papéis e RPC negada fora de service_role.
- RPC legítima com gestor e administrador, validação, revisão, conflito otimista,
  histórico preservado e leitura authenticated filtrada por papel/empresa.
- Recusa transacional de herança NOINHERIT via authenticated, service_role,
  pg_read_all_data, pg_write_all_data e postgres; objetos novos revertidos e
  associações originais intactas.
- Defaults globais/schema, acesso técnico a uma tabela/função alheia, atributo
  BYPASSRLS e associação a grupo permanecem intactos.

Comando: `npx vitest run src/lib/mimo-televendas-db.test.ts`.
TypeScript (`tsc --noEmit`) e ESLint do arquivo de testes também passaram.
Hash SHA-256 do SQL versionado em LF: **21220d1958c17d209e70234ca8cfd3d1805ae86748c65dea99fde2cc51623984**.
Tamanho: **15.417 bytes**, sem CRLF. Hash obtido dos bytes do objeto Git/index, não
de texto convertido pelo terminal. Substitui o hash anterior
`29c4af8182e01f623e902213e986b39f30572799d2da81e8f648a69c7439b9f2`.

## Liberação ainda pendente

Exige revisão independente deste delta e nova checagem de compatibilidade antes de
qualquer aplicação. Continuam pendentes a confirmação atual de backup, identidade
do executor/proprietário, permissões/heranças vivas, homologação autorizada,
regularização do histórico compartilhado ou executor isolado suportado e prova do
release publicado/de retorno. O SQL segue em `docs/migracoes-preparadas`, fora do
journal. Nenhuma aplicação, alteração de configuração, merge ou publicação ocorreu.
