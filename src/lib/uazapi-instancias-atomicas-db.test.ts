import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({
  orphan: vi.fn(),
  connect: vi.fn(),
  webhook: vi.fn(),
  init: vi.fn(),
}));
vi.mock("./whatsapp.functions", () => ({
  publicWebhookUrl: () => "https://example.invalid/webhook",
}));
vi.mock("./uazapi.server", async (original) => ({
  ...(await original<typeof import("./uazapi.server")>()),
  uazTokenInstanciaNaoPareada: provider.orphan,
  uazConnect: provider.connect,
  uazUpdateWebhook: provider.webhook,
  uazInitInstance: provider.init,
}));
import { garantirInstanciaExtra } from "./uazapi-instancias.server";

const A = "20000000-0000-4000-8000-000000000001";
const B = "20000000-0000-4000-8000-000000000002";
const E = "10000000-0000-4000-8000-000000000001";
const read = (file: string) => readFileSync(file, "utf8");
const prepared = read("docs/migracoes-preparadas/uazapi-instancia-extra-atomica.sql");
type Row = { id: string; token: string | null; status: string; numero: string | null };
let db: PGlite;

async function fixture(atomic = true) {
  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE profiles(id uuid PRIMARY KEY, uazapi_instance_token text);
    CREATE TABLE empresas(id uuid PRIMARY KEY, slug text, ativa boolean);
    CREATE TABLE empresa_membros(empresa_id uuid, user_id uuid, papel text, ativo boolean);
    CREATE TABLE mimo_whatsapp_vinculos(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, owner_id uuid,
      instancia_id uuid, numero_comercial text, token_sha256 text UNIQUE, finalidade text,
      ativo boolean, confirmado_por uuid, confirmado_em timestamptz DEFAULT now()
    );
    CREATE TABLE mimo_whatsapp_diagnosticos(empresa_id uuid, vinculo_id uuid, codigo text);
    CREATE FUNCTION mimo_normalizar_telefone(text) RETURNS text LANGUAGE sql AS $$ SELECT $1 $$;
  `);
  // Exact table DDL, except the missing legacy constraint described in #80.
  const ddl = read("supabase/migrations/20260714120000_ia_engine_hardening.sql")
    .match(/CREATE TABLE public\.uazapi_instancias \([\s\S]*?\n\);/)![0]
    .replace(/,\s*UNIQUE \(user_id, tipo\)/, "");
  await pg.exec(ddl);
  const canonical = read("drizzle/migrations/0043_mimo_comercial_numeros_avisos.sql");
  await pg.exec(
    canonical.slice(
      canonical.indexOf("CREATE FUNCTION public.mimo_comercial_vincular"),
      canonical.indexOf("-- Replace commercial core"),
    ),
  );
  // Apply the actual later role patch to that real function (0076), retaining its identity guard.
  const later = read("drizzle/migrations/0076_mimo_whatsapp_fechamento_por_ator.sql");
  await pg.exec(later.slice(later.lastIndexOf("DO $migration$")));
  if (atomic) await pg.exec(prepared);
  await seed(pg);
  return pg;
}

async function seed(pg: PGlite) {
  await pg.exec(`RESET ROLE;
    INSERT INTO auth.users VALUES ('${A}'), ('${B}');
    INSERT INTO profiles(id) VALUES ('${A}'), ('${B}');
    INSERT INTO empresas VALUES ('${E}', 'mimo', true);
    INSERT INTO empresa_membros VALUES ('${E}', '${A}', 'administrador', true), ('${E}', '${B}', 'gestor', true);
  `);
}

async function save(
  pg: PGlite,
  actor: string,
  token: string | null,
  previous: Row | null = null,
  tipo = "secundaria",
) {
  return (
    await pg.query<{ r: Row | null }>(
      "SELECT public.uazapi_instancia_extra_obter_ou_salvar($1,$2,$3,$4,$5) r",
      [actor, tipo, token, previous?.id ?? null, previous?.token ?? null],
    )
  ).rows[0].r;
}

async function confirm(pg: PGlite, row: Row, actor = A) {
  return pg.query(
    "SELECT mimo_comercial_vincular($1,$2,$3,encode(sha256(convert_to($4,'UTF8')),'hex'),'5511999999999','fechamento') id",
    [E, actor, row.id, row.token],
  );
}

beforeAll(async () => {
  db = await fixture();
}, 60000);
afterAll(async () => {
  await db?.close();
});
beforeEach(async () => {
  vi.resetAllMocks();
  await db.exec(
    "RESET ROLE; TRUNCATE mimo_whatsapp_diagnosticos, mimo_whatsapp_vinculos, uazapi_instancias, profiles, empresa_membros, empresas, auth.users CASCADE;",
  );
  await seed(db);
  provider.connect.mockResolvedValue({ status: "connecting", qrcode: "sintetico" });
});

it("reproduz o bloqueio canônico com duas referências legadas ao mesmo token", async () => {
  const legacy = await fixture(false);
  try {
    const inserted = await Promise.all(
      [1, 2].map(() =>
        legacy.query<Row>(
          "INSERT INTO uazapi_instancias(user_id,tipo,token) VALUES($1,'secundaria','token-orfao') RETURNING id,token,status,numero",
          [A],
        ),
      ),
    );
    await expect(confirm(legacy, inserted[0].rows[0])).rejects.toThrow("Identidade ambígua");
    // Installing the safety index must refuse duplicates; never silently delete them.
    await expect(legacy.exec(prepared)).rejects.toThrow(/unique index/);
    await legacy.exec("ROLLBACK");
    expect((await legacy.query("SELECT id FROM uazapi_instancias")).rows).toHaveLength(2);
  } finally {
    await legacy.close();
  }
}, 60000);

it("duas chamadas reais do helper adotam a mesma órfã uma única vez e o RPC canônico confirma", async () => {
  let arrived = 0;
  let release!: () => void;
  const bothReadEmpty = new Promise<void>((resolve) => {
    release = resolve;
  });
  provider.orphan.mockImplementation(async () => {
    if (++arrived === 2) release();
    await bothReadEmpty;
    return "token-orfao";
  });
  // Separate facades model two application processes; all persistence runs the real SQL.
  // PGlite serializes SQL statements on one backend; PostgreSQL's transaction advisory
  // locks and unique index are the cross-process guarantee, not a JavaScript mutex.
  const client = () =>
    ({
      rpc: async (_name: string, p: Record<string, string | null>) => {
        try {
          return {
            data: (
              await db.query<{ r: Row }>(
                "SELECT uazapi_instancia_extra_obter_ou_salvar($1,$2,$3,$4,$5) r",
                [p._ator, p._tipo, p._token, p._anterior_id, p._anterior_token],
              )
            ).rows[0].r,
            error: null,
          };
        } catch (error) {
          return { data: null, error };
        }
      },
    }) as unknown as Parameters<typeof garantirInstanciaExtra>[0];
  await db.exec("SET ROLE service_role");
  const result = await Promise.all([
    garantirInstanciaExtra(client(), A, "secundaria"),
    garantirInstanciaExtra(client(), A, "secundaria"),
  ]);
  expect(result[0].id).toBe(result[1].id);
  expect(provider.init).not.toHaveBeenCalled();
  await db.exec("RESET ROLE");
  const rows = (await db.query<Row>("SELECT id,token,status,numero FROM uazapi_instancias")).rows;
  expect(rows).toHaveLength(1);
  expect(rows[0].token).toBe("token-orfao");
  await db.exec("SET ROLE service_role");
  expect((await confirm(db, rows[0])).rows).toHaveLength(1);
});

it("a mesma credencial concorrente em dois usuários ou tipos tem um único vencedor", async () => {
  for (const differentUser of [true, false]) {
    await db.exec("RESET ROLE; TRUNCATE uazapi_instancias");
    const results = await Promise.allSettled([
      save(db, A, "token-comum"),
      save(
        db,
        differentUser ? B : A,
        "token-comum",
        null,
        differentUser ? "secundaria" : "prospeccao",
      ),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(
      (await db.query("SELECT id FROM uazapi_instancias WHERE token='token-comum'")).rows,
    ).toHaveLength(1);
  }
});

it("candidatos diferentes concorrentes nunca sobrescrevem o vencedor do mesmo slot", async () => {
  const results = await Promise.allSettled([save(db, A, "token-1"), save(db, A, "token-2")]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await db.query("SELECT id FROM uazapi_instancias")).rows).toHaveLength(1);
});

it("retentativa idempotente preserva número/status e substituição exige snapshot atual", async () => {
  const old = (await save(db, A, "token-antigo"))!;
  const current = (await save(db, A, "token-novo", old))!;
  await db.query(
    "UPDATE uazapi_instancias SET status='connected',numero='5511999999999' WHERE id=$1",
    [current.id],
  );
  expect(await save(db, A, "token-novo", old)).toMatchObject({
    id: old.id,
    status: "connected",
    numero: "5511999999999",
  });
  await expect(save(db, A, "token-terceiro", old)).rejects.toThrow("A conexão mudou");
});

it("revalida referências em profiles, mesmo após a leitura inicial do slot", async () => {
  expect(await save(db, A, null)).toBeNull();
  await db.query("UPDATE profiles SET uazapi_instance_token='token-reivindicado' WHERE id=$1", [B]);
  await expect(save(db, A, "token-reivindicado")).rejects.toThrow("Identidade ambígua");
  expect((await db.query("SELECT id FROM uazapi_instancias")).rows).toHaveLength(0);
});

it("índice protege contra INSERT legado fora do RPC", async () => {
  await save(db, A, "token-unico");
  await expect(
    db.query(
      "INSERT INTO uazapi_instancias(user_id,tipo,token) VALUES($1,'secundaria','token-unico')",
      [B],
    ),
  ).rejects.toThrow(/unique constraint/);
});

it.each(["anon", "authenticated"])("%s não pode executar a operação service-only", async (role) => {
  await db.exec(`SET ROLE ${role}`);
  await expect(save(db, A, "token-negado")).rejects.toThrow(/permission denied/);
});

it("recusa ator inexistente, tipo indevido e token vazio", async () => {
  await expect(save(db, "20000000-0000-4000-8000-000000000099", "t")).rejects.toThrow(
    "Acesso negado",
  );
  await expect(save(db, A, "t", null, "comercial_1")).rejects.toThrow("Identidade inválida");
  await expect(save(db, A, " ")).rejects.toThrow("Identidade inválida");
});
