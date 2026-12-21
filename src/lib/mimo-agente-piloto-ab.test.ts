import { describe, expect, it } from "vitest";
import {
  avisoPilotoB,
  entregaPilotoB,
  grupoPilotoAgente,
  grupoTelefonePilotoAB,
  horarioComercialPilotoAB,
  MOTIVO_PILOTO_B,
  pilotoBAgente,
  recusaCatalogoPilotoB,
  saudacaoPilotoB,
  silencioPilotoB,
  transicaoPilotoBNoTexto,
} from "./mimo-agente-piloto-ab";
import { ABERTURA_AGENTE, opcoesPerguntaAgente, PERGUNTA_ASSUNTO_AGENTE } from "./mimo-agente-opcoes";
import { perguntaPendenteAgente } from "./mimo-agente-lembretes";
import {
  configInicialAgente, encaminharNoLimiteAgente, respostaContingenciaAgente, respostaDeterministicaAgente, respostaSeguraAgente,
  type DadosAgente, type MensagemAgente, type ResultadoAgente,
} from "./mimo-agente";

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
  it("no sim, abre as perguntas sem mandar o catálogo ainda", () => {
    const r = pilotoBAgente([u("Oi"), a(abertura.resposta), u("Ricardo"), a(oferta().resposta), u("Sim, pode enviar")], {}, telB, DURANTE)!;
    expect(r).toMatchObject({ estado: "agente", encaminhar: false });
    expect(r.materialSolicitado).toBeUndefined();
    expect(r.resposta).toBe("Perfeito, Ricardo! Antes de enviar, são três perguntas rápidas. O que melhor descreve você?");
    expect(opcoesPerguntaAgente(r.resposta)).toHaveLength(9);
  });
  it("com a ficha de revenda completa, o sim já manda o catálogo", () => {
    const d = (valor: string) => ({ valor, evidencia: valor });
    const r = pilotoBAgente([u("Oi"), a(abertura.resposta), u("Ricardo"), a(oferta().resposta), u("Sim")],
      { revenda: d("Quero revender"), cidade_uf: d("Bahia"), estabelecimento: d("Mercado") }, telB, DURANTE)!;
    expect(r).toMatchObject({ estado: "humano", encaminhar: true, motivo: MOTIVO_PILOTO_B, materialSolicitado: "catalogo" });
    expect(transicaoPilotoBNoTexto(r.resposta)).toBe(true);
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

describe("qualificação do B", () => {
  const c = { ...configInicialAgente, tamanho: 350 };
  /** Same order as the worker: B flow, A rules (no model), limit, B ending. */
  function conversar(falas: string[]) {
    const m: MensagemAgente[] = [];
    let dados: DadosAgente = {};
    const saidas: ResultadoAgente[] = [];
    for (const fala of falas) {
      m.push(u(fala));
      const r = pilotoBAgente(m, dados, telB, DURANTE) ?? entregaPilotoB(m, encaminharNoLimiteAgente(c, m, respostaSeguraAgente(c, m, dados,
        respostaDeterministicaAgente(c, m, dados) ?? respostaContingenciaAgente(c, m, dados))));
      dados = r.dados;
      saidas.push(r);
      m.push(a(r.resposta));
      if (r.estado !== "agente") break;
    }
    return { m, dados, saidas, fim: saidas.at(-1)! };
  }
  const sim = ["Oi", "Ricardo", "Sim, pode enviar"];
  const passou = { estado: "humano", encaminhar: true, motivo: MOTIVO_PILOTO_B, materialSolicitado: "catalogo" };

  it("revendedor: perfil, estado, ramo e então catálogo com o Matheus, sem pedido mínimo", () => {
    const { saidas, fim, dados } = conversar([...sim, "Quero revender", "Bahia", "Farmácia"]);
    expect(saidas.map((r) => r.resposta).slice(2)).toEqual([
      "Perfeito, Ricardo! Antes de enviar, são três perguntas rápidas. O que melhor descreve você?",
      "Em qual estado você pretende revender?",
      "Qual é o seu ramo de atuação?",
      expect.stringMatching(/^Perfeito, Ricardo! Segue nosso catálogo\./),
    ]);
    expect(fim).toMatchObject(passou);
    expect(dados).toMatchObject({ nome: { valor: "Ricardo" }, cidade_uf: { valor: "Bahia" }, estabelecimento: { valor: "Farmácia" } });
    expect(saidas.some((r) => /mínimo|R\$/.test(r.resposta))).toBe(false);
  });
  it("distribuidor termina do mesmo jeito", () => {
    const { saidas, fim } = conversar([...sim, "Quero distribuir", "Paraná", "Alimentos"]);
    expect(saidas[3].resposta).toBe("Em qual estado você pretende distribuir?");
    expect(fim).toMatchObject(passou);
  });
  it("pessoa física e 'outro' seguem as regras do ramo", () => {
    expect(conversar([...sim, "Quero revender", "SP", "Revendo por conta própria"]).fim).toMatchObject(passou);
    const outro = conversar([...sim, "Quero revender", "SP", "Outro ramo", "Vendo doces"]);
    expect(outro.saidas[5].resposta).toContain("Que tipo de produto ou serviço");
    expect(outro.fim).toMatchObject(passou);
  });
  it("consumidor, representante e influenciador seguem o caminho de sempre, sem o Matheus", () => {
    for (const perfil of ["Consumo próprio", "Quero ser representante", "Quero parceria como influenciador"]) {
      const { fim, saidas } = conversar([...sim, perfil]);
      expect(saidas).toHaveLength(4);
      expect(fim.motivo).not.toBe(MOTIVO_PILOTO_B);
      expect(fim.materialSolicitado).toBeUndefined();
      expect(transicaoPilotoBNoTexto(fim.resposta)).toBe(false);
    }
  });
  it("pedido de pessoa ou dúvida comercial no meio das perguntas leva o catálogo junto; pedido para parar, não", () => {
    expect(conversar([...sim, "Quero falar com um atendente"]).fim).toMatchObject(passou);
    for (const duvida of ["Qual o valor das barrinhas?", "Me passa a tabela de preços", "Qual o pedido mínimo?"]) {
      const { saidas, fim } = conversar([...sim, "Quero revender", duvida]);
      expect([duvida, saidas.length, fim.motivo]).toEqual([duvida, 5, MOTIVO_PILOTO_B]);
    }
    const parar = conversar([...sim, "Pare de me mandar mensagem"]).fim;
    expect(parar.motivo).toBe("parar");
    expect(parar.materialSolicitado).toBeUndefined();
  });
  it("silêncio durante as perguntas: catálogo e Matheus; fora delas, nada muda", () => {
    const { m, dados } = conversar([...sim, "Quero revender"]);
    const r = silencioPilotoB(m, dados)!;
    expect(r).toMatchObject(passou);
    expect(r.resposta).toMatch(/^Olá, Ricardo! Para não te deixar esperando, segue nosso catálogo\./);
    expect(transicaoPilotoBNoTexto(r.resposta)).toBe(true);
    expect(silencioPilotoB(conversar(["Oi", "Ricardo"]).m, {})).toBeNull();
    expect(silencioPilotoB(conversar([...sim, "Consumo próprio"]).m, {})).toBeNull();
    expect(silencioPilotoB(conversar([...sim, "Quero revender", "Bahia", "Mercado"]).m, {})).toBeNull();
  });
  it("quem recusou o catálogo continua no fluxo A, com o pedido mínimo", () => {
    const { fim } = conversar(["Oi", "Ricardo", "Agora não", "Quero revender", "Bahia", "Farmácia"]);
    expect(fim.resposta).toContain("pedido mínimo");
    expect(fim.estado).toBe("agente");
  });
});
