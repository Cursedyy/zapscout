import { describe, expect, it } from "vitest";
import {
  avisoPilotoB,
  grupoPilotoAgente,
  grupoTelefonePilotoAB,
  horarioComercialPilotoAB,
  MOTIVO_PILOTO_B,
  pilotoBAgente,
  recusaCatalogoPilotoB,
  saudacaoPilotoB,
  transicaoPilotoBNoTexto,
} from "./mimo-agente-piloto-ab";
import { ABERTURA_AGENTE, opcoesPerguntaAgente, PERGUNTA_ASSUNTO_AGENTE } from "./mimo-agente-opcoes";
import { perguntaPendenteAgente } from "./mimo-agente-lembretes";
import type { MensagemAgente } from "./mimo-agente";

const DURANTE = Date.parse("2026-12-16T14:00:00Z"); // 11:00 em Brasília
const telefones = Array.from({ length: 400 }, (_, i) => `55539${String(10000000 + i * 7919).slice(0, 8)}`);
const telB = telefones.find((t) => grupoTelefonePilotoAB(t) === "B")!;
const telA = telefones.find((t) => grupoTelefonePilotoAB(t) === "A")!;
const u = (content: string): MensagemAgente => ({ role: "user", content });
const a = (content: string): MensagemAgente => ({ role: "assistant", content });

describe("grupo do piloto A×B", () => {
  it("divide os telefones perto de metade e é estável", () => {
    const b = telefones.filter((t) => grupoTelefonePilotoAB(t) === "B").length;
    expect(b).toBeGreaterThan(160);
    expect(b).toBeLessThan(240);
    expect(grupoTelefonePilotoAB("+55 (53) 9154-2588")).toBe(grupoTelefonePilotoAB("555391542588"));
  });
  it("só vale de 16/12 00:00 a 18/12 23:59 em Brasília", () => {
    expect(grupoPilotoAgente(telB, Date.parse("2026-12-16T02:59:59Z"))).toBe("A");
    expect(grupoPilotoAgente(telB, Date.parse("2026-12-16T03:00:00Z"))).toBe("B");
    expect(grupoPilotoAgente(telB, Date.parse("2026-12-19T02:59:59Z"))).toBe("B");
    expect(grupoPilotoAgente(telB, Date.parse("2026-12-19T03:00:00Z"))).toBe("A");
  });
  it("saudação pela hora de Brasília", () => {
    expect(saudacaoPilotoB(Date.parse("2026-12-16T13:00:00Z"))).toBe("bom dia");
    expect(saudacaoPilotoB(Date.parse("2026-12-16T16:00:00Z"))).toBe("boa tarde");
    expect(saudacaoPilotoB(Date.parse("2026-12-16T22:00:00Z"))).toBe("boa noite");
  });
});

describe("fluxo B", () => {
  const abertura = pilotoBAgente([u("Oi")], {}, telB, DURANTE)!;
  const oferta = () => pilotoBAgente([u("Oi"), a(abertura.resposta), u("Ricardo")], {}, telB, DURANTE)!;
  it("abre humanizado e termina na pergunta do nome", () => {
    expect(abertura.resposta).toMatch(/^Olá, bom dia! Tudo bem\? Que bom ter você aqui na MiMo!/);
    expect(abertura.resposta.endsWith("Como você se chama?")).toBe(true);
    expect(abertura.estado).toBe("agente");
  });
  it("grupo A e fora da janela seguem o fluxo atual", () => {
    expect(pilotoBAgente([u("Oi")], {}, telA, DURANTE)).toBeNull();
    expect(pilotoBAgente([u("Oi")], {}, telB, Date.parse("2026-12-15T14:00:00Z"))).toBeNull();
    expect(pilotoBAgente([u("Oi"), a(ABERTURA_AGENTE), u("Ricardo")], {}, telB, DURANTE)).toBeNull();
  });
  it("oferece o catálogo pelo nome, com botões e lembrete", () => {
    const r = oferta();
    expect(r.resposta).toMatch(/^Prazer, Ricardo! A MiMo nasceu/);
    expect(r.resposta.endsWith("Posso te apresentar nosso catálogo de produtos e lançamentos?")).toBe(true);
    expect(opcoesPerguntaAgente(r.resposta)).toHaveLength(2);
    expect(perguntaPendenteAgente([u("Oi"), a(abertura.resposta), u("Ricardo"), a(r.resposta)]))
      .toBe("Posso te apresentar nosso catálogo de produtos e lançamentos?");
  });
  it("no sim, manda o catálogo e passa ao consultor na hora", () => {
    const r = pilotoBAgente([u("Oi"), a(abertura.resposta), u("Ricardo"), a(oferta().resposta), u("Sim, pode enviar")], {}, telB, DURANTE)!;
    expect(r).toMatchObject({ estado: "humano", encaminhar: true, motivo: MOTIVO_PILOTO_B, materialSolicitado: "catalogo" });
    expect(r.resposta).toMatch(/^Perfeito, Ricardo! Segue nosso catálogo\./);
    expect(transicaoPilotoBNoTexto(r.resposta)).toBe(true);
    expect(r.resposta).not.toMatch(/Top 100/);
  });
  it("na recusa, respeita e volta ao fluxo A pelo menu de perfil", () => {
    for (const nao of ["Agora não", "não", "Não, obrigado"]) {
      expect(recusaCatalogoPilotoB(nao)).toBe(true);
      const r = pilotoBAgente([u("Oi"), a(abertura.resposta), u("Ricardo"), a(oferta().resposta), u(nao)], {}, telB, DURANTE)!;
      expect(r.estado).toBe("agente");
      expect(r.resposta.endsWith(PERGUNTA_ASSUNTO_AGENTE)).toBe(true);
    }
    expect(recusaCatalogoPilotoB("Sim")).toBe(false);
  });
  it("pedido para parar não entra no fluxo B", () => {
    expect(pilotoBAgente([u("Pare de me mandar mensagem")], {}, telB, DURANTE)).toBeNull();
  });
  it("depois da passagem ao consultor o fluxo B não responde mais", () => {
    const fim = [u("Oi"), a(abertura.resposta), u("Ricardo"), a(oferta().resposta), u("Sim"), a("Perfeito! Segue."), u("ok")];
    expect(pilotoBAgente(fim, {}, telB, DURANTE)).toBeNull();
  });
});

describe("aviso de 5 minutos", () => {
  it("dá o horário limite no horário comercial e avisa fora dele", () => {
    expect(avisoPilotoB(Date.parse("2026-12-16T14:02:00Z"))).toContain("abordar até 11:07");
    expect(avisoPilotoB(Date.parse("2026-12-16T14:02:00Z"))).toContain("Abra a Ficha e clique em Passo 1 · Apresentação");
    expect(horarioComercialPilotoAB(Date.parse("2026-12-16T22:30:00Z"))).toBe(false);
    expect(avisoPilotoB(Date.parse("2026-12-16T22:30:00Z"))).toContain("próximo expediente");
  });
});
