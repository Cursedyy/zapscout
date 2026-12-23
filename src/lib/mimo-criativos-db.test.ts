import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const MIMO = "00000000-0000-4000-8000-000000000001";
const ARTE = "00000000-0000-4000-8000-0000000000a1";

it("só quem abre o gerador lê e grava a memória, e ninguém reescreve a receita", async () => {
  const db = new PGlite();
  const como = (cargo: string) =>
    db.exec(`RESET ROLE; SET app.cargo = '${cargo}'; SET ROLE authenticated`);
  const inserir = (id: string) =>
    db.query(
      "INSERT INTO mimo_criativos(id,empresa_id,pedido,ajuste,criativo) VALUES ($1,$2,'lojistas',false,'{}')",
      [id, MIMO],
    );
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE TYPE empresa_papel AS ENUM ('administrador','gestor','marketing','lider_marketing','vendedor');
      CREATE TABLE empresas(id uuid PRIMARY KEY); INSERT INTO empresas VALUES ('${MIMO}');
      CREATE TABLE auth.users(id uuid PRIMARY KEY); INSERT INTO auth.users VALUES ('${MIMO}');
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '${MIMO}'::uuid $$;
      CREATE FUNCTION tem_papel_empresa(uuid, uuid, empresa_papel[]) RETURNS boolean LANGUAGE sql
      AS $$ SELECT current_setting('app.cargo')::empresa_papel = ANY($3) $$;`);
    const sql = readFileSync("drizzle/migrations/0113_mimo_criativos_memoria.sql", "utf8");
    await db.exec(sql);
    await db.exec(sql); // aplicar duas vezes não quebra
    await como("marketing");
    await inserir(ARTE);
    await db.query("UPDATE mimo_criativos SET usado_em = now() WHERE id = $1", [ARTE]);
    expect(
      (await db.query("SELECT 1 FROM mimo_criativos WHERE usado_em IS NOT NULL")).rows,
    ).toHaveLength(1);
    await expect(db.query("UPDATE mimo_criativos SET criativo = '{}'")).rejects.toThrow(
      "permission denied",
    );
    await expect(db.query("DELETE FROM mimo_criativos")).rejects.toThrow("permission denied");
    await como("vendedor");
    expect((await db.query("SELECT 1 FROM mimo_criativos")).rows).toHaveLength(0);
    await expect(inserir("00000000-0000-4000-8000-0000000000a2")).rejects.toThrow(
      "row-level security",
    );
  } finally {
    await db.close();
  }
});
