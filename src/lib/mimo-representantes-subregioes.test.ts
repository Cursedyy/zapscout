import { expect, it } from "vitest";
import {
  atribuirUnidade,
  calcularDesempenho,
  mapaManuais,
  principaisPorUf,
  type RepresentanteComercial,
  type TerritorioRepresentante,
} from "./mimo-representantes-comerciais";
import {
  calcularDesempenhoOmie,
  type ClienteOmieRep,
  type NotaOmie,
} from "./mimo-representantes-omie";
import {
  chaveCidade,
  cidadesEmConflito,
  contextoSubregioes,
  lerCidades,
  subregiaoDe,
  type SubregiaoRep,
} from "./mimo-representantes-subregioes";
import { SUBREGIOES_SP } from "./mimo-subregioes-sp";

// Base sintética.
const UF_REP = "r-uf",
  DDD19 = "r-19",
  NORTE = "r-norte";
const rep = (id: string, ativo = true): RepresentanteComercial => ({
  id,
  empresa_id: "e",
  nome: id,
  chave: id,
  ativo,
  comissao_bps: 500,
  telefone: "",
  email: "",
  observacoes: "",
  versao: 1,
  criado_por: "u",
  atualizado_por: "u",
  created_at: "",
  updated_at: "",
});
const territorios: TerritorioRepresentante[] = [
  {
    empresa_id: "e",
    uf: "SP",
    representante_id: UF_REP,
    principal: true,
    regiao: "",
    estado: "",
    updated_at: "",
  },
];
const sub = (
  id: string,
  nome: string,
  cidades: string[],
  representante_id: string | null,
): SubregiaoRep => ({
  id,
  empresa_id: "e",
  uf: "SP",
  nome,
  cidades,
  representante_id,
  versao: 1,
  atualizado_por: "u",
  updated_at: "",
});
const subregioes = [
  sub("s19", "DDD 19", ["Campinas", "Santa Bárbara d'Oeste"], DDD19),
  sub("s18", "DDD 18", ["Presidente Prudente"], null),
  sub("sN", "Capital · Zona Norte", [], NORTE),
];
const reps = [rep(UF_REP), rep(DDD19), rep(NORTE)];

it("chave de cidade ignora acento, pontuação e o sufixo (UF) do Omie", () => {
  expect(chaveCidade("SANTA BARBARA D OESTE (SP)")).toBe(chaveCidade("Santa Bárbara d'Oeste"));
  expect(chaveCidade("Mogi-Mirim")).toBe("mogi mirim");
});

it("modelo de SP: 9 DDDs + 5 zonas, capital fora das listas e nenhuma cidade em dois DDDs", () => {
  expect(SUBREGIOES_SP).toHaveLength(14);
  const todas = SUBREGIOES_SP.flatMap((s) => s.cidades.map(chaveCidade));
  expect(todas).toHaveLength(644);
  expect(new Set(todas).size).toBe(644);
  expect(todas).not.toContain("sao paulo");
  expect(SUBREGIOES_SP.find((s) => s.nome.startsWith("DDD 19"))!.cidades).toContain("Campinas");
});

it("ordem: manual > sub-região (zona ou cidade) > principal da UF", () => {
  const principais = principaisPorUf(reps, territorios);
  const ctx = contextoSubregioes({
    representantes: reps,
    subregioes,
    unidadesSubregiao: [{ unidade_id: "capital", subregiao_id: "sN" }],
  });
  const manuais = mapaManuais([{ unidade_id: "manual", representante_id: DDD19 }]);
  const a = (id: string, cidade: string) =>
    atribuirUnidade({ id, uf: "SP", cidade }, principais, manuais, ctx);
  expect(a("x", "SANTA BARBARA D OESTE")).toEqual({
    representanteId: DDD19,
    origem: "subregiao",
    subregiao: "DDD 19",
  });
  expect(a("capital", "São Paulo")).toMatchObject({ representanteId: NORTE, origem: "subregiao" });
  // Capital sem zona e sub-região sem representante caem no principal da UF.
  expect(a("sem-zona", "São Paulo")).toEqual({ representanteId: UF_REP, origem: "uf" });
  expect(a("pp", "Presidente Prudente")).toEqual({ representanteId: UF_REP, origem: "uf" });
  expect(a("manual", "Campinas")).toEqual({ representanteId: DDD19, origem: "manual" });
  // Representante inativo na sub-região também cai no principal da UF.
  const inativo = contextoSubregioes({
    representantes: [rep(UF_REP), rep(DDD19, false)],
    subregioes,
  });
  expect(
    atribuirUnidade({ id: "y", uf: "SP", cidade: "Campinas" }, principais, new Map(), inativo),
  ).toEqual({ representanteId: UF_REP, origem: "uf" });
});

it("zona de outra UF é ignorada", () => {
  const ctx = contextoSubregioes({ representantes: reps, subregioes });
  expect(subregiaoDe(ctx, "MG", "Campinas", "sN")).toBeNull();
});

it("desempenho conta os clientes da sub-região no representante dela", () => {
  const d = calcularDesempenho({
    representantes: reps,
    territorios,
    clientes: [],
    unidades: [
      { id: "u1", uf: "SP", cidade: "Campinas" },
      { id: "u2", uf: "SP", cidade: "São Paulo" },
    ],
    negociacoes: [],
    pedidos: [],
    subregioes,
  });
  const por = Object.fromEntries(d.linhas.map((l) => [l.representanteId, l]));
  expect(por[DDD19].clientes).toBe(1);
  expect(por[DDD19].subregioes).toEqual(["SP · DDD 19"]);
  expect(por[UF_REP].clientes).toBe(1);
});

it("Omie: cidade do cadastro e zona da carteira pelo CNPJ decidem a sub-região", () => {
  const nota = (id: number, cliente: number, documento: string): NotaOmie =>
    ({
      id,
      numero: String(id),
      emissao: "2026-11-02",
      cliente,
      documento,
      valor: 10000,
      razao: `Cliente ${cliente}`,
    }) as NotaOmie;
  const clientesOmie = new Map<number, ClienteOmieRep>([
    [1, { codigo: 1, uf: "SP", documento: "11111111000111", cidade: "CAMPINAS (SP)" }],
    [2, { codigo: 2, uf: "SP", documento: "22222222000122", cidade: "SAO PAULO (SP)" }],
    [3, { codigo: 3, uf: "SP", documento: "33333333000133", cidade: "SAO PAULO (SP)" }],
  ]);
  const r = calcularDesempenhoOmie({
    representantes: reps,
    territorios,
    clientes: [],
    unidades: [{ id: "u2", uf: "SP", cidade: "São Paulo", cnpj: "22.222.222/0001-22" }],
    unidadesManuais: [],
    notas: [nota(1, 1, ""), nota(2, 2, ""), nota(3, 3, "")],
    clientesOmie,
    subregioes,
    unidadesSubregiao: [{ unidade_id: "u2", subregiao_id: "sN" }],
  });
  const regra = Object.fromEntries(
    r.clientes.map((c) => [c.cliente, [c.representanteId, c.regra, c.subregiao]]),
  );
  expect(regra[1]).toEqual([DDD19, "subregiao", "DDD 19"]);
  expect(regra[2]).toEqual([NORTE, "subregiao", "Capital · Zona Norte"]);
  expect(regra[3]).toEqual([UF_REP, "uf", undefined]);
});

it("formulário: lê cidades por linha e aponta conflito com outra sub-região da UF", () => {
  expect(lerCidades("Campinas\n\n  Itu ;Salto")).toEqual(["Campinas", "Itu", "Salto"]);
  expect(
    cidadesEmConflito({ id: null, uf: "SP", cidades: ["campinas", "Itu"] }, subregioes),
  ).toEqual([{ cidade: "campinas", subregiao: "DDD 19" }]);
});
