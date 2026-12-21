import { describe, expect, it, vi } from "vitest";

// The model never helps here: the way out must come from the server rules.
const modelo = vi.hoisted(() => ({ resposta: "" }));
vi.mock("./gemini.server", () => ({ chamarGemini: async () => modelo.resposta }));

import { configInicialAgente, memoriaClienteAgente, respostaSeguraAgente, type DadosAgente, type MensagemAgente } from "./mimo-agente";
import { gerarRespostaAgente } from "./mimo-agente-modelo.server";
import { PERGUNTA_MINIMO_REVENDA_AGENTE as MINIMO, PERGUNTA_RAMO_AGENTE as RAMO, PERGUNTA_RAMO_DISTRIBUICAO_AGENTE as RAMO_DISTRIBUICAO } from "./mimo-agente-opcoes";

const u = (content: string): MensagemAgente => ({ role: "user", content });
const a = (content: string): MensagemAgente => ({ role: "assistant", content });
const c = { ...configInicialAgente, varejo: { url: "https://loja.example/", cupom: "MIMO", cupomAutoaplicado: false, revisado: true } };
const EXEMPLO = "Que tipo de produto ou serviço você vende ou pretende vender?";
const GENERICA = '{"resposta":"Entendi! Pode me contar mais?","dados":{},"encaminhar":false}';

async function conversar(falas: string[], resposta = GENERICA) {
  modelo.resposta = resposta;
  const mensagens: MensagemAgente[] = [];
  let dados: DadosAgente = {};
  const turnos = [];
  for (const fala of falas) {
    mensagens.push(u(fala));
    const r = respostaSeguraAgente(c, mensagens, dados, await gerarRespostaAgente(c, mensagens, dados).catch(() => null));
    dados = r.dados;
    mensagens.push(a(r.resposta));
    turnos.push(r);
    if (r.estado !== "agente") break;
  }
  return turnos;
}
const inicio = ["Oi", "Quero revender", "Ana", "SP"];

describe("lead que não sabe dizer o ramo", () => {
  it.each([["Outro", "Não sei ainda"], ["Não sei", "Talvez doces, não sei"]])("%s, %s: segue para o mínimo e encaminha marcado", async (primeira, segunda) => {
    const t = await conversar([...inicio, primeira, segunda, "Sim"]);
    expect(t.map((r) => r.resposta).slice(3, 6)).toEqual([RAMO, EXEMPLO, MINIMO]);
    expect(t.at(-1)).toMatchObject({ estado: "humano", motivo: "pre_qualificacao_pendente_revisao",
      dados: { estabelecimento: { valor: `${segunda} (ramo não informado)` } } });
    expect(t.filter((r) => r.resposta === RAMO)).toHaveLength(1);
  });
  it("recusa do mínimo continua indo para o site", async () => {
    const t = await conversar([...inicio, "Outro", "Não sei ainda", "Não"]);
    expect(t.at(-1)).toMatchObject({ estado: "agente", encaminhar: false });
    expect(t.at(-1)!.resposta).toContain(c.varejo.url);
  });
  it("ramo que o modelo entende vale no lugar da marca", async () => {
    const fala = "não sei explicar direito mas eu monto festa infantil com a minha irmã";
    const t = await conversar([...inicio, "Outro", fala],
      '{"resposta":"Entendi!","dados":{"estabelecimento":{"valor":"festa infantil","evidencia":"monto festa infantil"}},"encaminhar":false}');
    expect(t.at(-1)).toMatchObject({ resposta: MINIMO, dados: { estabelecimento: { valor: "festa infantil" } } });
  });
  const ate = [u("Quero revender"), a(RAMO), u("Outro"), a(EXEMPLO)];
  it("ramo dito depois substitui a marca", () => {
    const salvos = memoriaClienteAgente([...ate, u("Não sei ainda")], {});
    expect(salvos.estabelecimento?.valor).toBe("Não sei ainda (ramo não informado)");
    expect(memoriaClienteAgente([...ate, u("Não sei ainda"), a(EXEMPLO), u("Vendo doces")], salvos).estabelecimento?.valor).toBe("Vendo doces");
  });
  it.each(["Como assim?", "Quero falar com um atendente", "É para consumo próprio", "Pare de mandar mensagens"])("não marca: %s", (texto) => {
    expect(memoriaClienteAgente([...ate, u(texto)], {}).estabelecimento?.valor ?? "").not.toContain("ramo não informado");
  });
  it("uma única resposta vaga à primeira pergunta ainda não marca; a segunda do distribuidor marca", () => {
    expect(memoriaClienteAgente([a(RAMO), u("Não sei")], {}).estabelecimento).toBeUndefined();
    expect(memoriaClienteAgente([a(RAMO_DISTRIBUICAO), u("Não sei"), a(RAMO_DISTRIBUICAO), u("Ainda não sei")], {}).estabelecimento?.valor)
      .toBe("Ainda não sei (ramo não informado)");
  });
});
