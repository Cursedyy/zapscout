import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, it } from "vitest";

const db = new PGlite();
const empresa = crypto.randomUUID(),
  admin = crypto.randomUUID(),
  gestor = crypto.randomUUID();
const reservar = (ator: string, slot: string) =>
  db.query<{ r: { id: string; criada: boolean } }>(
    "SELECT public.mimo_comercial_auxiliar_reservar($1,$2,$3) r",
    [empresa, ator, slot],
  );

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE empresas(id uuid PRIMARY KEY, slug text, ativa boolean);
    CREATE TABLE empresa_membros(empresa_id uuid, user_id uuid, ativo boolean, papel text);
    CREATE TABLE uazapi_instancias(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, tipo text,
      nome text, status text, token text,
      CONSTRAINT uazapi_instancias_tipo_check CHECK (tipo IN ('prospeccao','secundaria','principal','pool','comercial_1','comercial_2','comercial_3')));
    INSERT INTO empresas VALUES ('${empresa}','mimo',true);
    INSERT INTO empresa_membros VALUES ('${empresa}','${admin}',true,'administrador'),('${empresa}','${gestor}',true,'gestor');
    INSERT INTO uazapi_instancias(user_id,tipo,nome,status) VALUES ('${admin}','comercial_1','comercial_1','disconnected'),('${admin}','principal','p','connected');
  `);
  await db.exec(readFileSync("drizzle/migrations/0093_mimo_disparo_100_chips.sql", "utf8"));
});

it("o administrador reserva espaços do comercial_4 ao comercial_100", async () => {
  for (const slot of ["comercial_4", "comercial_57", "comercial_100"]) {
    const r = await reservar(admin, slot);
    expect(r.rows[0].r.criada).toBe(true);
  }
  expect((await reservar(admin, "comercial_57")).rows[0].r.criada).toBe(false);
  expect((await reservar(admin, "comercial_1")).rows[0].r.criada).toBe(false);
});

it("fora da faixa, nomes estranhos e quem não é administrador são recusados", async () => {
  for (const slot of [
    "comercial_0",
    "comercial_101",
    "comercial_01",
    "principal",
    "comercial_1; x",
  ])
    await expect(reservar(admin, slot)).rejects.toThrow("Acesso negado");
  await expect(reservar(gestor, "comercial_5")).rejects.toThrow("Acesso negado");
});

it("a regra do campo tipo aceita os tipos antigos e recusa espaço fora da faixa", async () => {
  await db.query("INSERT INTO uazapi_instancias(user_id,tipo) VALUES ($1,'pool')", [admin]);
  await expect(
    db.query("INSERT INTO uazapi_instancias(user_id,tipo) VALUES ($1,'comercial_101')", [admin]),
  ).rejects.toThrow(/check/);
});

it("a migração pode ser aplicada de novo", async () => {
  await db.exec(readFileSync("drizzle/migrations/0093_mimo_disparo_100_chips.sql", "utf8"));
});
