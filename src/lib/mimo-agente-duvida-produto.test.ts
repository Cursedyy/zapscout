import { describe, expect, it } from "vitest";
import {
  configAgenteSchema,
  configInicialAgente,
  encerramentoRevendaAgente,
  esclarecimentoMarketingAgente,
  memoriaClienteAgente,
  parceriaInfluenciaAgente,
  representacaoAgente,
  respostaDeterministicaAgente,
  revisaoRespostaAgente,
  type MensagemAgente,
} from "./mimo-agente";
import { escolhasDuplasAgente } from "./mimo-agente-escolhas";
import {
  ABERTURA_AGENTE,
  PERGUNTA_ASSUNTO_AGENTE as P,
  PERGUNTA_NOME_AGENTE as N,
  opcoesPerguntaAgente,
} from "./mimo-agente-opcoes";
import { respostaProdutoAgente } from "./mimo-agente-produtos";
import { sequenciaInicialAgente } from "./mimo-agente-sequencia";

// Simulator of version 10 on 10/12/2026: product questions were ignored or only half answered.
const c = configAgenteSchema.parse({ ...configInicialAgente, conhecimentoRevisado: true });
const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
function responder(m: MensagemAgente[]) {
  const d = {};
  return (
    escolhasDuplasAgente(m, d) ??
    sequenciaInicialAgente(m, memoriaClienteAgente(m, d)) ??
    encerramentoRevendaAgente(m, d) ??
    parceriaInfluenciaAgente(m, d) ??
    representacaoAgente(m, d) ??
    esclarecimentoMarketingAgente(m, d) ??
    respostaDeterministicaAgente(c, m, d, false, true)
  );
}

describe("ficha de produtos: vários temas e diminutivos", () => {
  it("leite e glúten do mesmo produto são respondidos juntos", () => {
    expect(respostaProdutoAgente("Essas panquequinhas são sem leite e glúten?")).toBe(
      "As misturas para panqueca não contêm glúten. As misturas para panqueca não contêm lactose.",
    );
    expect(respostaProdutoAgente("O bolinho é sem leite e glúten?")).toBe(
      "O Meu Primeiro Bolinho é sem glúten. O Meu Primeiro Bolinho é sem leite e sem ovos.",
    );
  });
  it("dois produtos, ou um tema sem resposta documentada, continuam com a equipe", () => {
    expect(respostaProdutoAgente("A panqueca e o bolinho são sem leite e glúten?")).toBeNull();
    expect(respostaProdutoAgente("Tem leite e glúten?")).toBeNull();
  });
  it("celíaco com aveia continua com a equipe mesmo com dois temas", () => {
    expect(respostaProdutoAgente("Sou celíaca, a panquequinha tem glúten e leite?")).toBeNull();
  });
  it("diminutivos contam como o produto", () => {
    expect(respostaProdutoAgente("As panquequinhas têm açúcar?")).toBe(
      "As misturas para panqueca não têm açúcar adicionado.",
    );
    expect(respostaProdutoAgente("A geleinha tem lactose?")).toBe("As geleias são sem lactose.");
  });
});

describe("dúvida de produto no começo da conversa", () => {
  it("primeira mensagem: responde e pergunta o perfil na abertura", () => {
    const r = responder([u("Essas panquequinhas são sem leite e glúten?")]);
    expect(r?.resposta).toBe(
      "Olá! Aqui é o atendimento da MiMo. As misturas para panqueca não contêm glúten. " +
        `As misturas para panqueca não contêm lactose.\n\nO que melhor descreve você?`,
    );
  });
  it("no lugar do nome: responde e segue com o menu de perfil (com os botões)", () => {
    const r = responder([u("Oi"), a(ABERTURA_AGENTE), u("O bolinho é sem leite e glúten?")]);
    expect(r?.resposta).toBe(
      `O Meu Primeiro Bolinho é sem glúten. O Meu Primeiro Bolinho é sem leite e sem ovos.\n\n${P}`,
    );
    expect(opcoesPerguntaAgente(r!.resposta)?.length).toBeGreaterThan(1);
  });
  it("texto do anúncio, sem pergunta, segue só com a abertura", () => {
    expect(responder([u("Olá! Quero ser distribuidor MiMo no Nordeste, Centro-Oeste e Norte.")])?.resposta)
      .toBe(ABERTURA_AGENTE);
    expect(responder([u("Olá! Sou de uma loja Mundo Verde e quero os produtos MiMo.")])?.resposta)
      .toBe(ABERTURA_AGENTE);
  });
});

describe("dúvida de produto no meio da conversa", () => {
  it("no menu de perfil: responde e repete o menu", () => {
    const r = responder([u("Oi"), a(ABERTURA_AGENTE), u("Ana"), a(P), u("As barrinhas têm glúten?")]);
    expect(r?.resposta).toBe(`As barrinhas não contêm glúten.\n\n${P}`);
  });
  it("na revenda: responde e segue com o próximo dado", () => {
    const r = responder([
      u("Oi"), a(ABERTURA_AGENTE), u("Ana"), a(P), u("Quero revender"),
      a("Em qual estado você pretende revender?"), u("O bolinho é sem lactose?"),
    ]);
    expect(r?.resposta).toBe("O Meu Primeiro Bolinho é sem leite e sem ovos.\n\nEm qual estado você pretende revender?");
  });
  it("a repetição da pergunta pendente não é barrada pela revisão (senão o modelo assumia)", () => {
    const m = [
      u("Essas panquequinhas são sem leite e glúten?"),
      a("Olá! Aqui é o atendimento da MiMo. As misturas para panqueca não contêm glúten. As misturas para panqueca não contêm lactose.\n\nComo você se chama?"),
      u("O bolinho é sem leite e glúten?"),
      a(`O Meu Primeiro Bolinho é sem glúten. O Meu Primeiro Bolinho é sem leite e sem ovos.\n\n${P}`),
      u("Quero revender"), a("Em qual estado você pretende revender?"), u("As barrinhas têm glúten?"),
    ];
    const r = responder(m);
    expect(r?.resposta).toBe("As barrinhas não contêm glúten.\n\nEm qual estado você pretende revender?");
    expect(revisaoRespostaAgente(m, r!)).toBeNull();
    const menu = [u("Oi"), a(ABERTURA_AGENTE), u("Ana"), a(P), u("As barrinhas têm glúten?")];
    expect(revisaoRespostaAgente(menu, responder(menu)!)).toBeNull();
  });
});
