import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const empresa = "10000000-0000-4000-8000-000000000001";
const conta = (i: number) => `20000000-0000-4000-8000-${String(i).padStart(12, "0")}`;

it("avisa gestão e administrativo, nunca vendedor, marketing nem quem anexou", async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE TABLE public.empresas (id uuid PRIMARY KEY, slug text, ativa boolean);
    CREATE TABLE public.empresa_membros (empresa_id uuid, user_id uuid, papel text, ativo boolean, cargo_rotulo text);
    CREATE TABLE public.notificacoes (user_id uuid, tipo text, titulo text, descricao text, link text);
    CREATE TABLE public.mimo_analises_credito (empresa_id uuid, cliente_nome text, registrado_por uuid, registrado_por_nome text);
    INSERT INTO public.empresas VALUES ('${empresa}','mimo',true);
  `);
  const membros: [string, boolean, string | null][] = [
    ["administrador", true, null], // 0: quem anexa
    ["administrador", true, null], // 1
    ["gestor", true, null], // 2
    ["administrativo", true, null], // 3
    ["vendedor", true, null],
    ["marketing", true, null],
    ["gestor", true, "lider_marketing"],
    ["gestor", false, null],
  ];
  for (const [i, [papel, ativo, cargo]] of membros.entries()) {
    await db.query("INSERT INTO auth.users VALUES ($1)", [conta(i)]);
    await db.query("INSERT INTO public.empresa_membros VALUES ($1,$2,$3,$4,$5)", [
      empresa,
      conta(i),
      papel,
      ativo,
      cargo,
    ]);
  }
  const sql = readFileSync("docs/migracoes-preparadas/mimo-credito-notificacoes.sql", "utf8");
  await db.exec(sql);
  await db.exec(sql);
  await db.query("INSERT INTO public.mimo_analises_credito VALUES ($1,'Cliente Sintético',$2,'Pessoa')", [
    empresa,
    conta(0),
  ]);
  const r = await db.query<{ user_id: string }>("SELECT user_id FROM public.notificacoes ORDER BY user_id");
  expect(r.rows.map((x) => x.user_id)).toEqual([conta(1), conta(2), conta(3), conta(6)]);
  await db.close();
});
