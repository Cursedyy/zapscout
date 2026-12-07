import { describe, it, expect } from "vitest";
import {
  documentoDreVazio,
  ENTRADAS_DRE,
  METAS_PERCENTUAIS_DRE,
  TRIBUTOS_DRE,
} from "./mimo-televendas-dre";
import {
  periodosTelevendas,
  montarOperacionalTelevendas,
  pendenciasValidacaoTelevendas,
  salvarTelevendasSchema,
  validarTelevendasSchema,
} from "./mimo-televendas";
import { podeAbrirPagina, PAPEIS_MIMO } from "./mimo-acesso";
export function dreSintetica(competencia = "2001-02-01") {
  const d = documentoDreVazio(competencia);
  for (const l of [d.orcado, d.realizado]) {
    for (const k of ENTRADAS_DRE) l.valores[k] = "0";
    for (const k of METAS_PERCENTUAIS_DRE) l.metasPercentuais[k] = "0";
    for (const k of TRIBUTOS_DRE) l.tributos[k] = { taxa: null, apurado: "0" };
    l.clientes = 0;
    l.margemAntesDeducoes = "0";
  }
  return d;
}
describe("competências e apuração Tele Vendas", () => {
  it("inclui todos os dias e semanas sem sair do mês, inclusive ano bissexto", () => {
    const p = periodosTelevendas("2000-02-01");
    expect(p.filter((x) => x.tipo === "dia")).toHaveLength(29);
    expect(p.every((x) => x.inicio >= "2000-02-01" && x.fim <= "2000-02-29")).toBe(true);
  });
  it("exige todas as entradas, mas aceita mês completo zerado sem dividir por zero", () => {
    expect(pendenciasValidacaoTelevendas(documentoDreVazio("2001-02-01")).length).toBeGreaterThan(
      30,
    );
    expect(pendenciasValidacaoTelevendas(dreSintetica())).toEqual([]);
    const d = dreSintetica();
    d.realizado.tributos.icms = { taxa: null, apurado: null };
    expect(pendenciasValidacaoTelevendas(d)).toContain("realizado.icms");
  });
  it("rejeita metas fora do mês, identidade e fotografia forjadas", () => {
    expect(
      salvarTelevendasSchema.safeParse({
        competencia: "2001-02-01",
        versao: 0,
        documento: dreSintetica(),
        fonte: "Financeiro",
        metas: {
          "mes:2001-03-01": {
            faturamento: null,
            clientes: null,
            capturados: null,
            qualificados: null,
            convertidos: null,
          },
        },
      }).success,
    ).toBe(false);
    expect(
      validarTelevendasSchema.safeParse({
        competencia: "2001-02-01",
        versao: 1,
        responsavelFinanceiro: "Pessoa",
        comprovacao: "Documento",
        operacional: [],
        ator: "outro",
      }).success,
    ).toBe(false);
  });
  it("restringe navegação à gestão", () => {
    for (const papel of PAPEIS_MIMO)
      expect(podeAbrirPagina(papel, "/mimo/televendas")).toBe(
        ["administrador", "gestor"].includes(papel),
      );
  });
  it("apura únicos de cada período, coorte de entrada e moeda exata", () => {
    const pedido = {
      id: "a",
      lead_id: "l",
      total: 101,
      status: "confirmado",
      created_at: "2001-02-01T12:00:00Z",
    };
    const p = montarOperacionalTelevendas(
      "2001-02-01",
      [
        pedido,
        { ...pedido, id: "b", created_at: "2001-02-02T12:00:00Z" },
        { ...pedido, id: "c", amostra: true },
        { ...pedido, id: "d", status: "cancelado" },
        { ...pedido, id: "e", created_at: "2001-02-01T01:00:00Z" },
      ],
      [{ id: "l", entrada_em: "2001-02-01T12:00:00Z", qualificacao: "qualificado" }],
      [{ ...pedido, lead_id: "l", primeira_confirmacao: "2001-02-05T12:00:00Z" }],
    );
    expect(p[0].realizado).toEqual({
      faturamento: "2.02",
      clientes: 1,
      capturados: 1,
      qualificados: 1,
      convertidos: 1,
    });
    expect(
      p.filter((x) => x.tipo === "dia").reduce((s, x) => s + (x.realizado.clientes ?? 0), 0),
    ).toBe(2);
    expect(
      montarOperacionalTelevendas("2001-02-01", [{ ...pedido, lead_id: null }], [], [])[0].realizado
        .clientes,
    ).toBeNull();
    expect(() => montarOperacionalTelevendas("2001-02-01", [pedido, pedido], [], [])).toThrow(
      /duplicada/,
    );
  });
});
