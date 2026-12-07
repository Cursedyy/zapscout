import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { lerHistoricoDre, LINHAS_DRE, MESES_DRE } from "./mimo-dre";

// Dados sintéticos: os valores reais nunca entram no repositório.
const planilha = (): unknown[][] => [
  ["Ano de referência", 2030],
  [null, ...MESES_DRE.flatMap((m) => [m, null])],
  ...LINHAS_DRE.map(([, rotulo], i) => [rotulo, ...Array(22).fill(null), i + 1, i + 101]),
  ["PIS", ...Array(24).fill(0.5)],
  ["Tributos pendentes de preenchimento", ...Array(22).fill(""), 4, 3],
];

it("lê só os meses preenchidos e a primeira ocorrência de cada linha", () => {
  const d = lerHistoricoDre(planilha());
  expect(d.ano).toBe(2030);
  expect(Object.keys(d.meses)).toEqual(["12"]);
  expect(d.meses["12"].orcado).toMatchObject({ receita_bruta: 1, pis: 5, clientes: 43 });
  expect(d.meses["12"].realizado).toMatchObject({ receita_bruta: 101, pis: 105 });
  expect(d.meses["12"].pendentes).toBe(3);
});

it("célula vazia não vira zero e planilha fora do modelo é recusada", () => {
  const p = planilha();
  p[3][24] = "";
  expect(lerHistoricoDre(p).meses["12"].realizado.descontos).toBeNull();
  expect(() => lerHistoricoDre(p.filter((r) => r[0] !== "CMV"))).toThrow("CMV");
  expect(() => lerHistoricoDre([])).toThrow("fora do modelo");
});

it("0084: só a gestão lê e grava", async () => {
  const db = new PGlite();
  const emp = "10000000-0000-4000-8000-000000000001";
  const gestor = "20000000-0000-4000-8000-000000000002";
  const mkt = "20000000-0000-4000-8000-000000000003";
  const como = (id: string) =>
    db.exec(`RESET ROLE; SET request.jwt.claim.sub='${id}'; SET ROLE authenticated;`);
  const salvar = (n: number) =>
    db.query("select public.mimo_dre_planilha_salvar($1,2030,$2)", [emp, { meses: { n } }]);
  const ler = async () =>
    (await db.query<{ dados: unknown }>("select dados from mimo_dre_planilha")).rows.map(
      (r) => r.dados,
    );
  try {
    await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.sub',true)::uuid $$;
 GRANT USAGE ON SCHEMA auth,public TO authenticated;CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor','marketing','administrativo');
 CREATE TABLE empresas(id uuid PRIMARY KEY,slug text,ativa boolean);CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel,ativo boolean);
 CREATE FUNCTION tem_papel_empresa(e uuid,u uuid,p empresa_papel[]) RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE AS $$ SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo AND papel=ANY(p)) $$;
 INSERT INTO empresas VALUES('${emp}','mimo',true);
 INSERT INTO empresa_membros VALUES ('${emp}','${gestor}','gestor',true),('${emp}','${mkt}','marketing',true);`);
    const sql = readFileSync("drizzle/migrations/0084_mimo_dre_planilha.sql", "utf8");
    await db.exec(sql);
    await db.exec(sql);
    await como(gestor);
    await salvar(1);
    await salvar(2);
    expect(await ler()).toEqual([{ meses: { n: 2 } }]);
    await expect(db.query("delete from mimo_dre_planilha")).rejects.toThrow();
    await como(mkt);
    expect(await ler()).toEqual([]);
    await expect(salvar(3)).rejects.toThrow("Acesso negado");
  } finally {
    await db.close();
  }
}, 60000);
