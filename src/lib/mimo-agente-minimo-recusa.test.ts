import { describe, expect, it } from "vitest";
import {
  aguardandoCadastroAgente, configInicialAgente, encerramentoRevendaAgente, memoriaClienteAgente, objetivoConsumoAgente,
  ofertaVarejoAgente, recusaMinimoParaConsumoAgente, respostaDeterministicaAgente, respostaSeguraAgente, revisaoRespostaAgente,
  type DadosAgente,
} from "./mimo-agente";
import {
  PERGUNTA_MINIMO_REDUZIDO_AGENTE as reduzida, PERGUNTA_MINIMO_REFORMULADA_AGENTE as reformulada,
  PERGUNTA_MINIMO_REVENDA_AGENTE as pergunta, opcoesPerguntaAgente,
} from "./mimo-agente-opcoes";

const u = (content: string) => ({ role: "user" as const, content });
const a = (content: string) => ({ role: "assistant" as const, content });
const c = { ...configInicialAgente, varejo: { url: "https://loja.example/", cupom: "MIMO", cupomAutoaplicado: false, revisado: true } };
const nome: DadosAgente = { nome: { valor: "Ana", evidencia: "Ana" } };
const inicio = [u("Ana"), a("O que melhor descreve você?"), u("Quero revender")];
// Owner's decision 09/12/2026: the first refusal gets the R$ 800,00 card/Pix offer; the retail path
// follows only when that offer is refused too.
const apos = (texto: string) => [...inicio, a(pergunta), u(texto)];
const aposReduzida = (texto: string) => [...inicio, a(pergunta), u("Não"), a(reduzida), u(texto)];
const responder = (msgs: ReturnType<typeof apos>) => respostaDeterministicaAgente(c, msgs, nome)!;
const perguntaMinimo = (texto: string) => texto.endsWith(pergunta) || texto.endsWith(reformulada) || texto.endsWith(reduzida);

describe("recusa escrita do pedido mínimo", () => {
  it.each(["Não, achei caro", "Nao obrigada", "É muito caro", "Não tenho esse valor", "Não, obrigado!", "Está fora do meu orçamento"])(
    "leva à oferta de compra pessoal, sem encaminhar: %s", texto => {
      const msgs = aposReduzida(texto);
      const r = responder(msgs);
      expect(r).toMatchObject({ estado: "agente", encaminhar: false, motivo: "" });
      expect(r.resposta).toBe(ofertaVarejoAgente(c, true));
      expect(r.dados.revenda).toBeUndefined();
      expect(memoriaClienteAgente(msgs, nome).minimo_revenda?.valor).toBe("Recusou o pedido mínimo de R$ 1.500,00");
      expect(encerramentoRevendaAgente(msgs, nome)).toBeNull();
      expect(respostaSeguraAgente(c, msgs, nome, null).resposta).toBe(r.resposta);
    });

  it("\"Não tenho esse valor\" não vira condição comercial nem pede dados para a equipe", () => {
    const r = responder(aposReduzida("Não tenho esse valor"));
    expect(r.motivo).not.toBe("condicao_comercial");
    expect(r.resposta).not.toMatch(/estado|ramo|equipe/i);
  });

  it("a oferta depois da recusa abre de forma neutra", () => {
    const r = responder(aposReduzida("Não"));
    expect(r.resposta.startsWith("Entendi!")).toBe(true);
    expect(r.resposta).not.toContain("Que bom");
  });

  it("consumo escolhido direto continua com a abertura de sempre", () => {
    const r = respostaDeterministicaAgente(c, [u("Ana"), a("O que melhor descreve você?"), u("Consumo próprio")], nome)!;
    expect(r.resposta.startsWith("Que bom!")).toBe(true);
  });

  it("a oferta neutra já enviada não é repetida", () => {
    const msgs = aposReduzida("Não, achei caro");
    const r = responder([...msgs, a(ofertaVarejoAgente(c, true)!), u("Ok")]);
    expect(r.resposta).toBe("Obrigada! Para comprar, é só usar o link do site que enviei acima.");
  });

  it("a recusa escrita mantém a exceção do registrar_sinal", () => {
    expect(recusaMinimoParaConsumoAgente(aposReduzida("Não tenho esse valor"))).toBe(true);
    expect(recusaMinimoParaConsumoAgente(aposReduzida("É muito caro"))).toBe(true);
  });
});

describe("oferta de R$ 800,00 no cartão ou Pix (decisão de 09/12/2026)", () => {
  it.each(["Não", "Não, achei caro", "Não tenho esse valor", "É muito caro"])("a primeira recusa recebe a oferta: %s", texto => {
    const r = responder(apos(texto));
    expect(r.resposta).toBe(reduzida);
    expect(r.encaminhar).toBe(false);
    expect(recusaMinimoParaConsumoAgente(apos(texto))).toBe(false);
    expect(opcoesPerguntaAgente(reduzida)).toEqual(opcoesPerguntaAgente(pergunta));
  });
  it("aceitar a oferta segue a revenda e registra o valor", () => {
    const msgs = [...apos("Não"), a(reduzida), u("Sim")];
    const r = responder(msgs);
    expect(r.resposta).toContain("Em qual estado");
    expect(r.dados.minimo_revenda?.valor).toBe("Aceitou pedidos a partir de R$ 800,00 (cartão ou Pix)");
  });
  it("recusar a oferta leva à compra pessoal", () => {
    expect(responder(aposReduzida("Não")).resposta).toBe(ofertaVarejoAgente(c, true));
  });
});

describe("aceite escrito do pedido mínimo", () => {
  it.each(["Sim, pode ser", "Sim, concordo", "concordo", "Sim pode ser", "Tudo bem"])("segue como o botão Sim: %s", texto => {
    const r = responder(apos(texto));
    expect(r.resposta).toContain("Em qual estado");
    expect(r.dados.minimo_revenda).toEqual({ valor: "Aceitou o pedido mínimo de R$ 1.500,00", evidencia: texto });
  });
});

describe("resposta que não decide", () => {
  it.each(["Não, mas dá para parcelar?", "Não sei", "Não é caro, mas quero entender", "Se parcelar eu aceito"])(
    "não vira recusa: %s", texto => {
      const msgs = apos(texto);
      expect(memoriaClienteAgente(msgs, nome).minimo_revenda).toBeUndefined();
      expect(objetivoConsumoAgente(msgs)).toBe(false);
      expect(recusaMinimoParaConsumoAgente(msgs)).toBe(false);
    });

  it("recebe uma reformulação com outras palavras e os mesmos botões", () => {
    const msgs = apos("Talvez");
    const r = responder(msgs);
    expect(r.resposta).toBe(reformulada);
    expect(reformulada).not.toBe(pergunta);
    expect(opcoesPerguntaAgente(r.resposta)).toEqual(["Sim|mimo_minimo_sim", "Não|mimo_minimo_nao"]);
    expect(revisaoRespostaAgente(msgs, r)).toBeNull();
    expect(respostaSeguraAgente(c, msgs, nome, null).resposta).toBe(reformulada);
  });

  it("depois da reformulação, a pergunta não volta e o aceite não é registrado", () => {
    const msgs = [...apos("Talvez"), a(reformulada), u("Talvez")];
    const r = responder(msgs);
    expect(perguntaMinimo(r.resposta)).toBe(false);
    expect(r.resposta).toContain("Em qual estado");
    expect(r.dados.minimo_revenda?.valor).toBe("Não confirmou o pedido mínimo de R$ 1.500,00");
    expect(r.encaminhar).toBe(false);
    expect(perguntaMinimo(respostaSeguraAgente(c, msgs, nome, null).resposta)).toBe(false);
    const seguinte = [...msgs, a(r.resposta), u("SP")];
    expect(perguntaMinimo(responder(seguinte).resposta)).toBe(false);
    expect(memoriaClienteAgente(seguinte, nome).minimo_revenda?.valor).toBe("Não confirmou o pedido mínimo de R$ 1.500,00");
  });

  it("uma pergunta sem resposta na reformulação também encerra a insistência", () => {
    const msgs = [...apos("Talvez"), a(reformulada), u("Dá pra parcelar?")];
    expect(memoriaClienteAgente(msgs, nome).minimo_revenda?.valor).toBe("Não confirmou o pedido mínimo de R$ 1.500,00");
  });

  it.each([["Sim", "Aceitou o pedido mínimo de R$ 1.500,00"], ["Não, achei caro", "Recusou o pedido mínimo de R$ 1.500,00"]])(
    "a reformulação aceita a decisão: %s", (texto, valor) => {
      const msgs = [...apos("Talvez"), a(reformulada), u(texto)];
      expect(memoriaClienteAgente(msgs, nome).minimo_revenda?.valor).toBe(valor);
      const r = responder(msgs);
      if (valor.startsWith("Recusou")) expect(r.resposta).toBe(reduzida);
      else expect(r.resposta).toContain("Em qual estado");
    });
});

describe("regressões", () => {
  it("o follow-up espera a resposta da reformulação", () => {
    expect(aguardandoCadastroAgente([...apos("Talvez"), a(reformulada)])).toBe(true);
  });

  it("os botões do mínimo respeitam os 20 caracteres do WhatsApp", () => {
    for (const p of [pergunta, reformulada])
      for (const opcao of opcoesPerguntaAgente(p)!) expect(opcao.split("|")[0].length).toBeLessThanOrEqual(20);
  });
});

describe("negação do preço ou do problema nunca vira recusa", () => {
  it.each(["Não é muito caro", "Não acho muito caro", "Nem é caro", "Não é tão caro assim", "Nem tá caro", "Não achei caro", "Nem um pouco caro"])(
    "resposta não clara recebe a reformulação: %s", texto => {
      const msgs = apos(texto);
      const r = responder(msgs);
      expect(r.resposta).toBe(reformulada);
      expect(opcoesPerguntaAgente(r.resposta)).toEqual(["Sim|mimo_minimo_sim", "Não|mimo_minimo_nao"]);
      expect(memoriaClienteAgente(msgs, nome).minimo_revenda).toBeUndefined();
      expect(objetivoConsumoAgente(msgs)).toBe(false);
      expect(recusaMinimoParaConsumoAgente(msgs)).toBe(false);
      expect(respostaSeguraAgente(c, msgs, nome, null).resposta).toBe(reformulada);
    });

  it.each(["Não está muito caro, aceito", "Não acho caro, concordo", "Não tenho problema com esse valor", "Não vejo problema", "Sem problema", "Sem problemas!", "Não tem problema nenhum"])(
    "sentido claro de aceite segue como o botão Sim: %s", texto => {
      const r = responder(apos(texto));
      expect(r.resposta).toContain("Em qual estado");
      expect(r.dados.minimo_revenda).toEqual({ valor: "Aceitou o pedido mínimo de R$ 1.500,00", evidencia: texto });
      expect(r.dados.revenda).toBeDefined();
    });

  it.each(["Não, sem problema", "Não acho caro, não concordo", "Problema nenhum, mas não sei"])("mistura de sinais fica sem decisão: %s", texto => {
    const msgs = apos(texto);
    expect(memoriaClienteAgente(msgs, nome).minimo_revenda).toBeUndefined();
    expect(responder(msgs).resposta).toBe(reformulada);
  });

  it.each(["Não, é muito caro", "Não, achei caro"])("a recusa com vírgula depois do não continua recusa: %s", texto => {
    expect(responder(aposReduzida(texto)).resposta).toBe(ofertaVarejoAgente(c, true));
  });
});
