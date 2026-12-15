import { describe, expect, it } from "vitest";
import { configAgenteSchema, configInicialAgente, respostaDeterministicaAgente } from "./mimo-agente";
import { PERGUNTA_ASSUNTO_AGENTE, PERGUNTA_RAMO_AGENTE, PERGUNTA_RAMO_DISTRIBUICAO_AGENTE } from "./mimo-agente-opcoes";

const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
// Synthetic retail offer (no real values needed for the flow).
const config = configAgenteSchema.parse({
  ...configInicialAgente,
  varejo: { url: "https://loja.exemplo.com.br/", cupom: "CUPOMTESTE", cupomAutoaplicado: false, revisado: true },
});
// Real conversation of 07/12/2026 (distributor ad), lead data replaced.
const inicio = [
  u("Olá! Quero ser distribuidor MiMo no Sul."), a("Como você se chama?"), u("Ana"),
  a("Em qual estado você pretende distribuir?"), u("Rio Grande do Sul"), u("Três Palmeiras RS"),
  a(PERGUNTA_RAMO_DISTRIBUICAO_AGENTE),
];

describe("lead sem distribuidora na pergunta do ramo da distribuidora", () => {
  for (const resposta of ["Tem ter distribuidora nao tenho", "Não tenho distribuidora", "não sou distribuidor", "Ainda não tenho"]) {
    it(`"${resposta}" volta ao menu de perfil em vez de marcar o ramo e encaminhar`, () => {
      const r = respostaDeterministicaAgente(config, [...inicio, u(resposta)], {}, false, true)!;
      expect(r.resposta.endsWith(PERGUNTA_ASSUNTO_AGENTE)).toBe(true);
      expect(r.resposta).toContain("Não precisa ter distribuidora");
      expect(r.estado).toBe("agente");
      expect(r.encaminhar).toBe(false);
    });
  }

  it("depois do menu, 'Era pra mim mesmo' recebe o site com o cupom", () => {
    const menu = respostaDeterministicaAgente(config, [...inicio, u("Tem ter distribuidora nao tenho")], {}, false, true)!;
    const r = respostaDeterministicaAgente(config, [...inicio, u("Tem ter distribuidora nao tenho"), a(menu.resposta), u("Era pra mim mesmo")], {}, false, true)!;
    expect(r.resposta).toContain("https://loja.exemplo.com.br/");
    expect(r.resposta).toContain("CUPOMTESTE");
    expect(r.encaminhar).toBe(false);
  });

  it("'não tenho distribuidora, é para mim mesmo' vai direto ao site", () => {
    const r = respostaDeterministicaAgente(config, [...inicio, u("não tenho distribuidora, é pra mim mesmo")], {}, false, true)!;
    expect(r.resposta).toContain("CUPOMTESTE");
  });

  it("um ramo de verdade segue o fluxo normal", () => {
    const r = respostaDeterministicaAgente(config, [...inicio, u("Alimentos e bebidas")], {}, false, true);
    expect(r?.resposta ?? "").not.toContain("Não precisa ter distribuidora");
  });
});

import { repeticaoImediataAgente } from "./mimo-agente";
describe("mesma pergunta duas vezes seguidas", () => {
  const r = (resposta: string, extra: Record<string, unknown> = {}) =>
    ({ resposta, dados: {}, estado: "agente" as const, encaminhar: false, motivo: "", resumo: "", ...extra });
  const conversa = [...inicio, u("Três palmeiras RS")];
  it("não reenvia a pergunta que acabou de sair quando o lead só completou a informação", () => {
    expect(repeticaoImediataAgente(conversa, r(PERGUNTA_RAMO_DISTRIBUICAO_AGENTE))).toBe(true);
  });
  it("responde se o lead fez uma pergunta, se a resposta mudou ou se é encaminhamento", () => {
    expect(repeticaoImediataAgente([...inicio, u("como assim?")], r(PERGUNTA_RAMO_DISTRIBUICAO_AGENTE))).toBe(false);
    expect(repeticaoImediataAgente(conversa, r("Que tipo de produto você vende?"))).toBe(false);
    expect(repeticaoImediataAgente(conversa, r(PERGUNTA_RAMO_DISTRIBUICAO_AGENTE, { encaminhar: true }))).toBe(false);
  });
});

describe("pergunta genérica do ramo", () => {
  const generica = [u("Oi"), a("Olá! Aqui é o atendimento da MiMo. Como você se chama?"), u("Bruno"),
    a(PERGUNTA_ASSUNTO_AGENTE), u("Distribuidor(a)"), a("Em qual estado você pretende revender?"), u("Paraná"), a(PERGUNTA_RAMO_AGENTE)];
  it("'não tenho distribuidora' volta ao menu de perfil", () => {
    const r = respostaDeterministicaAgente(config, [...generica, u("não tenho distribuidora")], {}, false, true)!;
    expect(r.resposta.endsWith(PERGUNTA_ASSUNTO_AGENTE)).toBe(true);
    expect(r.resposta).toContain("Não precisa ter distribuidora");
  });
  it("'não tenho loja ainda' segue o caminho de quem está começando", () => {
    const r = respostaDeterministicaAgente(config, [...generica, u("não tenho loja ainda")], {}, false, true);
    expect(r?.resposta ?? "").not.toContain("Não precisa ter distribuidora");
  });
});
