import { describe, expect, it } from "vitest";
import { configInicialAgente, faltantesParaEscalarAgente, respostaDeterministicaAgente, INICIO_SEM_NEGOCIO_AGENTE, leituraMetaAgente, memoriaClienteAgente, promptLeituraMetaAgente, propostaFornecedorAgente, representacaoAgente, RESPOSTA_OFERTA_TERCEIROS_AGENTE, respostaMetaAgente, type MensagemAgente } from "./mimo-agente";
import { ABERTURA_AGENTE, PERGUNTA_META_AGENTE, PERGUNTA_NOME_AGENTE, opcoesPerguntaAgente, textoOpcaoAgente } from "./mimo-agente-opcoes";
import { FORMULARIO_REPRESENTANTE_AGENTE } from "./mimo-agente-formularios";
import { perguntaPendenteAgente } from "./mimo-agente-lembretes";

describe("triagem MiMo do Meta Ads", () => {
  const user = (content: string): MensagemAgente => ({ role: "user", content });
  const assistant = (content: string): MensagemAgente => ({ role: "assistant", content });
  const responder = (mensagens: MensagemAgente[], resumo = "", catalogo = true) =>
    respostaMetaAgente(configInicialAgente, mensagens, {}, resumo, catalogo)!;
  // Opening of the conversations started before 21/12/2026: they keep the name-first flow.
  const LEGADO = "Olá! Aqui é o atendimento da MiMo. Como você se chama?";

  it("21/12/2026: perfil primeiro; revenda pede só nome e estado que faltam e vai ao consultor", () => {
    const abertura = responder([user("Olá! Tenho interesse e queria mais informações, por favor.")]);
    expect(abertura.resposta).toBe(ABERTURA_AGENTE);
    expect(opcoesPerguntaAgente(abertura.resposta)).toHaveLength(9);
    const m = [user("Olá! Tenho interesse e queria mais informações, por favor."), assistant(abertura.resposta)];
    // Something that is not a choice gets the menu again; the ad text never counts as a profile.
    expect(responder([...m, user("Ana")]).resposta).toBe("Para eu te direcionar, escolha uma das opções.\n\nO que melhor descreve você?");
    m.push(user(textoOpcaoAgente("mimo_perfil_mercado")!));
    const nome = responder(m, abertura.resumo);
    expect(nome.resposta).toBe(PERGUNTA_NOME_AGENTE);
    m.push(assistant(nome.resposta), user("Ana"));
    const estado = responder(m, nome.resumo);
    expect(estado.resposta).toBe("Em qual estado você pretende revender?");
    m.push(assistant(estado.resposta), user("SP"));
    expect(responder(m, estado.resumo)).toMatchObject({ encaminhar: true, estado: "humano", motivo: "atendimento_humano" });
  });

  it("coleta apenas os dados faltantes e oferece revenda, representação e dúvida (conversa antiga)", () => {
    const mensagens = [user("Oi"), assistant(LEGADO), user("Ana")];
    const abertura = { resumo: "" };
    const triagem = responder(mensagens, abertura.resumo);
    expect(triagem.resposta).toContain("estado você atua");
    mensagens.push(assistant(triagem.resposta), user("SP"));
    const ramo = responder(mensagens, triagem.resumo);
    expect(ramo.resposta).toBe("Qual é o seu ramo de atuação?");
    mensagens.push(assistant(ramo.resposta), user("Padaria"));
    const escolha = responder(mensagens, ramo.resumo);
    expect(escolha.resposta).toBe(PERGUNTA_META_AGENTE);
    expect(opcoesPerguntaAgente(escolha.resposta)).toEqual([
      "Quero revender|mimo_meta_consultor", "Representante|mimo_representacao", "Tirar uma dúvida|mimo_meta_duvida",
    ]);
    expect(perguntaPendenteAgente([...mensagens, assistant(escolha.resposta)])).toBe(PERGUNTA_META_AGENTE);
  });

  it("separa revenda de representante no menu final, inclusive no menu antigo", () => {
    const antes = [user("Meu nome é Ana, SP, ramo: padaria"), assistant(PERGUNTA_META_AGENTE)];
    const memoria = responder([antes[0]]).dados;
    const final = (m: MensagemAgente[]) => respostaMetaAgente(configInicialAgente, m, memoria, "", true);
    const toque = (id: string) => [...antes, user(textoOpcaoAgente(id)!)];
    expect(final(toque("mimo_meta_consultor"))).toMatchObject({ encaminhar: true, motivo: "atendimento_humano" });
    expect(final([...antes, user("Falar com consultor")])).toMatchObject({ encaminhar: true });
    // 21/12/2026: whoever has a business and taps Representante stays in resale (consultant), never the form.
    expect(final(toque("mimo_representacao"))).toMatchObject({ encaminhar: true, motivo: "atendimento_humano" });
    expect(representacaoAgente(toque("mimo_representacao"), memoria)).toBeNull();
    const semNegocio = [user("Oi"), assistant(PERGUNTA_META_AGENTE), user(textoOpcaoAgente("mimo_representacao")!)];
    expect(respostaMetaAgente(configInicialAgente, semNegocio, {}, "", true)).toBeNull();
    expect(representacaoAgente(semNegocio, {})).toMatchObject({
      resposta: FORMULARIO_REPRESENTANTE_AGENTE, encaminhar: false, motivo: "representacao",
    });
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
    expect(inicio).toMatchObject({ encaminhar: false, resposta: `Vou pedir a um consultor para falar com você. ${ABERTURA_AGENTE}` });
    mensagens.push(assistant(LEGADO), user("Ana"));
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

  it("pedido de catálogo espera o perfil (o menu não vai na legenda) e sai uma vez quando é revenda", () => {
    const mensagens = [user("Pode mandar o catálogo?")];
    const r = responder(mensagens);
    expect(r.materialSolicitado).toBeUndefined();
    expect(r.resposta).toBe(ABERTURA_AGENTE);
    mensagens.push(assistant(r.resposta), user(textoOpcaoAgente("mimo_perfil_emporio")!));
    const catalogo = responder(mensagens);
    expect(catalogo).toMatchObject({ materialSolicitado: "catalogo", resposta: `Segue o catálogo de produtos MiMo. ${PERGUNTA_NOME_AGENTE}` });
    expect(responder(mensagens, "", false)).toMatchObject({ encaminhar: true, motivo: "material_indisponivel" });
    mensagens.push(assistant(catalogo.resposta), user("Ana"));
    expect(responder(mensagens).materialSolicitado).toBeUndefined();
  });
  describe("leitura da resposta pelo modelo (conversa real de 18/12/2026)", () => {
    const P = "Em qual estado você atua e qual é o seu ramo de atividade?";
    const inicio = [user("Oi"), assistant(LEGADO), user("KARRIEL"), assistant(P)];
    const modelo = (dados: object, situacao = "indefinido") => ({ resposta: "ok", dados, encaminhar: false, motivo: "", situacao });
    const par = (valor: string, evidencia = valor) => ({ valor, evidencia });
    const ler = (m: MensagemAgente[], bruto: unknown) =>
      respostaMetaAgente(configInicialAgente, m, {}, "Atendimento Meta Ads", true, leituraMetaAgente(m, bruto))!;

    it("só pede a leitura quando a pergunta de estado ou ramo está pendente", () => {
      expect(promptLeituraMetaAgente([...inicio, user("Sp são Paulo")])).toContain(P);
      expect(promptLeituraMetaAgente([user("Oi"), assistant(LEGADO), user("KARRIEL")])).toBeNull();
      expect(promptLeituraMetaAgente(inicio)).toBeNull();
    });

    it("entende estado e ramo em mensagens separadas e não repete a pergunta", () => {
      const m = [...inicio, user("Tenho uma loja de produtos naturais"), user("Sp são Paulo"), user("Registro")];
      // Without the model the fixed rules miss the state (the reported failure).
      expect(respostaMetaAgente(configInicialAgente, m, {}, "Atendimento Meta Ads", true)!.dados.cidade_uf).toBeUndefined();
      const r = ler(m, modelo({ cidade_uf: par("SP", "Sp são Paulo"), estabelecimento: par("loja de produtos naturais", "Tenho uma loja de produtos naturais") }));
      expect(r.resposta).toBe(PERGUNTA_META_AGENTE);
      expect(r.dados.cidade_uf?.valor).toBe("Sp são Paulo");
      expect(r.dados.estabelecimento?.valor).toBe("loja de produtos naturais");
    });

    it("não grava a cidade como ramo e pede só o ramo que falta", () => {
      const m = [...inicio, user("Estado são Paulo, cidade registro")];
      expect(respostaMetaAgente(configInicialAgente, m, {}, "Atendimento Meta Ads", true)!.dados.estabelecimento?.valor).toBe("cidade registro");
      const r = ler(m, modelo({ cidade_uf: par("são Paulo", "Estado são Paulo") }));
      expect(r.dados.estabelecimento).toBeUndefined();
      expect(r.resposta).toBe("Qual é o seu ramo de atuação?");
    });

    it("recusa o que o lead não escreveu: estado deduzido da cidade e ramo inventado", () => {
      const m = [...inicio, user("Registro, espero resposta")];
      const lido = leituraMetaAgente(m, modelo({ cidade_uf: par("SP", "sp"), estabelecimento: par("mercado") }));
      expect(lido.dados).toEqual({});
      expect(leituraMetaAgente(m, modelo({ cidade_uf: par("SP", "Registro") })).dados).toEqual({});
      expect(ler(m, modelo({ cidade_uf: par("SP", "Registro") })).resposta).toBe(P);
      expect(() => leituraMetaAgente(m, { resposta: "ok" })).toThrow();
    });

    it("quem oferece o próprio serviço recebe a resposta aprovada, uma vez, sem perder os dados", () => {
      const m = [...inicio, user("Design gráfico e social mídia, desenvolvimento digital e comercias publicitários reais e animado"),
        user("Sp são Paulo"), user("Registro"), user("Querem ver uma amostra de previa?\nOu acessar meu Instagram?")];
      const bruto = modelo({ cidade_uf: par("Sp"), estabelecimento: par("Design gráfico e social mídia") }, "oferta_terceiros");
      const r = ler(m, bruto);
      expect(r).toMatchObject({ resposta: RESPOSTA_OFERTA_TERCEIROS_AGENTE, encaminhar: false, estado: "agente" });
      expect(r.resumo.startsWith("Atendimento Meta Ads")).toBe(true);
      expect(r.dados.cidade_uf?.valor).toBe("Sp");
      // Interest in MiMo keeps the triage, whatever the model says.
      const revenda = [...inicio, user("SP, tenho uma agência e quero revender MiMo")];
      // Resale with name, state and branch goes straight to the consultant (21/12/2026).
      expect(ler(revenda, modelo({ cidade_uf: par("SP"), estabelecimento: par("agência") }, "oferta_terceiros")))
        .toMatchObject({ encaminhar: true, motivo: "atendimento_humano" });
    });
  });

  describe("21/12/2026: só escala com nome, estado e ramo coerentes", () => {
    const UF_RAMO = "Em qual estado você atua e qual é o seu ramo de atividade?";
    const inicio = (resposta: string) => [user("Olá! Quero conhecer a linha MiMo para revender."),
      assistant("Olá! Aqui é o atendimento da MiMo. Como você se chama?"), user("Regina"), assistant(UF_RAMO), user(resposta)];

    it("desempregada (mesmo com erro de digitação) está fora do perfil: site e formulário, sem qualificar nem encaminhar", () => {
      const mensagens = inicio("São Paulo e estou desenpregada");
      const lido = leituraMetaAgente(mensagens, { resposta: "ok", encaminhar: false, motivo: "", situacao: "revenda", dados: {
        cidade_uf: { valor: "São Paulo", evidencia: "São Paulo" }, estabelecimento: { valor: "estou desenpregada", evidencia: "estou desenpregada" } } });
      expect(responder(mensagens)).toBeNull();
      expect(respostaMetaAgente(configInicialAgente, mensagens, {}, "", true, lido)).toBeNull();
      const c = { ...configInicialAgente, varejo: { url: "https://www.mimoessepode.com.br/", cupom: "MIMOCONSULTOR", cupomAutoaplicado: false, revisado: true } };
      const r = respostaDeterministicaAgente(c, mensagens, {});
      expect(r).toMatchObject({ estado: "agente", encaminhar: false });
      expect(r?.resposta.startsWith(INICIO_SEM_NEGOCIO_AGENTE)).toBe(true);
      expect(r?.resposta).toContain("https://www.mimoessepode.com.br/");
      expect(r?.resposta).toContain(FORMULARIO_REPRESENTANTE_AGENTE);
      // From then on it is the own-consumption path: never resale questions again.
      const depois = [...mensagens, assistant(r!.resposta), user("Quero revender")];
      expect(responder(depois)).toBeNull();
      // A business declared afterwards brings resale back.
      expect(responder([...depois, user("Na verdade tenho um mercado")])?.encaminhar).toBe(false);
    });

    it("local não vira ramo e \"Eu moro em coribe Ba\" dá o estado", () => {
      const mensagens = inicio("Eu moro em coribe    Ba");
      const r = responder(mensagens);
      expect(r.resposta).toBe("Qual é o seu ramo de atuação?");
      expect(r.dados.cidade_uf?.valor).toMatch(/Ba$/);
      expect(r.dados.estabelecimento).toBeUndefined();
      expect(memoriaClienteAgente(mensagens, {}).estabelecimento).toBeUndefined();
      const lido = leituraMetaAgente(mensagens, { resposta: "ok", encaminhar: false, motivo: "", situacao: "revenda", dados: {
        cidade_uf: { valor: "Ba", evidencia: "Ba" }, estabelecimento: { valor: "Eu moro em coribe", evidencia: "Eu moro em coribe" } } });
      expect(lido.dados.estabelecimento).toBeUndefined();
    });

    it("ramo real segue passando", () => {
      const mensagens = inicio("BA, tenho uma loja de roupas infantis");
      const r = responder(mensagens);
      expect(r.resposta).toBe(PERGUNTA_META_AGENTE);
      expect(faltantesParaEscalarAgente(r.dados)).toEqual([]);
    });
  });
});
