import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

// Dados 100% sintéticos.
const E = "10000000-0000-4000-8000-000000000001",
  ADM = "20000000-0000-4000-8000-000000000001",
  VEN = "20000000-0000-4000-8000-000000000003",
  U_SP = "30000000-0000-4000-8000-000000000001",
  U_PR = "30000000-0000-4000-8000-000000000002";
let db: PGlite;
let REP = "";
let INATIVO = "";

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;CREATE SCHEMA auth;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 CREATE TYPE public.empresa_papel AS ENUM('administrador','gestor','vendedor','marketing','administrativo');
 CREATE TABLE empresas(id uuid PRIMARY KEY,slug text,ativa boolean);
 CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel,ativo boolean);
 CREATE FUNCTION public.tem_papel_empresa(e uuid,u uuid,p public.empresa_papel[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo AND papel=ANY(p)) $$;
 CREATE TABLE mimo_carteira_unidades(id uuid PRIMARY KEY,empresa_id uuid NOT NULL,nome text,uf text,UNIQUE(empresa_id,id));
 GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
 INSERT INTO empresas VALUES('${E}','mimo',true);
 INSERT INTO empresa_membros VALUES('${E}','${ADM}','administrador',true),('${E}','${VEN}','vendedor',true);
 INSERT INTO mimo_carteira_unidades VALUES('${U_SP}','${E}','Loja Capital','sp'),('${U_PR}','${E}','Loja PR','PR');`);
  for (const f of [
    "mimo-representantes-comerciais.sql",
    "mimo-representantes-comissoes-nf.sql",
    "mimo-representantes-subregioes.sql",
  ]) {
    const sql = readFileSync(`docs/migracoes-preparadas/${f}`, "utf8");
    expect([...sql].every((c) => c.charCodeAt(0) < 128)).toBe(true);
    await db.exec(sql);
  }
  const novo = async (nome: string, ativo = true) =>
    String(
      (
        await como(ADM, () =>
          rpc("mimo_rep_comercial_salvar", { nome, comissao_bps: 500, ativo, territorios: [] }),
        )
      ).rows[0].r.id,
    );
  REP = await novo("Rep Um");
  INATIVO = await novo("Rep Inativo", false);
}, 60000);
afterAll(async () => {
  await db?.close();
});

async function como<T>(user: string, fn: () => Promise<T>) {
  await db.exec(
    `RESET ROLE; SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${user}',false);`,
  );
  try {
    return await fn();
  } finally {
    await db.exec("RESET ROLE");
  }
}
const rpc = (nome: string, dados: unknown) =>
  db.query<{ r: Record<string, unknown> }>(`SELECT public.${nome}($1,$2::jsonb) r`, [
    E,
    JSON.stringify(dados),
  ]);
const salvar = (dados: Record<string, unknown>) =>
  como(ADM, () =>
    rpc("mimo_rep_subregiao_salvar", {
      id: null,
      versao: null,
      uf: "SP",
      cidades: [],
      representante_id: null,
      ...dados,
    }),
  ).then((r) => r.rows[0].r as { id: string; versao: number; cidades: string[] });

it("chave de cidade igual à da aplicação", async () => {
  const r = await db.query<{ a: string; b: string; c: string }>(
    `SELECT public.mimo_rep_chave_cidade('Santa Bárbara d''Oeste') a,
            public.mimo_rep_chave_cidade('SANTA BARBARA D OESTE (SP)') b,
            public.mimo_rep_chave_cidade('Mogi-Mirim') c`,
  );
  expect(r.rows[0]).toEqual({
    a: "santa barbara d oeste",
    b: "santa barbara d oeste",
    c: "mogi mirim",
  });
});

it("cria, edita e recusa cidade repetida em outra sub-região da UF", async () => {
  const ddd19 = await salvar({
    nome: "DDD 19 · Campinas",
    cidades: ["Campinas", " Santa Bárbara  d'Oeste "],
    representante_id: REP,
  });
  expect(ddd19.cidades).toEqual(["Campinas", "Santa Bárbara d'Oeste"]);
  await expect(salvar({ nome: "Outra", cidades: ["CAMPINAS"] })).rejects.toThrow(
    /outra sub-regiao \(DDD 19 · Campinas: Campinas\)/,
  );
  await expect(salvar({ nome: "ddd 19 · campinas" })).rejects.toThrow(/Ja existe sub-regiao/);
  await expect(salvar({ nome: "Dup", cidades: ["Itu", "ITU"] })).rejects.toThrow(/repetida/);
  await expect(salvar({ nome: "Inativo", representante_id: INATIVO })).rejects.toThrow(/inativo/);
  // Mesma cidade em outra UF é permitida.
  await salvar({ uf: "MG", nome: "Sul de Minas", cidades: ["Campinas"] });
  const editada = await salvar({
    id: ddd19.id,
    versao: ddd19.versao,
    nome: "DDD 19 · Campinas e região",
    cidades: ["Campinas", "Americana"],
  });
  expect(editada.versao).toBe(2);
  await expect(salvar({ id: ddd19.id, versao: 1, nome: "Velha", cidades: [] })).rejects.toThrow(
    /outra pessoa/,
  );
});

it("zona da unidade: só da mesma UF, some ao excluir a sub-região, tudo no histórico", async () => {
  const zona = await salvar({ nome: "Capital · Zona Norte" });
  await expect(
    como(ADM, () => rpc("mimo_rep_unidade_subregiao", { unidade_id: U_PR, subregiao_id: zona.id })),
  ).rejects.toThrow(/outra UF/);
  await como(ADM, () =>
    rpc("mimo_rep_unidade_subregiao", { unidade_id: U_SP, subregiao_id: zona.id }),
  );
  const ler = () =>
    db.query(
      "SELECT subregiao_id FROM mimo_rep_comerciais_unidades_subregiao WHERE unidade_id=$1",
      [U_SP],
    );
  expect((await ler()).rows).toHaveLength(1);
  const r = await como(ADM, () =>
    rpc("mimo_rep_subregiao_excluir", { id: zona.id, versao: zona.versao }),
  );
  expect(r.rows[0].r).toEqual({ zonas_removidas: 1 });
  expect((await ler()).rows).toHaveLength(0);
  const h = await db.query<{ entidade: string; acao: string }>(
    "SELECT entidade,acao FROM mimo_rep_comerciais_historico WHERE entidade IN ('subregiao','cliente') ORDER BY id",
  );
  expect(h.rows.map((x) => `${x.entidade}:${x.acao}`)).toEqual(
    expect.arrayContaining(["subregiao:criar", "cliente:subregiao", "subregiao:excluir"]),
  );
});

it("vendedor não lê nem grava sub-regiões", async () => {
  await expect(
    como(VEN, () =>
      rpc("mimo_rep_subregiao_salvar", {
        id: null,
        versao: null,
        uf: "SP",
        nome: "X",
        cidades: [],
        representante_id: null,
      }),
    ),
  ).rejects.toThrow(/Acesso negado/);
  const lidas = await como(VEN, () => db.query("SELECT * FROM mimo_rep_comerciais_subregioes"));
  expect(lidas.rows).toHaveLength(0);
});
