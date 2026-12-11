import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, it } from "vitest";

const db = new PGlite();
const empresa = crypto.randomUUID(),
  v1 = crypto.randomUUID(),
  v2 = crypto.randomUUID();

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE empresas(id uuid PRIMARY KEY);
    CREATE TABLE mimo_whatsapp_vinculos(id uuid PRIMARY KEY, empresa_id uuid);
    INSERT INTO empresas VALUES ('${empresa}');
    INSERT INTO mimo_whatsapp_vinculos VALUES ('${v1}','${empresa}'),('${v2}','${empresa}');
  `);
  await db.exec(readFileSync("drizzle/migrations/0092_mimo_aquecimento_disparo.sql", "utf8"));
});

const inserir = (de: string, para: string, estado = "agendada") =>
  db.query(
    `INSERT INTO mimo_aquecimento_mensagens(empresa_id,conversa,passo,de_vinculo,para_vinculo,texto,estado)
     VALUES ($1,gen_random_uuid(),1,$2,$3,'Bom dia!',$4)`,
    [empresa, de, para, estado],
  );

it("só o servidor acessa as tabelas do aquecimento", async () => {
  for (const papel of ["anon", "authenticated"]) {
    await db.exec(`SET ROLE ${papel}`);
    await expect(db.query("SELECT * FROM mimo_aquecimento_mensagens")).rejects.toThrow(
      /permission/,
    );
    await expect(db.query("SELECT * FROM mimo_aquecimento_disparo")).rejects.toThrow(/permission/);
    await db.exec("RESET ROLE");
  }
  await db.exec("SET ROLE service_role");
  await db.query(
    "INSERT INTO mimo_aquecimento_disparo(empresa_id,ativo,ate) VALUES ($1,true,'2026-12-18')",
    [empresa],
  );
  await inserir(v1, v2);
  await db.exec("RESET ROLE");
});

it("um chip não conversa consigo mesmo e o estado é validado", async () => {
  await expect(inserir(v1, v1)).rejects.toThrow(/check/);
  await expect(inserir(v1, v2, "qualquer")).rejects.toThrow(/check/);
});

it("a migração pode ser aplicada de novo", async () => {
  await db.exec(readFileSync("drizzle/migrations/0092_mimo_aquecimento_disparo.sql", "utf8"));
});
