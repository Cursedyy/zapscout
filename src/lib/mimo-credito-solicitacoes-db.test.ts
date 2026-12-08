import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const empresa = "10000000-0000-4000-8000-000000000001";
const vendedor = "20000000-0000-4000-8000-000000000001";
const financeiro = "20000000-0000-4000-8000-000000000002";
const pedido = "30000000-0000-4000-8000-000000000001";

it("vendedor pede, financeiro é avisado e só o financeiro atende, uma vez", async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
    CREATE TYPE public.empresa_papel AS ENUM ('administrador','gestor','administrativo','vendedor');
    CREATE TABLE public.empresas (id uuid PRIMARY KEY);
    CREATE TABLE public.empresa_membros (empresa_id uuid, user_id uuid, papel public.empresa_papel, ativo boolean);
    CREATE TABLE public.notificacoes (user_id uuid, tipo text, titulo text, descricao text, link text);
    CREATE TABLE public.mimo_analises_credito (id uuid PRIMARY KEY, empresa_id uuid);
    CREATE TABLE public.mimo_analises_credito_eventos (empresa_id uuid);
    CREATE FUNCTION public.tem_papel_empresa(uuid, uuid, public.empresa_papel[]) RETURNS boolean LANGUAGE sql AS
      'SELECT EXISTS (SELECT 1 FROM public.empresa_membros WHERE empresa_id=$1 AND user_id=$2 AND papel = ANY($3))';
    CREATE FUNCTION public.mimo_credito_papel_ator(uuid, uuid, public.empresa_papel[]) RETURNS text LANGUAGE plpgsql AS
      $f$ BEGIN IF NOT public.tem_papel_empresa($1,$2,$3) THEN RAISE EXCEPTION 'ACESSO_NEGADO'; END IF; RETURN 'x'; END $f$;
    CREATE FUNCTION public.mimo_credito_nome_ator(uuid) RETURNS text LANGUAGE sql AS $f$ SELECT 'Pessoa'::text $f$;
    INSERT INTO public.empresas VALUES ('${empresa}');
    INSERT INTO auth.users VALUES ('${vendedor}'), ('${financeiro}');
    INSERT INTO public.empresa_membros VALUES ('${empresa}','${vendedor}','vendedor',true),
      ('${empresa}','${financeiro}','administrativo',true);
  `);
  const sql = readFileSync("docs/migracoes-preparadas/mimo-credito-solicitacoes.sql", "utf8");
  await db.exec(sql);
  await db.exec(sql);
  await db.query(
    "SELECT public.mimo_credito_solicitar($1,$2,$3,'Cliente Sintético','53 90000-0000',250000)",
    [empresa, vendedor, pedido],
  );
  const aviso = await db.query<{ user_id: string }>("SELECT user_id FROM public.notificacoes");
  expect(aviso.rows.map((x) => x.user_id)).toEqual([financeiro]);
  const atender = (ator: string) =>
    db.query(
      "SELECT public.mimo_credito_solicitacao_atender($1,$2,$3,NULL,'Cliente pagou no Pix')",
      [empresa, ator, pedido],
    );
  await expect(atender(vendedor)).rejects.toThrow("ACESSO_NEGADO");
  await atender(financeiro);
  await expect(atender(financeiro)).rejects.toThrow("CONFLITO_VERSAO");
  await db.close();
});
