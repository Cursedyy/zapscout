import { describe, expect, it } from "vitest";
import { configInicialAgente, propostaFornecedorAgente, respostaMetaAgente, type MensagemAgente } from "./mimo-agente";
import { ABERTURA_AGENTE, PERGUNTA_META_AGENTE, opcoesPerguntaAgente } from "./mimo-agente-opcoes";
import { perguntaPendenteAgente } from "./mimo-agente-lembretes";

describe("triagem MiMo do Meta Ads", () => {
  const user = (content: string): MensagemAgente => ({ role: "user", content });
  const assistant = (content: string): MensagemAgente => ({ role: "assistant", content });
  const responder = (mensagens: MensagemAgente[], resumo = "", catalogo = true) =>
    respostaMetaAgente(configInicialAgente, mensagens, {}, resumo, catalogo)!;

  it("coleta apenas os dados faltantes e oferece as duas opções", () => {
    const abertura = responder([user("Oi")]);
    expect(abertura.resposta).toBe(ABERTURA_AGENTE);
    const mensagens = [user("Oi"), assistant(abertura.resposta), user("Ana")];
    const triagem = responder(mensagens, abertura.resumo);
    expect(triagem.resposta).toContain("estado você atua");
    mensagens.push(assistant(triagem.resposta), user("SP"));
    const ramo = responder(mensagens, triagem.resumo);
    expect(ramo.resposta).toBe("Qual é o seu ramo de atuação?");
    mensagens.push(assistant(ramo.resposta), user("Padaria"));
    const escolha = responder(mensagens, ramo.resumo);
    expect(escolha.resposta).toBe(PERGUNTA_META_AGENTE);
    expect(opcoesPerguntaAgente(escolha.resposta)).toHaveLength(2);
    expect(perguntaPendenteAgente([...mensagens, assistant(escolha.resposta)])).toBe(PERGUNTA_META_AGENTE);
  });

  it("usa os dados da primeira mensagem e encaminha o pedido comercial direto", () => {
    const r = responder([user("Meu nome é Ana, SP, ramo: padaria. Quero falar com consultor")]);
    expect(r).toMatchObject({ encaminhar: true, estado: "humano", motivo: "atendimento_humano" });
    expect(r.dados.nome?.valor).toBe("Ana");
    expect(r.resposta).not.toContain("mínimo");
  });

  it("retém o pedido de consultor ao completar estado e ramo", () => {
    const mensagens = [user("Quero falar com um consultor")];
    const inicio = responder(mensagens);
    expect(inicio.encaminhar).toBe(false);
    mensagens.push(assistant(inicio.resposta), user("Ana"));
    const triagem = responder(mensagens, inicio.resumo);
    mensagens.push(assistant(triagem.resposta), user("SP e padaria"));
    const final = responder(mensagens, triagem.resumo);
    expect(final).toMatchObject({ encaminhar: true, motivo: "atendimento_humano" });
    expect(final.dados.estabelecimento?.valor).toBe("padaria");
  });

  it("reconhece fornecedor depois da abertura e evita a triagem de revenda", () => {
    const mensagens = [user("Bom dia"), assistant(ABERTURA_AGENTE),
      user("Meu nome é Ana. Trabalhamos com fornecimento de peças industriais. Gostaria de saber quem é o responsável pelas compras ou pelo setor de manutenção. Poderia me direcionar?")];
    const resposta = propostaFornecedorAgente(mensagens, {});
    expect(resposta?.resposta).toContain("equipe de compras ou manutenção");
    expect(resposta?.encaminhar).toBe(false);
    expect(propostaFornecedorAgente([user("Tenho uma loja e quero revender os produtos da MiMo")], {})).toBeNull();
  });

  it("envia o catálogo imediatamente e mantém a abertura pendente", () => {
    const mensagens = [user("Pode mandar o catálogo?")];
    const r = responder(mensagens);
    expect(r.materialSolicitado).toBe("catalogo");
    expect(r.resposta).toContain(ABERTURA_AGENTE);
    expect(responder(mensagens, "", false)).toMatchObject({ encaminhar: true, motivo: "material_indisponivel" });
  });
});
