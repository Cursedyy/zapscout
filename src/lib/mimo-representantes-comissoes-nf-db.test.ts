import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

// Dados 100% sintéticos.
const E = "10000000-0000-4000-8000-000000000001",
  OUTRA = "10000000-0000-4000-8000-000000000002",
  ADM = "20000000-0000-4000-8000-000000000001",
  GES = "20000000-0000-4000-8000-000000000002",
  VEN = "20000000-0000-4000-8000-000000000003";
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
 INSERT INTO empresas VALUES('${E}','mimo',true),('${OUTRA}','outra',true);
 INSERT INTO empresa_membros VALUES('${E}','${ADM}','administrador',true),('${E}','${GES}','gestor',true),('${E}','${VEN}','vendedor',true);`);
  await db.exec(
    readFileSync("docs/migracoes-preparadas/mimo-representantes-comerciais.sql", "utf8"),
  );
  const sql = readFileSync(
    "docs/migracoes-preparadas/mimo-representantes-comissoes-nf.sql",
    "utf8",
  );
  expect([...sql].every((c) => c.charCodeAt(0) < 128)).toBe(true);
  await db.exec(sql);
  REP = String(
    (
      await como(ADM, () =>
        rpc("mimo_rep_comercial_salvar", { nome: "Rep Um", comissao_bps: 500, territorios: [] }),
      )
    ).rows[0].r.id,
  );
  INATIVO = String(
    (
      await como(ADM, () =>
        rpc("mimo_rep_comercial_salvar", {
          nome: "Rep Inativo",
          comissao_bps: 350,
          ativo: false,
          territorios: [],
        }),
      )
    ).rows[0].r.id,
  );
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
const rpc = (nome: string, dados: unknown, empresa = E) =>
  db.query<{ r: Record<string, unknown> }>(`SELECT public.${nome}($1,$2::jsonb) r`, [
    empresa,
    JSON.stringify(dados),
  ]);
const historico = async (entidade: string) =>
  (
    await db.query<{ acao: string; referencia: string }>(
      "SELECT acao,referencia FROM mimo_rep_comerciais_historico WHERE entidade=$1 ORDER BY id",
      [entidade],
    )
  ).rows;

const LANC = {
  omie_nf: 4080003118,
  numero_nf: "307",
  versao: 0,
  data_carregamento: "2026-08-04",
  data_entrega: "2026-08-07",
  devolucao_centavos: null,
  recebimento_confirmado: true,
  comissao_paga_em: null,
  observacao: "Entregue pela transportadora",
};

it("só gestão grava; vendedor e outra empresa são recusados", async () => {
  await expect(como(VEN, () => rpc("mimo_rep_comissao_nf_salvar", LANC))).rejects.toThrow(
    /Acesso negado/,
  );
  await expect(
    como(VEN, () => rpc("mimo_rep_vendedor_omie", { omie_vendedor: 1, representante_id: REP })),
  ).rejects.toThrow(/Acesso negado/);
  await expect(como(ADM, () => rpc("mimo_rep_comissao_nf_salvar", LANC, OUTRA))).rejects.toThrow(
    /Acesso negado/,
  );
  await expect(
    como(ADM, () =>
      db.query(
        "INSERT INTO mimo_rep_comissoes_nf(empresa_id,omie_nf,atualizado_por) VALUES($1,1,$2)",
        [E, ADM],
      ),
    ),
  ).rejects.toThrow(/permission denied/);
});

it("vincula, troca e desvincula vendedor do Omie, com histórico; recusa inativo", async () => {
  const r = await como(ADM, () =>
    rpc("mimo_rep_vendedor_omie", {
      omie_vendedor: 4075479528,
      representante_id: REP,
      nome_omie: "VENDEDOR TESTE",
    }),
  );
  expect(r.rows[0].r).toMatchObject({
    omie_vendedor: 4075479528,
    representante_id: REP,
    nome_omie: "VENDEDOR TESTE",
  });
  await expect(
    como(ADM, () => rpc("mimo_rep_vendedor_omie", { omie_vendedor: 5, representante_id: INATIVO })),
  ).rejects.toThrow(/inativo/);
  await como(GES, () =>
    rpc("mimo_rep_vendedor_omie", {
      omie_vendedor: 4075479528,
      representante_id: REP,
      nome_omie: "NOVO NOME",
    }),
  );
  await como(GES, () =>
    rpc("mimo_rep_vendedor_omie", { omie_vendedor: 4075479528, representante_id: null }),
  );
  // Desvincular quem não está vinculado não faz nada.
  await como(GES, () =>
    rpc("mimo_rep_vendedor_omie", { omie_vendedor: 999, representante_id: null }),
  );
  expect((await db.query("SELECT * FROM mimo_rep_comerciais_vendedores_omie")).rows).toEqual([]);
  expect((await historico("vendedor_omie")).map((h) => h.acao)).toEqual([
    "vincular",
    "editar",
    "desvincular",
  ]);
});

it("lançamento por NF com versão otimista e histórico", async () => {
  const r = await como(ADM, () => rpc("mimo_rep_comissao_nf_salvar", LANC));
  expect(r.rows[0].r).toMatchObject({
    omie_nf: 4080003118,
    versao: 1,
    data_entrega: "2026-08-07",
    recebimento_confirmado: true,
  });
  // Segundo "primeiro lançamento" (versão 0) = alguém já lançou.
  await expect(como(GES, () => rpc("mimo_rep_comissao_nf_salvar", LANC))).rejects.toThrow(
    /alterado por outra pessoa/,
  );
  const r2 = await como(GES, () =>
    rpc("mimo_rep_comissao_nf_salvar", {
      ...LANC,
      versao: 1,
      devolucao_centavos: 12345,
      comissao_paga_em: "2026-12-10",
    }),
  );
  expect(r2.rows[0].r).toMatchObject({
    versao: 2,
    devolucao_centavos: 12345,
    comissao_paga_em: "2026-12-10",
  });
  await expect(
    como(GES, () => rpc("mimo_rep_comissao_nf_salvar", { ...LANC, versao: 1 })),
  ).rejects.toThrow(/alterado por outra pessoa/);
  expect((await historico("comissao_nf")).map((h) => [h.acao, h.referencia])).toEqual([
    ["criar", "4080003118"],
    ["editar", "4080003118"],
  ]);
});

it("recusa entrega antes do carregamento e devolução negativa", async () => {
  await expect(
    como(ADM, () =>
      rpc("mimo_rep_comissao_nf_salvar", { ...LANC, omie_nf: 2, data_entrega: "2026-08-01" }),
    ),
  ).rejects.toThrow(/Entrega antes do carregamento/);
  await expect(
    como(ADM, () =>
      rpc("mimo_rep_comissao_nf_salvar", { ...LANC, omie_nf: 2, devolucao_centavos: -1 }),
    ),
  ).rejects.toThrow(/Dados invalidos/);
});

it("RLS: gestão lê, vendedor não vê nada", async () => {
  const adm = await como(ADM, () => db.query("SELECT omie_nf FROM mimo_rep_comissoes_nf"));
  expect(adm.rows.length).toBe(1);
  const ven = await como(VEN, () => db.query("SELECT omie_nf FROM mimo_rep_comissoes_nf"));
  expect(ven.rows).toEqual([]);
});

it("histórico continua só de inserção e aceita as entidades antigas", async () => {
  await expect(db.query("UPDATE mimo_rep_comerciais_historico SET acao='x'")).rejects.toThrow(
    /somente de insercao/,
  );
  await expect(
    db.query(
      `INSERT INTO mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,ator_id) VALUES('${E}','outra','r','a','${ADM}')`,
    ),
  ).rejects.toThrow(/check/);
  await db.query(
    `INSERT INTO mimo_rep_comerciais_historico(empresa_id,entidade,referencia,acao,ator_id) VALUES('${E}','cliente','r','a','${ADM}')`,
  );
});

it("parcelas: migração preserva lançamentos, grava por vencimento e mantém quando omitidas", async () => {
  const sql = readFileSync(
    "docs/migracoes-preparadas/mimo-representantes-comissoes-parcelas.sql",
    "utf8",
  );
  expect([...sql].every((c) => c.charCodeAt(0) < 128)).toBe(true);
  const antes = (
    await db.query<Record<string, unknown>>("SELECT to_jsonb(c) r FROM mimo_rep_comissoes_nf c")
  ).rows[0].r as Record<string, unknown>;
  await db.exec(sql);
  const depois = (
    await db.query<Record<string, unknown>>("SELECT to_jsonb(c) r FROM mimo_rep_comissoes_nf c")
  ).rows[0].r;
  expect(depois).toEqual({ ...antes, parcelas: {} });

  const NF = { ...LANC, omie_nf: 77, numero_nf: "77" };
  const parcelas = {
    "2026-10-01": { recebida: true, paga_em: "2026-11-10" },
    "2026-11-01": { recebida: true, paga_em: null },
  };
  const r = await como(ADM, () => rpc("mimo_rep_comissao_nf_salvar", { ...NF, parcelas }));
  expect(r.rows[0].r).toMatchObject({ versao: 1, parcelas });
  // Tela antiga aberta (sem "parcelas"): não apaga o que foi pago.
  const r2 = await como(GES, () => rpc("mimo_rep_comissao_nf_salvar", { ...NF, versao: 1 }));
  expect(r2.rows[0].r).toMatchObject({ versao: 2, parcelas });
  const r3 = await como(GES, () =>
    rpc("mimo_rep_comissao_nf_salvar", { ...NF, versao: 2, parcelas: {} }),
  );
  expect(r3.rows[0].r).toMatchObject({ versao: 3, parcelas: {} });
  for (const ruim of [
    [],
    null,
    "x",
    { "01/10/2026": { recebida: true } },
    { "2026-10-01": true },
    { "2026-13-01": { recebida: true } },
    { "2026-10-01": { recebida: true, paga_em: "2026-02-31" } },
  ])
    await expect(
      como(ADM, () => rpc("mimo_rep_comissao_nf_salvar", { ...NF, versao: 3, parcelas: ruim })),
    ).rejects.toThrow();
  await expect(
    como(VEN, () => rpc("mimo_rep_comissao_nf_salvar", { ...NF, versao: 3, parcelas })),
  ).rejects.toThrow(/Acesso negado/);
});
