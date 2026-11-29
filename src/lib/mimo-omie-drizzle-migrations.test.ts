import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";

const pasta = "drizzle/migrations";
const migrations = readMigrationFiles({ migrationsFolder: pasta });
const anteriores = migrations.slice(0, -2);
const omie = migrations.slice(-2);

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
    CREATE SCHEMA drizzle;
    CREATE TABLE drizzle.__drizzle_migrations (
      id serial PRIMARY KEY, hash text NOT NULL, created_at numeric
    );
    INSERT INTO drizzle.__drizzle_migrations(hash, created_at) VALUES
      ${anteriores.map((m) => `('${m.hash}', ${m.folderMillis})`).join(",\n")};
  `);
}

async function aplicarLoteAtomico(db: PGlite, falharAoFinal = false) {
  const existentes = await db.query<{ hash: string; created_at: string }>(
    "SELECT hash, created_at::text FROM drizzle.__drizzle_migrations ORDER BY created_at, id",
  );
  const baselineConfere =
    existentes.rows.length === anteriores.length &&
    anteriores.every(
      (migracao, indice) =>
        existentes.rows[indice]?.hash === migracao.hash &&
        Number(existentes.rows[indice]?.created_at) === migracao.folderMillis,
    );
  if (!baselineConfere) {
    throw Error("baseline do journal divergente; reaplicação ou colisão recusada");
  }
  const corpo = omie.flatMap((migracao) => [
    ...migracao.sql,
    `INSERT INTO drizzle.__drizzle_migrations(hash, created_at) VALUES ('${migracao.hash}', ${migracao.folderMillis})`,
  ]);
  try {
    await db.exec(
      [
        "BEGIN",
        "SELECT pg_advisory_xact_lock(68405267106768)",
        "LOCK TABLE drizzle.__drizzle_migrations IN EXCLUSIVE MODE",
        ...corpo,
        ...(falharAoFinal ? ["SELECT 1 FROM public.objeto_inexistente"] : []),
        "COMMIT",
      ].join(";\n"),
    );
  } catch (erro) {
    await db.exec("ROLLBACK").catch(() => undefined);
    throw erro;
  }
}

it("mantém journal e snapshots encadeados com hashes Drizzle", () => {
  expect(migrations[18]?.hash).toBe(
    "eda673bf55ea6bafe0e50916ffb73985b69080e0d7e5aeae4b66133b1e9c566d",
  );
  expect(omie.map((m) => m.folderMillis)).toEqual([1796220000008, 1796220000009]);
  expect(omie.map((m) => m.hash)).toEqual([
    "d16174c6d09624ed8c6ebc3af019c24811b7c56edf2f9ac3d547701b7106efc6",
    "adba62bd4b890c29f9fdd6ca866f9e43aab3f488fb90b947d7c0f4d17e4640ab",
  ]);
  const journal = JSON.parse(readFileSync(`${pasta}/meta/_journal.json`, "utf8"));
  expect(journal.entries.slice(-2)).toMatchObject([
    { idx: 69, when: 1796220000008, tag: "0069_mimo_omie_envio_pedido" },
    { idx: 70, when: 1796220000009, tag: "0070_mimo_omie_confirmacao_manual" },
  ]);
  const anteriorSnapshot = JSON.parse(readFileSync(`${pasta}/meta/0068_snapshot.json`, "utf8"));
  const snapshot67 = JSON.parse(readFileSync(`${pasta}/meta/0069_snapshot.json`, "utf8"));
  const snapshot68 = JSON.parse(readFileSync(`${pasta}/meta/0070_snapshot.json`, "utf8"));
  expect(snapshot67.prevId).toBe(anteriorSnapshot.id);
  expect(snapshot68.prevId).toBe(snapshot67.id);
  for (let idx = 67; idx <= 70; idx++) {
    const snapshot = JSON.parse(readFileSync(`${pasta}/meta/${String(idx).padStart(4, '0')}_snapshot.json`, 'utf8'));
    const previous = JSON.parse(readFileSync(`${pasta}/meta/${String(idx - 1).padStart(4, '0')}_snapshot.json`, 'utf8'));
    expect(snapshot.prevId).toBe(previous.id);
  }
  expect(journal.entries.slice(67, 69).map((e: { tag: string }) => e.tag)).toEqual([
    '0067_mimo_campanha_desenhos', '0068_mimo_agente_envio_em_transito',
  ]);
});

it("aplica 0069/0070 em um lote atômico e recusa repetição", async () => {
  const db = new PGlite();
  try {
    await prepararBase(db);
    await aplicarLoteAtomico(db);
    expect(
      (
        await db.query<{ total: number }>(
          "SELECT count(*)::int AS total FROM drizzle.__drizzle_migrations",
        )
      ).rows,
    ).toEqual([{ total: 71 }]);
    await expect(aplicarLoteAtomico(db)).rejects.toThrow(/reaplicação ou colisão recusada/);
  } finally {
    await db.close();
  }
});

it("desfaz objetos e journal integralmente quando o lote falha ao final", async () => {
  const db = new PGlite();
  try {
    await prepararBase(db);
    await expect(aplicarLoteAtomico(db, true)).rejects.toThrow();
    expect(
      (
        await db.query<{ existe: boolean; total: number }>(`
          SELECT to_regclass('public.mimo_omie_envios') IS NOT NULL AS existe,
            (SELECT count(*)::int FROM drizzle.__drizzle_migrations) AS total
        `)
      ).rows,
    ).toEqual([{ existe: false, total: 69 }]);
  } finally {
    await db.close();
  }
});
