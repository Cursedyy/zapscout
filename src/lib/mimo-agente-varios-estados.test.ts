import { describe, expect, it } from "vitest";
import {
  configInicialAgente,
  finalizarResultadoAgente,
  memoriaClienteAgente,
  respostaContingenciaAgente,
  respostaDeterministicaAgente,
  respostaSeguraAgente,
  type MensagemAgente,
} from "./mimo-agente";
import {
  estadoDeclaradoNaRespostaAgente,
  estadoExplicitoAgente,
  estadosExplicitosAgente,
} from "./mimo-agente-politica";

const c = { ...configInicialAgente, tamanho: 350 };
const a = (content: string): MensagemAgente => ({ role: "assistant", content });
const u = (content: string): MensagemAgente => ({ role: "user", content });
const REGIAO = "Interior de São Paulo e uma micro região do sul de minas";
const ESCLARECIMENTO = "Não consegui identificar o estado. Me diga onde vai vender. Pode ser só a sigla do estado.";
const RAMO_DISTRIBUIDORA = "Qual é o ramo de atuação da sua distribuidora?";
const distribuidor = (resposta: string): MensagemAgente[] => [
  u("Olá! Vi que a MiMo está nas redes e quero distribuir no Sudeste."),
  a("Como você se chama?"),
  u("Luciana"),
  a("Em qual estado você pretende distribuir?"),
  u(resposta),
];
const proxima = (m: MensagemAgente[]) =>
  respostaDeterministicaAgente(c, m, {}, false, true) ??
  finalizarResultadoAgente(c, m, {}, { resposta: "Certo!", dados: {}, encaminhar: false, motivo: "" }, new Date(), false, true);

describe("distribuidor que atende mais de um estado", () => {
  it("aceita a região com dois estados e segue para o ramo (caso real 04/12/2026)", () => {
    const m = distribuidor(REGIAO + "!");
    expect(memoriaClienteAgente(m, {}).cidade_uf?.valor).toBe(REGIAO);
    const r = proxima(m);
    expect(r).toMatchObject({ estado: "agente", resposta: RAMO_DISTRIBUIDORA, dados: { cidade_uf: { valor: REGIAO } } });
    // Model failure: the contingency also moves on instead of asking the state again.
    const contingencia = respostaContingenciaAgente(c, m, {});
    expect(contingencia.resposta).toBe(RAMO_DISTRIBUIDORA);
    expect(contingencia.resposta).not.toBe(ESCLARECIMENTO);
    expect(respostaSeguraAgente(c, m, {}, null).resposta).toBe(RAMO_DISTRIBUIDORA);
  });

  it("depois do esclarecimento, dois estados são gravados como estão, sem '(estado não informado)' (caso real)", () => {
    const m = [...distribuidor(REGIAO + "!"), a(ESCLARECIMENTO), u("São Paulo e Minas Gerais")];
    expect(memoriaClienteAgente(m, {}).cidade_uf).toEqual({ valor: "São Paulo e Minas Gerais", evidencia: "São Paulo e Minas Gerais" });
    const r = proxima(m);
    expect(r).toMatchObject({ estado: "agente", resposta: RAMO_DISTRIBUIDORA, dados: { cidade_uf: { valor: "São Paulo e Minas Gerais" } } });
    expect(r.dados.cidade_uf?.valor).not.toMatch(/estado não informado/);
    expect(respostaContingenciaAgente(c, m, {}).dados.cidade_uf?.valor).toBe("São Paulo e Minas Gerais");
  });

  it("aceita a região extraída pelo modelo com a fala do lead como evidência", () => {
    const m = distribuidor("Atendo o interior de São Paulo e uma micro região do sul de minas, com caminhão próprio");
    const r = finalizarResultadoAgente(c, m, {}, {
      resposta: "Certo!",
      dados: { cidade_uf: { valor: REGIAO, evidencia: "interior de São Paulo e uma micro região do sul de minas" } },
      encaminhar: false, motivo: "",
    }, new Date(), false, true);
    expect(r).toMatchObject({ estado: "agente", resposta: RAMO_DISTRIBUIDORA });
  });

  it("conclui a pré-qualificação com a região como o lead escreveu", () => {
    const m = [...distribuidor(REGIAO + "!"), a(RAMO_DISTRIBUIDORA), u("Mercados e empórios")];
    const r = proxima(m);
    expect(r).toMatchObject({
      estado: "humano",
      motivo: "pre_qualificacao_pendente_revisao",
      dados: { nome: { valor: "Luciana" }, cidade_uf: { valor: REGIAO }, estabelecimento: { valor: "Mercados e empórios" } },
    });
    expect(r.resumo).toContain(`cidade_uf: ${REGIAO}`);
  });

  it.each([
    ["Interior de SP e sul de Minas", ["SP", "MG"]],
    ["SP e MG", ["SP", "MG"]],
    ["SP, MG", ["SP", "MG"]],
    ["São Paulo e Minas Gerais", ["SP", "MG"]],
    ["sul de minas", ["MG"]],
    ["Minas", ["MG"]],
    ["interior de são paulo", ["SP"]],
    ["Grande SP, interior do Rio de Janeiro e sul de Minas", ["SP", "MG", "RJ"]],
  ])("reconhece a resposta %s", (texto, ufs) => {
    expect(estadoDeclaradoNaRespostaAgente(texto, true)).toEqual({ valor: texto, evidencia: texto });
    expect(estadosExplicitosAgente(texto, true).sort()).toEqual([...ufs].sort());
    const m = distribuidor(texto);
    expect(memoriaClienteAgente(m, {}).cidade_uf?.valor).toBe(texto);
    expect(proxima(m).resposta).toBe(RAMO_DISTRIBUIDORA);
  });

  it.each([
    "não sou de SP nem de MG",
    "talvez SP e MG",
    "SP ou MG",
    "MG, quer dizer, SP e RJ, corrigindo",
    "Campinas",
    "todo o Brasil",
    "vários estados",
    "Santa Catarina Paraná",
  ])("continua sem estado em %s", (texto) => {
    expect(estadoDeclaradoNaRespostaAgente(texto, true)).toBeNull();
    expect(memoriaClienteAgente(distribuidor(texto), {}).cidade_uf?.valor ?? null).not.toBe(texto);
  });

  it("'Minas' só vale MG na resposta ao estado", () => {
    expect(estadosExplicitosAgente("Minas")).toEqual([]);
    expect(estadoExplicitoAgente([u("Tenho a loja Minas Doces")])).toBeNull();
    expect(estadoDeclaradoNaRespostaAgente("Minas")).toBeNull();
    // A shop name with "Minas" is not a region answer even to the state question.
    expect(estadoDeclaradoNaRespostaAgente("Loja Minas Doces", true)).toBeNull();
    // "Sul de Minas" names the state anywhere and keeps the single-state readers working.
    expect(estadoExplicitoAgente([u("Pedido mínimo para o sul de minas?")])).toBe("MG");
  });

  it("o leitor de estado único continua recusando dois estados", () => {
    expect(estadoExplicitoAgente([u("SP e MG")])).toBeNull();
    expect(estadoExplicitoAgente([u("SP")])).toBe("SP");
  });
});
