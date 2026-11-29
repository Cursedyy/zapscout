import { readFileSync } from "node:fs";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const migrations = readMigrationFiles({ migrationsFolder: "drizzle/migrations" });
const baseline = migrations.slice(0, 69);
const omie = migrations.slice(69, 71);
const rollback = readFileSync("docs/migracoes-preparadas/mimo-omie-confirmacao-manual-rollback.sql", "utf8");

async function prepararBase(db: PGlite) {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE public.empresas(id uuid PRIMARY KEY);
    CREATE TABLE public.mimo_tira_pedidos (
      id uuid PRIMARY KEY, empresa_id uuid, lead_id uuid, versao integer,
      status text, documento jsonb, pix jsonb
    );
    CREATE FUNCTION public.mimo_tira_ator(uuid,uuid,uuid,boolean) RETURNS text LANGUAGE sql AS
      $$ SELECT 'administrador'::text $$;
    CREATE FUNCTION public.mimo_tira_status(uuid,uuid,uuid,integer,text,text,text)
    RETURNS public.mimo_tira_pedidos LANGUAGE sql AS
      $$ UPDATE public.mimo_tira_pedidos SET status=$5, versao=versao+1
        WHERE id=$3 AND versao=$4 RETURNING * $$;
    INSERT INTO public.mimo_tira_pedidos(id,versao,status,documento)
      VALUES ('10000000-0000-4000-8000-000000000001',1,'confirmado','{}');
    CREATE SCHEMA drizzle;
    CREATE TABLE drizzle.__drizzle_migrations (
      id serial PRIMARY KEY, hash text NOT NULL, created_at numeric
    );
  `);
  for (const m of baseline) {
    await db.query("INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ($1,$2)", [m.hash, m.folderMillis]);
  }
}

async function aplicarOmie(db: PGlite) {
  for (const m of omie) {
    await db.exec(m.sql.join(";\n"));
    await db.query("INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ($1,$2)", [m.hash, m.folderMillis]);
  }
}

async function estado(db: PGlite) {
  return {
    journal: (await db.query("SELECT id,hash,created_at::text FROM drizzle.__drizzle_migrations ORDER BY id")).rows,
    pedidos: (await db.query("SELECT * FROM public.mimo_tira_pedidos ORDER BY id")).rows,
    relacoes: (await db.query(`SELECT c.relname,c.relkind,c.relrowsecurity,c.relacl::text
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' ORDER BY c.relname`)).rows,
    funcoes: (await db.query(`SELECT p.proname,pg_get_functiondef(p.oid) AS definicao,p.proacl::text
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' ORDER BY p.proname`)).rows,
    triggers: (await db.query(`SELECT t.tgname,pg_get_triggerdef(t.oid) AS definicao
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY t.tgname`)).rows,
  };
}

it("aplica 0069/0070 e rollback restaura objetos, pedidos e journal ao baseline 0068", async () => {
  const db = new PGlite();
  try {
    await prepararBase(db);
    const antes = await estado(db);
    expect(antes.journal).toHaveLength(69);
    await aplicarOmie(db);
    expect((await estado(db)).journal).toHaveLength(71);
    expect((await db.query("SELECT to_regclass('public.mimo_omie_envios') IS NOT NULL AS existe")).rows).toEqual([{ existe: true }]);
    await db.exec(rollback);
    expect(await estado(db)).toEqual(antes);
    // Missing target journal rows are harmless on a repeated rollback.
    await db.exec(rollback);
    expect(await estado(db)).toEqual(antes);
  } finally {
    await db.close();
  }
});

it("remove apenas hashes Omie presentes e preserva linhas não relacionadas", async () => {
  const db = new PGlite();
  try {
    await prepararBase(db);
    await aplicarOmie(db);
    await db.query("DELETE FROM drizzle.__drizzle_migrations WHERE hash=$1", [omie[0].hash]);
    await db.query("INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ('outra-migracao',1796220000010)");
    const esperado = (await estado(db)).journal.filter((m: any) => m.hash !== omie[1].hash);
    await db.exec(rollback);
    expect((await estado(db)).journal).toEqual(esperado);
  } finally {
    await db.close();
  }
});

it("falha ao limpar o journal desfaz também os DROP do rollback", async () => {
  const db = new PGlite();
  try {
    await prepararBase(db);
    await aplicarOmie(db);
    await db.exec(`
      CREATE FUNCTION drizzle.impedir_delete() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'falha simulada no journal'; END $$;
      CREATE TRIGGER impedir_delete BEFORE DELETE ON drizzle.__drizzle_migrations
        FOR EACH ROW EXECUTE FUNCTION drizzle.impedir_delete();
    `);
    const antes = await estado(db);
    await expect(db.exec(rollback)).rejects.toThrow(/falha simulada no journal/);
    await db.exec("ROLLBACK");
    expect(await estado(db)).toEqual(antes);
  } finally {
    await db.close();
  }
});
