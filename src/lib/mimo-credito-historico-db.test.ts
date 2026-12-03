import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { documentoValido } from "./mimo-credito-historico";

// Dados sintéticos: CNPJ/CPF de exemplo com dígitos verificadores válidos, nenhum cliente real.
const empresa = "10000000-0000-4000-8000-000000000001";
const outra = "10000000-0000-4000-8000-000000000002";
const conta = (i: number) => `20000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const analise = (i: number) => `30000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
const CNPJ = "11222333000181";
const CPF = "12345678909";
const PAPEIS = ["administrador", "gestor", "vendedor", "marketing", "administrativo"] as const;
const [ADMIN, GESTOR, VENDEDOR, MARKETING, ADMINISTRATIVO] = [0, 1, 2, 3, 4];
const INATIVO = 5;
const DE_OUTRA = 6;

const sql0077 = readFileSync("drizzle/migrations/0077_mimo_analise_credito.sql", "utf8");
let db: PGlite;

const caminho = (id: string, doc = CNPJ, ext = "pdf") => `${empresa}/${doc}/${id}.${ext}`;
const objeto = (path: string, tamanho = 1000) =>
  db.query(
    "INSERT INTO storage.objects(bucket_id,name,metadata) VALUES ('mimo-analise-credito',$1,$2)",
    [path, JSON.stringify({ size: tamanho })],
  );
const registrar = (
  ator: number,
  id: string,
  extra: {
    doc?: string;
    decisao?: string | null;
    limite?: number | null;
    condicao?: string | null;
    tamanho?: number;
    empresa?: string;
  } = {},
) =>
  db.query<{ r: { versao: number } }>(
    "SELECT public.mimo_credito_registrar($1,$2,$3,$4,'Cliente Sintético Ltda','consulta.pdf','application/pdf',$5,' obs ',$6,$7,$8) r",
    [
      extra.empresa ?? empresa,
      conta(ator),
      id,
      extra.doc ?? CNPJ,
      extra.tamanho ?? 1000,
      extra.decisao ?? null,
      extra.limite ?? null,
      extra.condicao ?? null,
    ],
  );
const decidir = (
  ator: number,
  id: string,
  versao: number,
  decisao: string,
  limite: number | null = null,
  condicao: string | null = null,
) =>
  db.query("SELECT public.mimo_credito_decidir($1,$2,$3,$4,$5,$6,$7) r", [
    empresa,
    conta(ator),
    id,
    versao,
    decisao,
    limite,
    condicao,
  ]);
const anular = (ator: number, id: string, versao: number, motivo = "Arquivo de outro cliente") =>
  db.query("SELECT public.mimo_credito_anular($1,$2,$3,$4,$5) r", [
    empresa,
    conta(ator),
    id,
    versao,
    motivo,
  ]);
const como = async (i: number | null) => {
  await db.exec("RESET ROLE");
  await db.query("SELECT set_config('app.uid', $1, false)", [i === null ? "" : conta(i)]);
  if (i !== null) await db.exec("SET ROLE authenticated");
};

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
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT ALL ON storage.objects TO authenticated;
    CREATE POLICY tudo ON storage.objects FOR ALL TO authenticated USING (true) WITH CHECK (true);
    CREATE TYPE public.empresa_papel AS ENUM ('administrador','gestor','vendedor','marketing','lider_marketing','administrativo');
    CREATE TABLE public.empresas (id uuid PRIMARY KEY, slug text, ativa boolean);
    CREATE TABLE public.empresa_membros (empresa_id uuid, user_id uuid, papel public.empresa_papel, ativo boolean);
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, nome text);
    INSERT INTO public.empresas VALUES ('${empresa}','mimo',true), ('${outra}','outra',true);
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
  await db.query("INSERT INTO public.empresa_membros VALUES ($1,$2,'vendedor',false)", [
    empresa,
    conta(INATIVO),
  ]);
  await db.query("INSERT INTO public.empresa_membros VALUES ($1,$2,'administrador',true)", [
    outra,
    conta(DE_OUTRA),
  ]);
  await db.exec(sql0077);
  await db.exec(sql0077); // idempotente
});
afterAll(() => db?.close());

describe("migração 0077: histórico de análise de crédito", () => {
  it("cria o bucket privado de até 10 MB só para PDF/JPG/PNG", async () => {
    expect(
      (await db.query("SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets"))
        .rows,
    ).toEqual([
      {
        public: false,
        file_size_limit: 10485760,
        allowed_mime_types: ["application/pdf", "image/jpeg", "image/png"],
      },
    ]);
  });

  it("valida CPF/CNPJ igual ao código do painel", async () => {
    for (const doc of [
      CNPJ,
      CPF,
      "11222333000180",
      "12345678900",
      "00000000000",
      "11111111111111",
      "123",
      "1122233300018a",
    ]) {
      const r = await db.query<{ v: boolean }>("SELECT public.mimo_documento_valido($1) v", [doc]);
      expect(r.rows[0].v).toBe(documentoValido(doc));
    }
    expect(documentoValido(CNPJ) && documentoValido(CPF)).toBe(true);
  });

  it("vendedor anexa só aguardando decisão; marketing, inativo e outra empresa não anexam", async () => {
    await como(null);
    await objeto(caminho(analise(0)));
    await expect(registrar(VENDEDOR, analise(0), { decisao: "aprovado" })).rejects.toThrow(
      /DECISAO_NAO_PERMITIDA/,
    );
    await expect(registrar(VENDEDOR, analise(0), { condicao: "Só boleto" })).rejects.toThrow(
      /DECISAO_NAO_PERMITIDA/,
    );
    for (const ator of [MARKETING, INATIVO, DE_OUTRA])
      await expect(registrar(ator, analise(0))).rejects.toThrow(/ACESSO_NEGADO/);
    expect((await registrar(VENDEDOR, analise(0))).rows[0].r).toEqual({
      id: analise(0),
      versao: 1,
    });
    const [linha] = (
      await db.query<Record<string, unknown>>(
        "SELECT decisao, decidido_por_nome, registrado_por_nome, observacao FROM public.mimo_analises_credito_situacao WHERE id=$1",
        [analise(0)],
      )
    ).rows;
    expect(linha).toEqual({
      decisao: "aguardando_decisao",
      decidido_por_nome: null,
      registrado_por_nome: "Pessoa vendedor",
      observacao: "obs",
    });
  });

  it("exige o arquivo no bucket com o tamanho declarado e documento válido", async () => {
    await expect(registrar(ADMIN, analise(1))).rejects.toThrow(/ARQUIVO_INVALIDO/);
    await objeto(caminho(analise(1)), 500);
    await expect(registrar(ADMIN, analise(1))).rejects.toThrow(/ARQUIVO_INVALIDO/);
    await expect(registrar(ADMIN, analise(1), { doc: "11222333000180" })).rejects.toThrow(
      /DOCUMENTO_INVALIDO/,
    );
    expect(
      (await registrar(ADMIN, analise(1), { tamanho: 500, decisao: "aprovado", limite: 500000 }))
        .rows,
    ).toHaveLength(1);
    await expect(registrar(ADMIN, analise(1), { tamanho: 500 })).rejects.toThrow(/duplicate key/);
  });

  it("decisão é nova linha com versão otimista; só administração, gestão e administrativo decidem", async () => {
    await expect(decidir(VENDEDOR, analise(0), 1, "aprovado")).rejects.toThrow(/ACESSO_NEGADO/);
    await expect(decidir(MARKETING, analise(0), 1, "aprovado")).rejects.toThrow(/ACESSO_NEGADO/);
    await expect(
      decidir(ADMINISTRATIVO, analise(0), 1, "aprovado_com_condicao", 300000),
    ).rejects.toThrow(/check constraint/);
    await expect(decidir(ADMINISTRATIVO, analise(0), 1, "negado", 1000)).rejects.toThrow(
      /check constraint/,
    );
    expect(
      (
        await decidir(
          ADMINISTRATIVO,
          analise(0),
          1,
          "aprovado_com_condicao",
          300000,
          "Primeiro pedido à vista",
        )
      ).rows[0],
    ).toEqual({
      r: { id: analise(0), versao: 2 },
    });
    await expect(decidir(GESTOR, analise(0), 1, "negado")).rejects.toThrow(/CONFLITO_VERSAO/);
    const [s] = (
      await db.query<Record<string, unknown>>(
        "SELECT versao, decisao, limite_centavos, condicao, decidido_por_nome FROM public.mimo_analises_credito_situacao WHERE id=$1",
        [analise(0)],
      )
    ).rows;
    expect(s).toEqual({
      versao: 2,
      decisao: "aprovado_com_condicao",
      limite_centavos: 300000,
      condicao: "Primeiro pedido à vista",
      decidido_por_nome: "Pessoa administrativo",
    });
    const eventos = await db.query(
      "SELECT versao, tipo, decisao, ator_papel FROM public.mimo_analises_credito_eventos WHERE analise_id=$1 ORDER BY versao",
      [analise(0)],
    );
    expect(eventos.rows).toEqual([
      { versao: 1, tipo: "registro", decisao: "aguardando_decisao", ator_papel: "vendedor" },
      {
        versao: 2,
        tipo: "decisao",
        decisao: "aprovado_com_condicao",
        ator_papel: "administrativo",
      },
    ]);
  });

  it("anula com motivo, sem apagar, e bloqueia novas decisões", async () => {
    await expect(anular(VENDEDOR, analise(1), 1)).rejects.toThrow(/ACESSO_NEGADO/);
    await expect(anular(GESTOR, analise(1), 1, "curto")).resolves.toBeTruthy();
    await expect(anular(GESTOR, analise(1), 2)).rejects.toThrow(/ANALISE_ANULADA/);
    await expect(decidir(ADMIN, analise(1), 2, "negado")).rejects.toThrow(/ANALISE_ANULADA/);
    const [s] = (
      await db.query<Record<string, unknown>>(
        "SELECT decisao, limite_centavos, anulada_motivo, anulada_por_nome FROM public.mimo_analises_credito_situacao WHERE id=$1",
        [analise(1)],
      )
    ).rows;
    expect(s).toEqual({
      decisao: "aprovado",
      limite_centavos: 500000,
      anulada_motivo: "curto",
      anulada_por_nome: "Pessoa gestor",
    });
  });

  it("nada é apagado nem editado, nem pelo dono do banco", async () => {
    await como(null);
    await expect(
      db.query("UPDATE public.mimo_analises_credito SET cliente_nome='Outro' WHERE id=$1", [
        analise(0),
      ]),
    ).rejects.toThrow(/imutável/);
    await expect(
      db.query("DELETE FROM public.mimo_analises_credito WHERE id=$1", [analise(0)]),
    ).rejects.toThrow(/não podem ser apagadas/);
    await expect(
      db.query("UPDATE public.mimo_analises_credito_eventos SET decisao='negado'"),
    ).rejects.toThrow(/imutáveis/);
    await expect(db.query("DELETE FROM public.mimo_analises_credito_eventos")).rejects.toThrow(
      /não podem ser apagadas/,
    );
    await expect(db.exec("TRUNCATE public.mimo_analises_credito_eventos")).rejects.toThrow(
      /não podem ser apagadas/,
    );
  });

  it("RLS: leem só os 4 cargos ativos da MiMo; navegador não escreve nem chama as RPCs", async () => {
    const ver = async (i: number) => {
      await como(i);
      return [
        (await db.query("SELECT id FROM public.mimo_analises_credito_situacao")).rows.length,
        (await db.query("SELECT id FROM public.mimo_analises_credito_eventos")).rows.length,
      ];
    };
    for (const i of [ADMIN, GESTOR, VENDEDOR, ADMINISTRATIVO]) expect(await ver(i)).toEqual([2, 4]);
    for (const i of [MARKETING, INATIVO, DE_OUTRA]) expect(await ver(i)).toEqual([0, 0]);
    await como(ADMIN);
    await expect(
      db.query(
        "INSERT INTO public.mimo_analises_credito_eventos(empresa_id,analise_id,versao,tipo,decisao,ator_id,ator_nome,ator_papel) VALUES ($1,$2,9,'decisao','aprovado',$3,'x','administrador')",
        [empresa, analise(0), conta(ADMIN)],
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(decidir(ADMIN, analise(0), 2, "negado")).rejects.toThrow(/permission denied/);
    await expect(
      db.query("SELECT name FROM storage.objects WHERE bucket_id='mimo-analise-credito'"),
    ).resolves.toMatchObject({ rows: [] });
    await como(null);
  });
});
