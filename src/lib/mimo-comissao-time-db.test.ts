import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

// Dados sintéticos.
const empresa = "00000000-0000-4000-8000-000000000001";
const gestor = "00000000-0000-4000-8000-000000000002";
const vendedor = "00000000-0000-4000-8000-000000000003";
const administrativo = "00000000-0000-4000-8000-000000000004";
const outraEmpresa = "00000000-0000-4000-8000-000000000009";
let db: PGlite;

async function entrar(id: string) {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [id]);
}
const taxas = (versao: number, pix = 300, mes = "2026-01-01") =>
  db.query<{ v: number }>(
    "SELECT public.mimo_comissao_time_definir_taxas($1,$2,$3,$4,300,200,500,500,400) AS v",
    [empresa, mes, versao, pix],
  );
const meta = (versao: number, valor: number | null, quem = vendedor, mes = "2026-01-01") =>
  db.query<{ v: number }>("SELECT public.mimo_comissao_time_definir_meta($1,$2,$3,$4,$5) AS v", [
    empresa,
    quem,
    mes,
    versao,
    valor,
  ]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE SCHEMA auth; CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE TYPE public.empresa_papel AS ENUM ('administrador','gestor','vendedor','administrativo');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE TABLE public.empresas(id uuid PRIMARY KEY, slug text, ativa boolean);
    CREATE TABLE public.empresa_membros(empresa_id uuid, user_id uuid, papel public.empresa_papel, ativo boolean);
    CREATE FUNCTION public.tem_papel_empresa(uuid,uuid,public.empresa_papel[]) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT EXISTS(SELECT 1 FROM public.empresa_membros WHERE empresa_id=$1 AND user_id=$2 AND papel=ANY($3) AND ativo) $$;
    GRANT USAGE ON SCHEMA auth TO authenticated; GRANT SELECT ON empresas,empresa_membros TO authenticated;`);
  await db.query("INSERT INTO empresas VALUES ($1,'mimo',true), ($2,'outra',true)", [
    empresa,
    outraEmpresa,
  ]);
  await db.query(
    "INSERT INTO empresa_membros VALUES ($1,$2,'gestor',true), ($1,$3,'vendedor',true), ($1,$4,'administrativo',true)",
    [empresa, gestor, vendedor, administrativo],
  );
  const sql = await readFile("drizzle/migrations/0078_mimo_comissao_time.sql", "utf8");
  await db.exec(sql);
  await db.exec(sql); // idempotente
  await db.exec("SET ROLE authenticated");
}, 30000);
afterAll(async () => {
  await db?.close();
});

it("grava as taxas combinadas uma única vez e só para a MiMo", async () => {
  await entrar(gestor);
  const r = await db.query(
    "SELECT empresa_id, pix_bps, cartao_bps, boleto_bps, pix_meta_bps, cartao_meta_bps, boleto_meta_bps, versao FROM mimo_comissao_time_taxas",
  );
  expect(r.rows).toEqual([
    {
      empresa_id: empresa,
      pix_bps: 300,
      cartao_bps: 300,
      boleto_bps: 200,
      pix_meta_bps: 500,
      cartao_meta_bps: 500,
      boleto_meta_bps: 400,
      versao: 1,
    },
  ]);
  expect((await db.query("SELECT tipo FROM mimo_comissao_time_historico")).rows).toEqual([
    { tipo: "taxas" },
  ]);
});

it("gestor altera taxas e metas com versão otimista e histórico append-only", async () => {
  await entrar(gestor);
  expect((await taxas(0, 350)).rows[0].v).toBe(1);
  await expect(taxas(0, 360)).rejects.toMatchObject({ code: "40001" });
  expect((await taxas(1, 360)).rows[0].v).toBe(2);
  expect((await meta(0, 1000_00)).rows[0].v).toBe(1);
  expect((await meta(1, null)).rows[0].v).toBe(2);
  await expect(meta(1, 5_00)).rejects.toMatchObject({ code: "40001" });
  const h = await db.query<{ tipo: string; versao: number; alterado_por: string }>(
    "SELECT tipo, versao, alterado_por FROM mimo_comissao_time_historico WHERE alterado_por IS NOT NULL ORDER BY id",
  );
  expect(h.rows.map((x) => [x.tipo, x.versao])).toEqual([
    ["taxas", 1],
    ["taxas", 2],
    ["meta", 1],
    ["meta", 2],
  ]);
  expect(h.rows.every((x) => x.alterado_por === gestor)).toBe(true);
  await expect(db.exec("UPDATE mimo_comissao_time_historico SET versao = 9")).rejects.toMatchObject(
    { code: "42501" },
  );
  await expect(db.exec("DELETE FROM mimo_comissao_time_metas")).rejects.toMatchObject({
    code: "42501",
  });
  await expect(db.exec("UPDATE mimo_comissao_time_taxas SET pix_bps = 0")).rejects.toMatchObject({
    code: "42501",
  });
});

it("recusa valores inválidos, meses fora do dia 1 e vendedor de fora", async () => {
  await entrar(gestor);
  await expect(taxas(0, 5001, "2026-03-01")).rejects.toMatchObject({ code: "22023" });
  await expect(taxas(0, 300, "2026-03-02")).rejects.toMatchObject({ code: "22023" });
  await expect(meta(0, 0, vendedor, "2026-03-01")).rejects.toMatchObject({ code: "22023" });
  await expect(meta(0, 100, administrativo, "2026-03-01")).rejects.toMatchObject({ code: "22023" });
});

it("vendedor, administrativo e anônimo não gravam; administrativo lê, vendedor não", async () => {
  for (const id of [vendedor, administrativo, ""]) {
    await entrar(id);
    await expect(taxas(2, 100)).rejects.toMatchObject({ code: "42501" });
    await expect(meta(2, 100)).rejects.toMatchObject({ code: "42501" });
  }
  await entrar(administrativo);
  expect((await db.query("SELECT 1 FROM mimo_comissao_time_taxas")).rows.length).toBe(2);
  expect((await db.query("SELECT 1 FROM mimo_comissao_time_historico")).rows).toEqual([]);
  await entrar(vendedor);
  expect((await db.query("SELECT 1 FROM mimo_comissao_time_taxas")).rows).toEqual([]);
  expect((await db.query("SELECT 1 FROM mimo_comissao_time_metas")).rows).toEqual([]);
  await db.exec("RESET ROLE; SET ROLE anon");
  await expect(taxas(2, 100)).rejects.toMatchObject({ code: "42501" });
});
