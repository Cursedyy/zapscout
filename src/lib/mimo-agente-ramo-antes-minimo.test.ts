import { describe, expect, it } from "vitest";
import { configInicialAgente, respostaDeterministicaAgente, revisaoRespostaAgente, type DadosAgente, type MensagemAgente } from "./mimo-agente";
import {
  PERGUNTA_MINIMO_REVENDA_AGENTE as MINIMO, PERGUNTA_NEGOCIO_AGENTE as NEGOCIO, PERGUNTA_RAMO_AGENTE as RAMO,
  PERGUNTA_RAMO_DISTRIBUICAO_AGENTE as RAMO_DISTRIBUICAO,
} from "./mimo-agente-opcoes";

const u = (content: string): MensagemAgente => ({ role: "user", content });
const a = (content: string): MensagemAgente => ({ role: "assistant", content });
const c = { ...configInicialAgente, varejo: { url: "https://loja.example/", cupom: "MIMO", cupomAutoaplicado: false, revisado: true } };
const nome: DadosAgente = { nome: { valor: "Ana", evidencia: "Ana" } };
const inicio = [u("Ana"), a("O que melhor descreve você?"), u("Quero revender"), a("Em qual estado você pretende revender?"), u("SP")];
const responder = (m: MensagemAgente[]) => respostaDeterministicaAgente(c, m, nome)!;

// Owner 14/12/2026: 9 of the last 100 conversations declined the minimum and none had the branch on record.
describe("ramo antes do pedido mínimo", () => {
  it("nunca encaminha antes da resposta ao mínimo", () => {
    expect(responder(inicio).resposta).toBe(RAMO);
    const r = responder([...inicio, a(RAMO), u("Mercado")]);
    expect(r).toMatchObject({ resposta: MINIMO, estado: "agente", encaminhar: false });
    expect(revisaoRespostaAgente([...inicio, a(RAMO), u("Mercado")], r)).toBeNull();
  });
  it("quem recusa o mínimo fica com estado e ramo registrados e vai para o site", () => {
    const r = responder([...inicio, a(RAMO), u("Mercado"), a(MINIMO), u("Não")]);
    expect(r).toMatchObject({ estado: "agente", encaminhar: false,
      dados: { cidade_uf: { valor: "SP" }, estabelecimento: { valor: "Mercado" } } });
    expect(r.resposta).toContain(c.varejo.url);
    expect(r.resumo).toContain("Recusou o pedido mínimo de R$ 1.000,00. Ramo: Mercado.");
  });
  it("consumo próprio sem mínimo perguntado não ganha recusa no resumo", () => {
    expect(responder([u("Ana"), a("O que melhor descreve você?"), u("Consumo próprio")]).resumo).not.toContain("Recusou");
  });
  it("só a profissão: pergunta do negócio antes do mínimo", () => {
    const m = [...inicio, a(RAMO), u("Motorista")];
    expect(responder(m).resposta).toBe(NEGOCIO);
    expect(responder([...m, a(NEGOCIO), u("Por conta própria")]).resposta).toBe(MINIMO);
  });
  it("conversa na ordem antiga: mínimo aceito segue para o ramo e encaminha sem repetir o mínimo", () => {
    const m = [...inicio, a(MINIMO), u("Sim")];
    expect(responder(m).resposta).toBe(RAMO);
    expect(responder([...m, a(RAMO), u("Mercado")])).toMatchObject({ estado: "humano", motivo: "pre_qualificacao_pendente_revisao" });
  });
  it("distribuidor continua sem pergunta de mínimo", () => {
    const m = [u("Ana"), a("O que melhor descreve você?"), u("Quero distribuir"), a("Em qual estado você pretende distribuir?"), u("SP")];
    expect(responder(m).resposta).toBe(RAMO_DISTRIBUICAO);
    expect(responder([...m, a(RAMO_DISTRIBUICAO), u("Alimentos")])).toMatchObject({ estado: "humano", encaminhar: true });
  });
});
