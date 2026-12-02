import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

// Migração 0075: Líder de marketing é gravado como gestor + rótulo, e a Equipe continua mostrando o cargo.
const empresa = "10000000-0000-4000-8000-000000000001";
const admin = "30000000-0000-4000-8000-000000000001";
const lider = "30000000-0000-4000-8000-000000000002";
const outro = "30000000-0000-4000-8000-000000000003";
const novo = "30000000-0000-4000-8000-000000000004";
const sql = (f: string) => readFileSync(`drizzle/migrations/${f}.sql`, "utf8");
let db: PGlite;

const como = (uid: string) => db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`);
const membro = async (uid: string) =>
  (await db.query<{ papel: string; cargo_rotulo: string | null }>(
    "SELECT papel::text, cargo_rotulo FROM public.empresa_membros WHERE user_id = $1", [uid])).rows[0];
const listado = async (uid: string) =>
  (await db.query<{ papel: string }>("SELECT papel::text FROM public.mimo_listar_membros($1) WHERE user_id = $2", [empresa, uid])).rows[0]?.papel;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, nome text);
  `);
  await db.exec(sql("0007_mimo_base_acesso"));
  await db.exec(`
    ALTER TYPE public.empresa_papel ADD VALUE 'marketing';
    ALTER TYPE public.empresa_papel ADD VALUE 'lider_marketing';
    CREATE TABLE public.mimo_leads (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, responsavel_id uuid);
  `);
  await db.exec(sql("0012_mimo_gestao_membros_auditoria"));
  await db.exec(`
    INSERT INTO public.empresas (id, slug, nome) VALUES ('${empresa}', 'mimo', 'MiMo');
    INSERT INTO auth.users VALUES ('${admin}', 'admin@x.com'), ('${lider}', 'lider@x.com'), ('${outro}', 'outro@x.com'), ('${novo}', 'novo@x.com');
    INSERT INTO public.empresa_membros (empresa_id, user_id, papel) VALUES
      ('${empresa}', '${admin}', 'administrador'), ('${empresa}', '${lider}', 'lider_marketing'), ('${empresa}', '${outro}', 'marketing');
  `);
  await db.exec(sql("0075_mimo_lider_marketing_gestor"));
});
afterAll(() => db.close());

it("converte quem já era Líder de marketing em gestor com rótulo, sem mexer no Marketing", async () => {
  expect(await membro(lider)).toEqual({ papel: "gestor", cargo_rotulo: "lider_marketing" });
  expect(await membro(outro)).toEqual({ papel: "marketing", cargo_rotulo: null });
  const r = await db.query<{ ok: boolean }>(
    "SELECT public.tem_papel_empresa($1, $2, ARRAY['administrador','gestor']::public.empresa_papel[]) ok", [empresa, lider]);
  expect(r.rows[0].ok).toBe(true);
  const conversao = await db.query("SELECT 1 FROM public.mimo_auditoria_admin WHERE alvo_user_id = $1 AND acao = 'alteracao_funcao'", [lider]);
  expect(conversao.rows).toHaveLength(0);
});

it("Equipe mostra o cargo Líder de marketing e as trocas de função limpam ou aplicam o rótulo", async () => {
  await como(admin);
  expect(await listado(lider)).toBe("lider_marketing");

  await db.query("SELECT public.mimo_alterar_papel($1, $2, 'gestor')", [empresa, lider]);
  expect(await membro(lider)).toEqual({ papel: "gestor", cargo_rotulo: null });
  expect(await listado(lider)).toBe("gestor");

  await db.query("SELECT public.mimo_alterar_papel($1, $2, 'lider_marketing')", [empresa, outro]);
  expect(await membro(outro)).toEqual({ papel: "gestor", cargo_rotulo: "lider_marketing" });

  await db.query("SELECT public.mimo_alterar_papel($1, $2, 'marketing')", [empresa, outro]);
  expect(await membro(outro)).toEqual({ papel: "marketing", cargo_rotulo: null });

  const trocas = await db.query<{ contexto: { de: string; para: string } }>(
    "SELECT contexto FROM public.mimo_auditoria_admin WHERE acao = 'alteracao_funcao' ORDER BY created_at, id");
  expect(trocas.rows.map((r) => r.contexto)).toEqual(expect.arrayContaining([
    { de: "lider_marketing", para: "gestor" },
    { de: "marketing", para: "lider_marketing" },
    { de: "lider_marketing", para: "marketing" },
  ]));
});

it("convite como Líder de marketing grava gestor com rótulo", async () => {
  await como(admin);
  const r = await db.query<{ r: string }>("SELECT public.mimo_convidar_membro($1, 'novo@x.com', 'lider_marketing') r", [empresa]);
  expect(r.rows[0].r).toBe("adicionado");
  expect(await membro(novo)).toEqual({ papel: "gestor", cargo_rotulo: "lider_marketing" });
});

it("o banco recusa rótulo de Líder fora do papel gestor", async () => {
  await expect(db.exec(`ALTER TABLE public.empresa_membros DISABLE TRIGGER empresa_membros_lider_marketing;
    UPDATE public.empresa_membros SET cargo_rotulo = 'lider_marketing' WHERE user_id = '${outro}';`)).rejects.toThrow();
  await db.exec("ALTER TABLE public.empresa_membros ENABLE TRIGGER empresa_membros_lider_marketing");
});
