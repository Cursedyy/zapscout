import { describe, expect, it, vi } from "vitest";
import {
  AGENTE_REDES,
  apresentacaoRedes,
  automaticaRedes,
  decidirRedes,
  ESPERA_PESSOA_REDES,
  historicoRedes,
  LEGENDA_CATALOGO_REDES,
  lerConversaRedes,
  limparTextoRedes,
  promptRedes,
  RESPOSTA_EQUIPE_REDES,
  retornoPelaLojaRedes,
  telefoneRedes,
  type ConversaRedes,
  esperaEquipeDesde,
  haQuanto,
} from "./mimo-redes-agente";
import {
  conferirMensalRedes,
  processarRedes,
  type DependenciasRedes,
} from "./mimo-redes-agente.server";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));

const conversa = (extra: Partial<ConversaRedes> = {}): ConversaRedes =>
  lerConversaRedes({
    id: "c1",
    reserva: "r1",
    empresa_id: "e1",
    vinculo_id: "v1",
    telefone: "5541999990001",
    respostas: 0,
    catalogo_enviado: false,
    contato_compras: null,
    contato: "Loja",
    campanha: "Mundo Verde · piloto chip 1",
    mensagem_campanha: "Olá! Quem fala é o time da MiMo Esse Pode. Você cuida das compras?",
    unidade: { nome: "Mundo Verde Água Verde", rede: "Mundo Verde", cidade: "Curitiba", uf: "PR" },
    mensagens: [
      {
        direcao: "recebida",
        texto: "Bom dia, contato para compras é o 41 9-9912-6763 Mirian.",
        em: null,
      },
    ],
    catalogo: { id: "m1", path: "e1/m1.pdf", mime: "application/pdf" },
    ...extra,
  });
const modelo = (o: object) =>
  JSON.stringify({ motivo: "", contato_compras: null, interesse: "indefinido", resumo: "", ...o });

describe("roteiro das redes", () => {
  it("o prompt fala da rede, proíbe valores e manda passar para a equipe", () => {
    const p = promptRedes(conversa());
    expect(p).toMatch(/homologada da rede Mundo Verde/);
    expect(p).toMatch(/Nunca informe preço/);
    expect(p).toMatch(/acao "equipe"/);
    // 11/12/2026: a loja indicou a Mirian e o agente chamou quem escreveu de "Mirian".
    expect(p).toMatch(/quem escreveu NÃO é essa pessoa/);
    expect(promptRedes(conversa({ catalogo: null }))).toMatch(/catálogo não está disponível/);
    expect(promptRedes(conversa({ catalogo_enviado: true }))).toMatch(/já foi enviado/);
  });

  it("campanha do mês: não se apresenta de novo nem pergunta quem compra", () => {
    const p = promptRedes(conversa({ mensal: true }));
    expect(p).toMatch(/já conversou com a MiMo antes/);
    expect(p).toMatch(/Não pergunte quem cuida das compras/);
    expect(p).not.toMatch(/Descobrir quem cuida das compras/);
    expect(p).toMatch(/Nunca informe preço/);
  });

  it("o histórico abre com a mensagem da campanha e junta mensagens seguidas da loja", () => {
    const h = historicoRedes(
      conversa({
        mensagens: [
          { direcao: "recebida", texto: "Bom dia", em: null },
          { direcao: "recebida", texto: "Sou eu", em: null },
        ],
      }),
    );
    expect(h.map((m) => m.role)).toEqual(["assistant", "user"]);
    expect(h[1].content).toBe("Bom dia\nSou eu");
  });

  it("telefone do contato de compras com DDD vira 55 + DDD + número", () => {
    expect(telefoneRedes("41 9-9912-6763")).toBe("5541999126763");
    expect(telefoneRedes("(41) 3333-4444")).toBe("554133334444");
    expect(telefoneRedes("99912-6763")).toBeNull();
  });

  it("contato de compras indicado: anota e passa para a equipe", () => {
    const d = decidirRedes(
      modelo({
        resposta: "Agradeço! Nossa equipe comercial vai falar com a Mirian.",
        acao: "equipe",
        motivo: "Indicou o contato de compras.",
        contato_compras: { nome: "Mirian", telefone: "41 9-9912-6763" },
        interesse: "sim",
      }),
      conversa(),
    );
    expect(d).toMatchObject({
      estado: "equipe",
      catalogo: false,
      contatoCompras: { nome: "Mirian", telefone: "5541999126763" },
    });
  });

  it("nunca fala de valores: troca a resposta pela passagem para a equipe", () => {
    const d = decidirRedes(
      modelo({ resposta: "A caixa sai por R$ 89,90.", acao: "responder" }),
      conversa(),
    );
    expect(d).toMatchObject({ texto: RESPOSTA_EQUIPE_REDES, estado: "equipe" });
    expect(
      decidirRedes(modelo({ resposta: "Damos 10% de desconto", acao: "responder" }), conversa())
        .estado,
    ).toBe("equipe");
  });

  it("catálogo só se existe e ainda não foi enviado", () => {
    expect(
      decidirRedes(modelo({ resposta: "Segue o catálogo!", acao: "catalogo" }), conversa()),
    ).toMatchObject({
      catalogo: true,
      estado: "agente",
    });
    expect(
      decidirRedes(
        modelo({ resposta: "Segue o catálogo!", acao: "catalogo" }),
        conversa({ catalogo: null }),
      ),
    ).toMatchObject({ catalogo: false, estado: "equipe", texto: RESPOSTA_EQUIPE_REDES });
    expect(
      decidirRedes(
        modelo({ resposta: "Segue!", acao: "catalogo" }),
        conversa({ catalogo_enviado: true }),
      ).estado,
    ).toBe("equipe");
  });

  it("o prompt fala como fornecedor, trata resposta automática e não oferece o catálogo na legenda", () => {
    const p = promptRedes(conversa());
    expect(p).toMatch(/a MiMo é a FORNECEDORA/);
    expect(p).toMatch(/Resposta automática da loja/);
    expect(p).toMatch(/legenda do próprio PDF/);
    expect(p).toMatch(/Nunca se corrija/);
  });

  // Caso real, Cia da Saúde 11/12/2026: resposta automática da loja e o agente respondeu como comprador.
  it("limpa papel trocado, autocorreção e oferta do catálogo na legenda dele", () => {
    const d = decidirRedes(
      modelo({
        resposta:
          "Obrigado, quer dizer, agradeço o retorno! Temos interesse em conhecer os produtos e, se fizer sentido para a loja, em comprar direto pela Cia da Saúde. Posso enviar o catálogo para vocês darem uma olhada.",
        acao: "catalogo",
      }),
      conversa(),
    );
    expect(d).toMatchObject({ texto: "Agradeço o retorno!", catalogo: true, estado: "agente" });
    expect(
      decidirRedes(
        modelo({ resposta: "Posso te mandar o catálogo?", acao: "catalogo" }),
        conversa(),
      ).texto,
    ).toBe(LEGENDA_CATALOGO_REDES);
    expect(limparTextoRedes("Obrigada! Quem cuida das compras?", false)).toBe(
      "Agradeço! Quem cuida das compras?",
    );
    // Antes de enviar, oferecer o catálogo numa resposta comum continua permitido.
    expect(limparTextoRedes("Posso enviar o catálogo?", false)).toBe("Posso enviar o catálogo?");
    expect(limparTextoRedes("Posso enviar o catálogo?", true)).toBe("");
  });

  // Caso real, Cia da Saúde 14/12/2026: "Como podemos ajudar?" e o agente mandou só "Obrigada".
  it.each(["Obrigada", "Obrigado!", "Muito obrigada 💚", "Agradeço o retorno!"])(
    "só agradecer (%s) vira o assunto e a pergunta de quem compra",
    (resposta) => {
      const d = decidirRedes(modelo({ resposta, acao: "responder" }), conversa());
      expect(d).toMatchObject({ estado: "agente", catalogo: false });
      expect(d.texto).toBe(
        "Agradeço o retorno! Somos fornecedores homologados da Mundo Verde, e a loja pode comprar direto com a gente. Quem cuida das compras aí?",
      );
      expect(
        decidirRedes(modelo({ resposta, acao: "responder" }), conversa({ respostas: 1 })).texto,
      ).toBe("Agradeço! Quem cuida das compras aí na loja?");
    },
  );

  it("agradecimento continua valendo ao encerrar ou com o contato de compras já anotado", () => {
    expect(
      decidirRedes(modelo({ resposta: "Obrigada", acao: "encerrar", interesse: "nao" }), conversa())
        .texto,
    ).toBe("Agradeço");
    expect(
      decidirRedes(
        modelo({ resposta: "Obrigada!", acao: "responder" }),
        conversa({ contato_compras: { nome: "Ana", telefone: "5541999990002" } }),
      ).texto,
    ).toBe("Agradeço!");
  });

  it("depois do limite de respostas a conversa vai para a equipe", () => {
    const d = decidirRedes(
      modelo({ resposta: "Claro!", acao: "responder" }),
      conversa({ respostas: AGENTE_REDES.maxRespostas - 1 }),
    );
    expect(d.estado).toBe("equipe");
    expect(d.texto).toBe("Claro!");
  });

  it("sem interesse encerra; JSON com texto em volta é aceito", () => {
    const d = decidirRedes(
      "Resposta:\n" +
        modelo({ resposta: "Agradeço a atenção!", acao: "encerrar", interesse: "nao" }),
      conversa(),
    );
    expect(d).toMatchObject({ estado: "encerrada", interesse: "nao" });
    expect(() => decidirRedes("sem json", conversa())).toThrow();
  });
});

// Caso real, Bio Mundo 14/12/2026: o WhatsApp da loja respondeu sozinho à campanha.
const SAUDACAO =
  "Bem-vindo(a) à Bio mundo 💚\nA saúde e o bem-estar da sua família é o que importa pra nós ☺️\nMe conta… como você se chama e como podemos te ajudar?";
const msg = (direcao: "recebida" | "enviada" | "equipe", texto: string) => ({
  direcao,
  texto,
  em: null,
});

describe("mensagem automática da loja", () => {
  it.each([
    SAUDACAO,
    "A loja agradece seu contato. Como podemos ajudar?",
    "Olá! Em que posso ajudar?",
    "Olá, no momento não podemos atender, em breve retornaremos.",
    "Nosso horário de atendimento é de 8h às 18h.",
  ])("antes da apresentação, apresenta: %s", (t) =>
    expect(automaticaRedes(conversa({ mensagens: [msg("recebida", t)] }))).toBe("apresentar"),
  );

  it.each([
    "Bom dia, sou eu mesma",
    "Agradecemos o contato, mas não temos interesse",
    "Bem-vindo! Para compras fale com a Ana: 41 99999-0002",
    "Bem-vindo! Digite 1 para vendas ou 2 para fornecedores",
    "Bem-vindo!\n1 - Vendas\n2 - Financeiro",
    "Oi",
  ])("gente, dado útil ou menu fica com o modelo: %s", (t) =>
    expect(automaticaRedes(conversa({ mensagens: [msg("recebida", t)] }))).toBeNull(),
  );

  it("depois da apresentação, espera uma pessoa em vez de conversar com o robô", () => {
    const depois = (...t: string[]) =>
      automaticaRedes(
        conversa({
          mensagens: [
            msg("recebida", SAUDACAO),
            msg("enviada", "Olá! Aqui é da MiMo."),
            ...t.map((x) => msg("recebida", x)),
          ],
        }),
      );
    expect(depois(SAUDACAO)).toBe("esperar");
    expect(depois("Aguarde, em breve um atendente retornará.")).toBe("esperar");
    expect(depois(SAUDACAO, "Oi, sou a Ana, pode falar")).toBeNull();
    // Pode ser uma pessoa perguntando: não fica sem resposta.
    expect(depois("Oi, em que posso ajudar?")).toBeNull();
  });

  it("escolher a opção do menu ainda não é se apresentar", () =>
    expect(
      automaticaRedes(
        conversa({
          mensagens: [
            msg("recebida", "Digite 2 para fornecedores"),
            msg("enviada", "2"),
            msg("recebida", "Aguarde, em breve um atendente retornará."),
          ],
        }),
      ),
    ).toBe("apresentar"));

  it("a apresentação diz quem é, o assunto e pede quem compra", () => {
    const d = apresentacaoRedes(conversa());
    expect(d).toMatchObject({ catalogo: true, estado: "agente" });
    expect(d.texto).toMatch(/assistente comercial da MiMo Esse Pode, .*da Mundo Verde/);
    expect(d.texto).toMatch(/Segue o nosso catálogo\. É com você ou pode me passar o contato\?$/);
    const sem = apresentacaoRedes(conversa({ catalogo_enviado: true }));
    expect(sem.catalogo).toBe(false);
    expect(sem.texto).not.toMatch(/catálogo/);
  });
});

describe("worker do agente das redes", () => {
  const deps = (extra: Partial<DependenciasRedes> = {}) => {
    const d = {
      reservar: vi.fn(async (): Promise<unknown> => conversa()),
      gerar: vi.fn(async () =>
        modelo({ resposta: "Que bom! Posso te mandar o catálogo?", acao: "responder" }),
      ),
      token: vi.fn(async () => "tok"),
      transcrever: vi.fn(
        async (): Promise<string | null> => "[Transcrição de áudio]\nPode mandar o catálogo",
      ),
      urlCatalogo: vi.fn(async (): Promise<string | null> => "https://arquivo/c.pdf"),
      preparar: vi.fn(async () => true),
      enviarTexto: vi.fn(async (): Promise<string | null> => "w1"),
      enviarCatalogo: vi.fn(async (): Promise<string | null> => "w2"),
      concluir: vi.fn(async () => undefined),
      ...extra,
    };
    return d;
  };

  it("saudação automática: apresenta sem modelo; repetida, não envia nada", async () => {
    const a = deps({
      reservar: vi.fn(async () => conversa({ mensagens: [msg("recebida", SAUDACAO)] })),
    });
    expect(await processarRedes(a)).toBe("respondida");
    expect(a.gerar).not.toHaveBeenCalled();
    expect(a.enviarCatalogo).toHaveBeenCalledOnce();
    const b = deps({
      reservar: vi.fn(async () =>
        conversa({
          mensagens: [
            msg("recebida", SAUDACAO),
            msg("enviada", "Olá! Aqui é da MiMo."),
            msg("recebida", SAUDACAO),
          ],
        }),
      ),
    });
    expect(await processarRedes(b)).toBe("cancelada");
    expect(b.gerar).not.toHaveBeenCalled();
    expect(b.enviarTexto).not.toHaveBeenCalled();
    expect(b.concluir).toHaveBeenCalledWith(expect.anything(), {
      envio: "cancelada",
      erro: ESPERA_PESSOA_REDES,
    });
  });

  it.each([
    "Bom dia, tudo bem? É Berg. Vou encaminhar seu contato para o responsável pelas compras da loja.",
    "Andrea, ela vai entrar em contato com vc.👍",
    "Ela entrará em contato com vcs.",
  ])("agradece e encerra quando a loja combina o retorno: %s", async (texto) => {
    const d = deps({
      reservar: vi.fn(async () => conversa({ mensagens: [msg("recebida", texto)] })),
    });
    expect(await processarRedes(d)).toBe("respondida");
    expect(d.gerar).not.toHaveBeenCalled();
    expect(d.enviarCatalogo).not.toHaveBeenCalled();
    expect(d.enviarTexto).toHaveBeenCalledWith(
      "tok",
      "5541999990001",
      "Combinado, agradeço o retorno! Ficamos à disposição.",
      expect.any(Number),
    );
    expect(d.concluir).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        envio: "enviada",
        estado: "encerrada",
        interesse: "indefinido",
        contato_compras: null,
      }),
    );
  });

  it.each([
    "Andrea cuida das compras.",
    "Ela não vai entrar em contato com vocês.",
    "Ela vai entrar em contato com vocês?",
    "Ela vai entrar em contato com vcs. Qual é o preço?",
  ])("mantém o fluxo normal para %s", (texto) => {
    expect(retornoPelaLojaRedes(conversa({ mensagens: [msg("recebida", texto)] }))).toBeNull();
  });

  it("sem nada na fila fica ocioso", async () => {
    expect(await processarRedes(deps({ reservar: vi.fn(async () => null) }))).toBe("ocioso");
  });

  it("responde pelo chip com tempo digitando e registra", async () => {
    const d = deps();
    expect(await processarRedes(d)).toBe("respondida");
    expect(d.preparar).toHaveBeenCalledWith(
      expect.objectContaining({ id: "c1" }),
      "Que bom! Posso te mandar o catálogo?",
    );
    expect(d.enviarTexto).toHaveBeenCalledWith(
      "tok",
      "5541999990001",
      "Que bom! Posso te mandar o catálogo?",
      expect.any(Number),
    );
    expect(d.concluir).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ envio: "enviada", message_id: "w1", estado: "agente" }),
    );
  });

  it("manda o catálogo como documento com a resposta na legenda", async () => {
    const d = deps({
      gerar: vi.fn(async () => modelo({ resposta: "Segue o catálogo!", acao: "catalogo" })),
    });
    await processarRedes(d);
    expect(d.enviarCatalogo).toHaveBeenCalledWith(
      "tok",
      "5541999990001",
      "https://arquivo/c.pdf",
      "application/pdf",
      "Segue o catálogo!",
    );
    expect(d.concluir).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ catalogo: true }),
    );
  });

  it("catálogo que não abre: passa para a equipe em vez de prometer o arquivo", async () => {
    const d = deps({
      gerar: vi.fn(async () => modelo({ resposta: "Segue o catálogo!", acao: "catalogo" })),
      urlCatalogo: vi.fn(async () => null),
    });
    await processarRedes(d);
    expect(d.enviarTexto).toHaveBeenCalledWith(
      "tok",
      expect.any(String),
      RESPOSTA_EQUIPE_REDES,
      expect.any(Number),
    );
    expect(d.concluir).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ estado: "equipe", catalogo: false }),
    );
  });

  it("conversa assumida no meio do caminho não envia", async () => {
    const d = deps({ preparar: vi.fn(async () => false) });
    expect(await processarRedes(d)).toBe("cancelada");
    expect(d.enviarTexto).not.toHaveBeenCalled();
    expect(d.concluir).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ envio: "cancelada" }),
    );
  });

  it("falha do modelo ou do envio fica para nova tentativa", async () => {
    const a = deps({ gerar: vi.fn(async () => Promise.reject(Error("timeout"))) });
    expect(await processarRedes(a)).toBe("falha");
    expect(a.enviarTexto).not.toHaveBeenCalled();
    const b = deps({ enviarTexto: vi.fn(async () => Promise.reject(Error("UAZAPI 500"))) });
    expect(await processarRedes(b)).toBe("falha");
    expect(b.concluir).toHaveBeenCalledWith(expect.anything(), {
      envio: "falha",
      erro: "Envio: UAZAPI 500",
    });
  });

  it("última mensagem não é da loja: não responde", async () => {
    const d = deps({
      reservar: vi.fn(async () =>
        conversa({ mensagens: [{ direcao: "enviada", texto: "Oi", em: null }] }),
      ),
    });
    expect(await processarRedes(d)).toBe("cancelada");
    expect(d.gerar).not.toHaveBeenCalled();
  });

  it("transcreve o áudio antes de chamar o modelo; sem chave, o modelo vê o marcador", async () => {
    const audio = { direcao: "recebida" as const, texto: "[audio]", em: null, message_id: "a1" };
    const d = deps({ reservar: vi.fn(async () => conversa({ mensagens: [audio] })) });
    expect(await processarRedes(d)).toBe("respondida");
    expect(d.transcrever).toHaveBeenCalledWith(expect.anything(), "tok", "a1");
    expect(JSON.stringify(vi.mocked(d.gerar).mock.calls[0])).toMatch(/Pode mandar o catálogo/);
    const sem = deps({
      reservar: vi.fn(async () => conversa({ mensagens: [audio] })),
      transcrever: vi.fn(async () => null),
    });
    expect(await processarRedes(sem)).toBe("respondida");
    expect(JSON.stringify(vi.mocked(sem.gerar).mock.calls[0])).toMatch(/\[audio\]/);
  });

  it("contato de compras: roteiro próprio, nunca anota outro contato e espera resposta automática", async () => {
    const compras = (texto: string) =>
      conversa({ compras: true, contato: "Ana", mensagens: [msg("recebida", texto)] });
    const d = deps({
      reservar: vi.fn(async () => compras("Pode sim")),
      gerar: vi.fn(async () =>
        modelo({
          resposta: "Segue o nosso catálogo!",
          acao: "catalogo",
          contato_compras: { nome: "X", telefone: "41999998888" },
        }),
      ),
    });
    expect(await processarRedes(d)).toBe("respondida");
    expect(vi.mocked(d.gerar).mock.calls[0][0]).toMatch(
      /responde, pelo WhatsApp, Ana, responsável pelas compras/,
    );
    expect(d.concluir).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ catalogo: true, contato_compras: null }),
    );
    const auto = deps({
      reservar: vi.fn(async () => compras("Olá! Seja bem-vindo à Loja X. Em breve retornaremos.")),
    });
    expect(await processarRedes(auto)).toBe("cancelada");
    expect(auto.gerar).not.toHaveBeenCalled();
  });
});

it("campanha do mês para quem só teve resposta automática segue o roteiro de primeiro contato", async () => {
  const mensal = async (textos: string[]) =>
    ((await conferirMensalRedes(conversa({ mensal: true }), async () => textos)) as ConversaRedes)
      .mensal;
  expect(await mensal(["Agradecemos seu contato! Em breve retornaremos."])).toBe(false);
  expect(await mensal(["Agradecemos seu contato!", "Oi, sou eu que compro"])).toBe(true);
  const ler = vi.fn(async () => []);
  await conferirMensalRedes(conversa(), ler);
  expect(ler).not.toHaveBeenCalled();
});

it("conta a espera desde o aviso do agente até a equipe responder", () => {
  const m = (direcao: string, hora: number) => ({ direcao, em: `2026-12-18T${hora}:00:00Z` });
  const base = [m("recebida", 10), m("enviada", 11), m("recebida", 12)];
  expect(esperaEquipeDesde(base)).toBe(m("", 11).em);
  expect(esperaEquipeDesde([...base, m("equipe", 13)])).toBeNull();
  expect(esperaEquipeDesde([...base, m("equipe", 13), m("recebida", 14)])).toBe(m("", 14).em);
  expect(esperaEquipeDesde([])).toBeNull();
  const agora = new Date("2026-12-20T12:00:00Z");
  expect(haQuanto("2026-12-20T11:20:00Z", agora)).toBe("há 40 min");
  expect(haQuanto("2026-12-19T12:00:00Z", agora)).toBe("há 24 h");
  expect(haQuanto("2026-12-17T12:00:00Z", agora)).toBe("há 3 dias");
});

it("caso CIA 151 (23/12/2026): prometeu a equipe junto com o catálogo, passa para a equipe", () => {
  const c = conversa({
    mensagens: [{ direcao: "recebida", texto: "sou eu mesmo", em: null }],
  });
  const d = decidirRedes(
    modelo({
      acao: "catalogo",
      interesse: "sim",
      resposta:
        "Que ótimo, obrigado não, agradeço o retorno! Segue o nosso catálogo. Para comprar direto com a gente, a equipe comercial vai chamar por aqui em breve.",
    }),
    c,
  );
  expect(d).toMatchObject({ estado: "equipe", catalogo: true });
  expect(d.motivo).not.toBe("");
  expect(d.texto).toMatch(/^Que ótimo, agradeço o retorno!/);
  const so = decidirRedes(modelo({ acao: "catalogo", resposta: "Segue o nosso catálogo!" }), c);
  expect(so.estado).toBe("agente");
  expect(limparTextoRedes("Obrigada! Não trabalhamos com isso.", false)).toMatch(/Não trabalhamos/);
});
