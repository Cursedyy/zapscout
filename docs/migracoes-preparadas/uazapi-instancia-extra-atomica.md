# #80 — gravação atômica de instâncias extras

**SQL preparado, ainda não aplicado.** O usuário autorizou a aplicação em 05/12; ela depende da revisão independente desta variante e da verificação do backup. O aplicativo depende de `uazapi-instancia-extra-atomica.sql`. Sem esse RPC, informa atualização pendente antes de chamar a UAZAPI, sem INSERT como alternativa.

## Correção do diagnóstico e contrato vivo

A consulta de catálogo pelo conector Lovable em 05/12/2026 confirmou no projeto Zapscout `20f307c2-3309-44e4-9aec-4535cdcee2be`, banco `fpylwenjztsddwvznhot`, isolamento READ COMMITTED e o índice existente:

```sql
CREATE UNIQUE INDEX uazapi_instancias_user_tipo_unico
ON public.uazapi_instancias USING btree (user_id, tipo)
WHERE (tipo = ANY (ARRAY['prospeccao'::text, 'secundaria'::text]));
```

O erro 42P10 do ON CONFLICT sem predicado **não comprova ausência de unicidade**. Os testes anteriores sem esse índice e com papel gestor não representavam o schema vivo. O índice parcial impede duplicatas do mesmo slot; não impede um token compartilhado entre atores/tipos. As leituras seguidas de INSERT do aplicativo não garantiam exclusividade nesse segundo caso.

A função comercial viva corresponde à definição da migração 0043, **sem o patch de gestor da 0076**. SHA-256 de `pg_get_functiondef` confirmado no banco e no teste: `843db0f68b20474a32296efbe9deb674c170c06343cd4df7f01b92c735750b2f`.
Ela aceita apenas administrador e mantém as verificações de proprietário, hash e identidade sem ambiguidade. Esta alteração não modifica seus papéis nem aplica 0076. A interface/servidor já ofereciam confirmação a gestor; essa divergência preexistente permanece documentada, sem presumir o papel do solicitante nem ampliar autorização.

## Variante restrita

- Instala apenas o RPC service-only e seus grants. Não cria, remove ou altera índices.
- Preserva todas as linhas legadas, inclusive duplicatas, profiles e referências de conversas. Não depende de limpar as 40 referências observadas na análise operacional.
- Serializa os chamadores participantes com travas transacionais por ator/tipo e candidato, trava a linha atual, revalida referências em extras/profiles e compara o snapshot anterior. O ator é fornecido pelo middleware autenticado.
- Mesmo candidato já persistido no slot retorna a mesma linha, preservando número e status; candidato/snapshot diferente é recusado, sem sobrescrever o vencedor.
- A confirmação comercial continua explícita e passa pelo RPC vivo inalterado.

**Limite:** as travas coordenam quem usa este RPC. Escritores legados fora do protocolo podem introduzir conflito entre slots/tabelas; não há garantia global de token único. A guarda comercial continua recusando identidade ambígua. Criações simultâneas com candidatos diferentes ainda podem consumir vagas antes de uma gravação perder a corrida. Não há exclusão automática nem retry agressivo.

## Aplicação e reversão

1. Confirmar projeto, backup recuperável disponível, contrato vivo, grants e ausência/presença do RPC novo. Não usar a conexão localhost recusada nem o Supabase de outro projeto. Não expor tokens ou DETAIL de erros nos registros.
2. Aplicar pela ferramenta de migrações, após revisão independente. Como o projeto usa `drizzle/migrations`, o conector Lovable exige seu agente para registrar e executar DDL; não executar DDL diretamente com `query_database`.
3. O SQL usa transação, `lock_timeout=5s` e `statement_timeout=60s`. Em falha, interromper e garantir ROLLBACK; não aumentar limites automaticamente. Em retorno incerto, consultar catálogo antes de repetir: o CREATE FUNCTION não é idempotente.
4. Validar definição/grants (somente service_role), PostgREST, índices inalterados, contagens/referências preservadas e hash comercial inalterado. Não chamar RPC de provisionamento com credenciais reais para testar a instalação.
5. Publicação do aplicativo é etapa separada: não confundir migração ou sincronização Git com deploy. A aplicação do SQL isoladamente não corrige o frontend antigo.
6. Em problema posterior, suspender novo provisionamento. Preferir reverter apenas o aplicativo para versão autorizada, retendo o RPC. Nenhuma reversão automática de banco, limpeza de dados ou retorno ao INSERT vulnerável está autorizada aqui.

## Evidência local

`uazapi-instancias-atomicas-db.test.ts` usa dados sintéticos, o índice parcial exato, os tipos atuais e a definição comercial viva (hash acima). Cobre:

- ON CONFLICT sem predicado gera 42P10 mesmo com índice parcial;
- duas chamadas reais do helper após ambas lerem ausência retornam um ID/uma referência, seguidas de confirmação pelo RPC comercial real;
- concorrência entre atores/tipos, candidatos distintos, snapshot antigo, idempotência e preservação do estado conectado;
- candidato em profiles/outro slot, falhas de leitura e grants service-only;
- instalação com duplicatas legadas e 40 referências sintéticas preservadas;
- escritor fora do protocolo pode criar ambiguidade, que a confirmação recusa;
- gestor segue recusado pelo contrato vivo, sem aplicar 0076.

PGlite tem um único backend e serializa comandos: não é um ensaio de contenção entre duas sessões PostgreSQL reais. A serialização entre participantes é implementada pelas travas transacionais no SQL, sem mutex JavaScript.
