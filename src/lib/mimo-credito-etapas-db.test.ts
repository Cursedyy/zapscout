import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Dados sintéticos: CNPJ de exemplo com dígitos verificadores válidos, nenhum cliente real.
const empresa = "10000000-0000-4000-8000-000000000001";
const conta = (i: number) => `20000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const analise = (i: number) => `30000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const CNPJ = "11222333000181";
const PAPEIS = ["administrador", "gestor", "vendedor", "marketing", "administrativo"] as const;
const [ADMIN, GESTOR, VENDEDOR, MARKETING, ADMINISTRATIVO] = [0, 1, 2, 3, 4];

const sql0077 = readFileSync("drizzle/migrations/0077_mimo_analise_credito.sql", "utf8");
const sqlEtapas = readFileSync("docs/migracoes-preparadas/mimo-credito-etapas.sql", "utf8");
const sqlVigentes = readFileSync(
  "docs/migracoes-preparadas/mimo-credito-aprovadores-vigentes.sql",
  "utf8",
);
let db: PGlite;

const objeto = (id: string) =>
  db.query(
    "INSERT INTO storage.objects(bucket_id,name,metadata) VALUES ('mimo-analise-credito',$1,$2)",
    [`${empresa}/${CNPJ}/${id}.pdf`, JSON.stringify({ size: 1000 })],
  );
const registrar = async (ator: number, id: string, decisao: string | null = null) => {
  await objeto(id);
  return db.query(
    "SELECT public.mimo_credito_registrar($1,$2,$3,$4,'Cliente Sintético Ltda','consulta.pdf','application/pdf',1000,null,$5,null,null) r",
    [empresa, conta(ator), id, CNPJ, decisao],
  );
};
const salvarFluxo = (ator: number, versao: number, etapas: unknown) =>
  db.query<{ r: { versao: number } }>("SELECT public.mimo_credito_fluxo_salvar($1,$2,$3,$4) r", [
    empresa,
    conta(ator),
    versao,
    JSON.stringify(etapas),
  ]);
const decidirEtapa = (
  ator: number,
  id: string,
  versao: number,
  etapa: number,
  resultado: string,
  limite: number | null = null,
  condicao: string | null = null,
) =>
  db.query<{ r: { versao: number; decisao: string } }>(
    "SELECT public.mimo_credito_decidir_etapa($1,$2,$3,$4,$5,$6,$7,$8) r",
    [empresa, conta(ator), id, versao, etapa, resultado, limite, condicao],
  );
const situacao = async (id: string) =>
  (
    await db.query<Record<string, unknown>>(
      "SELECT versao, decisao, limite_centavos, decidido_por_nome, etapa_atual FROM public.mimo_analises_credito_situacao WHERE id=$1",
      [id],
    )
  ).rows[0];
const como = async (i: number | null) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('app.uid', $1, false)", [i === null ? "" : conta(i)]);
  if (i !== null) await db.exec("SET ROLE authenticated");
};
const FLUXO = [
  { nome: "Administrativo", aprovadores: [conta(ADMINISTRATIVO)] },
  { nome: "Diretoria", aprovadores: [conta(ADMIN), conta(ADMIN)] },
];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE SCHEMA storage;
    GRANT USAGE ON SCHEMA auth, storage TO authenticated, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid STABLE LANGUAGE sql AS
      $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects (bucket_id text, name text, metadata jsonb);
    CREATE TYPE public.empresa_papel AS ENUM ('administrador','gestor','vendedor','marketing','lider_marketing','administrativo');
    CREATE TABLE public.empresas (id uuid PRIMARY KEY, slug text, ativa boolean);
    CREATE TABLE public.empresa_membros (empresa_id uuid, user_id uuid, papel public.empresa_papel, ativo boolean);
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, nome text);
    INSERT INTO public.empresas VALUES ('${empresa}','mimo',true);
  `);
  const base = readFileSync("drizzle/migrations/0007_mimo_base_acesso.sql", "utf8");
  await db.exec(
    base.slice(
      base.indexOf("CREATE OR REPLACE FUNCTION public.empresa_papel_de"),
      base.indexOf("-- empresas: membros leem"),
    ),
  );
  for (const [i, papel] of PAPEIS.entries()) {
    await db.query("INSERT INTO public.empresa_membros VALUES ($1,$2,$3,true)", [
      empresa,
      conta(i),
      papel,
    ]);
    await db.query("INSERT INTO public.profiles VALUES ($1,$2)", [conta(i), `Pessoa ${papel}`]);
  }
  await db.exec(sql0077);
  // Análise antiga, anterior às etapas: continua com a decisão única.
  await registrar(VENDEDOR, analise(0));
  await db.exec(sqlEtapas);
  await db.exec(sqlEtapas); // idempotente
  await db.exec(sqlVigentes);
  await db.exec(sqlVigentes); // idempotente
});
afterAll(() => db?.close());

describe("etapas de aprovação da análise de crédito", () => {
  it("só administração e gestão definem o fluxo; aprovadores precisam poder decidir crédito", async () => {
    await expect(salvarFluxo(ADMINISTRATIVO, 0, FLUXO)).rejects.toThrow(/ACESSO_NEGADO/);
    await expect(
      salvarFluxo(ADMIN, 0, [{ nome: "Comercial", aprovadores: [conta(VENDEDOR)] }]),
    ).rejects.toThrow(/APROVADOR_INVALIDO/);
    await expect(
      salvarFluxo(ADMIN, 0, [
        { nome: "Adm", aprovadores: [conta(ADMIN)] },
        { nome: " adm ", aprovadores: [conta(GESTOR)] },
      ]),
    ).rejects.toThrow(/FLUXO_INVALIDO/);
    await expect(salvarFluxo(ADMIN, 0, [{ nome: "Adm", aprovadores: [] }])).rejects.toThrow(
      /FLUXO_INVALIDO/,
    );
    expect((await salvarFluxo(GESTOR, 0, FLUXO)).rows[0].r).toEqual({ versao: 1 });
    await expect(salvarFluxo(ADMIN, 0, FLUXO)).rejects.toThrow(/CONFLITO_VERSAO/);
    const [f] = (
      await db.query<{ etapas: unknown }>("SELECT etapas FROM public.mimo_credito_fluxo")
    ).rows;
    expect(f.etapas).toEqual([
      { nome: "Administrativo", aprovadores: [conta(ADMINISTRATIVO)] },
      { nome: "Diretoria", aprovadores: [conta(ADMIN)] },
    ]);
  });

  it("análise nova guarda a cópia do fluxo com os nomes e nasce aguardando", async () => {
    await expect(registrar(ADMIN, analise(1), "aprovado")).rejects.toThrow(/DECISAO_POR_ETAPAS/);
    await registrar(VENDEDOR, analise(1));
    const [a] = (
      await db.query<{ etapas: unknown }>(
        "SELECT etapas FROM public.mimo_analises_credito_situacao WHERE id=$1",
        [analise(1)],
      )
    ).rows;
    expect(a.etapas).toEqual([
      {
        nome: "Administrativo",
        aprovadores: [{ id: conta(ADMINISTRATIVO), nome: "Pessoa administrativo" }],
      },
      { nome: "Diretoria", aprovadores: [{ id: conta(ADMIN), nome: "Pessoa administrador" }] },
    ]);
    await expect(
      db.query("SELECT public.mimo_credito_decidir($1,$2,$3,1,'aprovado',null,null)", [
        empresa,
        conta(ADMIN),
        analise(1),
      ]),
    ).rejects.toThrow(/DECISAO_POR_ETAPAS/);
  });

  it("cada etapa só pelo seu aprovador e na ordem; a geral só aprova na última", async () => {
    const id = analise(1);
    await expect(decidirEtapa(ADMIN, id, 1, 2, "aprovado")).rejects.toThrow(/ETAPA_FORA_DE_ORDEM/);
    await expect(decidirEtapa(ADMIN, id, 1, 1, "aprovado")).rejects.toThrow(/NAO_E_APROVADOR/);
    await expect(decidirEtapa(GESTOR, id, 1, 1, "aprovado")).rejects.toThrow(/NAO_E_APROVADOR/);
    await expect(decidirEtapa(VENDEDOR, id, 1, 1, "aprovado")).rejects.toThrow(/ACESSO_NEGADO/);
    await expect(decidirEtapa(ADMINISTRATIVO, id, 1, 3, "aprovado")).rejects.toThrow(
      /ETAPA_INVALIDA/,
    );
    await expect(decidirEtapa(ADMINISTRATIVO, id, 1, 1, "aprovado", 500000)).rejects.toThrow(
      /LIMITE_SO_NA_ULTIMA/,
    );
    expect((await decidirEtapa(ADMINISTRATIVO, id, 1, 1, "aprovado")).rows[0].r).toMatchObject({
      versao: 2,
      decisao: "aguardando_decisao",
    });
    expect(await situacao(id)).toEqual({
      versao: 2,
      decisao: "aguardando_decisao",
      limite_centavos: null,
      decidido_por_nome: null,
      etapa_atual: 2,
    });
    await expect(decidirEtapa(ADMINISTRATIVO, id, 2, 1, "negado")).rejects.toThrow(
      /ETAPA_FORA_DE_ORDEM/,
    );
    await expect(decidirEtapa(ADMIN, id, 2, 2, "aprovado_com_condicao")).rejects.toThrow(
      /DECISAO_INVALIDA/,
    );
    await expect(decidirEtapa(ADMIN, id, 1, 2, "aprovado")).rejects.toThrow(/CONFLITO_VERSAO/);
    expect((await decidirEtapa(ADMIN, id, 2, 2, "negado")).rows[0].r.decisao).toBe("negado");
    expect((await decidirEtapa(ADMIN, id, 3, 2, "aprovado", 500000)).rows[0].r.decisao).toBe(
      "aprovado",
    );
    expect(await situacao(id)).toEqual({
      versao: 4,
      decisao: "aprovado",
      limite_centavos: 500000,
      decidido_por_nome: "Pessoa administrador",
      etapa_atual: null,
    });
    // Tudo aprovado: só a última etapa revê.
    await expect(decidirEtapa(ADMINISTRATIVO, id, 4, 1, "negado")).rejects.toThrow(
      /ETAPA_FORA_DE_ORDEM/,
    );
    expect((await decidirEtapa(ADMIN, id, 4, 2, "aprovado", 300000)).rows[0].r.versao).toBe(5);
    const eventos = await db.query(
      "SELECT versao, tipo, decisao, etapa, etapa_resultado, ator_papel FROM public.mimo_analises_credito_eventos WHERE analise_id=$1 ORDER BY versao",
      [id],
    );
    expect(eventos.rows).toEqual([
      {
        versao: 1,
        tipo: "registro",
        decisao: "aguardando_decisao",
        etapa: null,
        etapa_resultado: null,
        ator_papel: "vendedor",
      },
      {
        versao: 2,
        tipo: "decisao",
        decisao: "aguardando_decisao",
        etapa: 1,
        etapa_resultado: "aprovado",
        ator_papel: "administrativo",
      },
      {
        versao: 3,
        tipo: "decisao",
        decisao: "negado",
        etapa: 2,
        etapa_resultado: "negado",
        ator_papel: "administrador",
      },
      {
        versao: 4,
        tipo: "decisao",
        decisao: "aprovado",
        etapa: 2,
        etapa_resultado: "aprovado",
        ator_papel: "administrador",
      },
      {
        versao: 5,
        tipo: "decisao",
        decisao: "aprovado",
        etapa: 2,
        etapa_resultado: "aprovado",
        ator_papel: "administrador",
      },
    ]);
  });

  it("negado numa etapa: a mesma etapa pode decidir de novo", async () => {
    await registrar(VENDEDOR, analise(2));
    expect((await decidirEtapa(ADMINISTRATIVO, analise(2), 1, 1, "negado")).rows[0].r.decisao).toBe(
      "negado",
    );
    expect(
      (await decidirEtapa(ADMINISTRATIVO, analise(2), 2, 1, "aprovado")).rows[0].r.decisao,
    ).toBe("aguardando_decisao");
  });

  it("análise antiga e fluxo desligado seguem com a decisão única", async () => {
    await expect(decidirEtapa(ADMIN, analise(0), 1, 1, "aprovado")).rejects.toThrow(/SEM_ETAPAS/);
    await expect(
      db.query("SELECT public.mimo_credito_decidir($1,$2,$3,1,'aprovado',null,null)", [
        empresa,
        conta(GESTOR),
        analise(0),
      ]),
    ).resolves.toBeTruthy();
    expect((await salvarFluxo(ADMIN, 1, [])).rows[0].r.versao).toBe(2);
    await expect(registrar(ADMIN, analise(3), "aprovado")).resolves.toBeTruthy();
    expect(await situacao(analise(3))).toMatchObject({ decisao: "aprovado" });
    // A análise registrada com o fluxo antigo continua por etapas.
    await expect(decidirEtapa(ADMINISTRATIVO, analise(2), 3, 2, "aprovado")).rejects.toThrow(
      /NAO_E_APROVADOR/,
    );
  });

  it("RLS: os 4 cargos leem o fluxo; navegador não chama as RPCs nem escreve", async () => {
    for (const [i, n] of [
      [VENDEDOR, 1],
      [ADMINISTRATIVO, 1],
      [MARKETING, 0],
    ] as const) {
      await como(i);
      expect((await db.query("SELECT 1 FROM public.mimo_credito_fluxo")).rows).toHaveLength(n);
    }
    await como(ADMIN);
    await expect(salvarFluxo(ADMIN, 2, FLUXO)).rejects.toThrow(/permission denied/);
    await expect(decidirEtapa(ADMIN, analise(2), 3, 2, "aprovado")).rejects.toThrow(
      /permission denied/,
    );
    await expect(db.query("UPDATE public.mimo_credito_fluxo SET versao = 9")).rejects.toThrow(
      /permission denied/,
    );
    await como(null);
  });

  it("trocar o aprovador no fluxo vale para a análise em andamento", async () => {
    expect((await salvarFluxo(ADMIN, 2, FLUXO)).rows[0].r.versao).toBe(3);
    await registrar(VENDEDOR, analise(4));
    // A aprovadora da etapa 1 saiu: a gestão troca a pessoa no fluxo, mesmo número de etapas.
    await salvarFluxo(ADMIN, 3, [
      { nome: "Administrativo", aprovadores: [conta(GESTOR)] },
      { nome: "Diretoria", aprovadores: [conta(ADMIN)] },
    ]);
    await expect(decidirEtapa(ADMINISTRATIVO, analise(4), 1, 1, "aprovado")).rejects.toThrow(
      /NAO_E_APROVADOR/,
    );
    expect((await decidirEtapa(GESTOR, analise(4), 1, 1, "aprovado")).rows[0].r.decisao).toBe(
      "aguardando_decisao",
    );
    // A cópia gravada na análise não muda.
    const copia = await db.query<{ etapas: { aprovadores: { id: string }[] }[] }>(
      "SELECT etapas FROM public.mimo_analises_credito WHERE id=$1",
      [analise(4)],
    );
    expect(copia.rows[0].etapas[0].aprovadores[0].id).toBe(conta(ADMINISTRATIVO));
  });
});
