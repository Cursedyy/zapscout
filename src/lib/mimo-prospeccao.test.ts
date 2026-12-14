import { describe, expect, it, vi } from "vitest";
import {
  campanhaProspeccaoSchema,
  diasUteisRestantes,
  montarDestinosProspeccao,
  pedidoSaidaProspeccao,
  renderMensagemProspeccao,
  telefoneProspeccao,
} from "./mimo-prospeccao";
import {
  intervaloEntreEnvios,
  processarProspeccao,
  type TrabalhoProspeccao,
} from "./mimo-prospeccao-worker.server";
import { UazApiError } from "./uazapi.server";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));

const semFiltro = { rede: "", grupo: "", uf: "", classe: "" as const };
const unidade = (id: string, nome: string, extra: object = {}) => ({
  id,
  nome,
  rede: "Rede Sintética",
  grupo: "",
  uf: "SP",
  classe: "",
  situacao: "Não abordado",
  ...extra,
});

describe("prospecção em massa: lista de contatos e mensagem", () => {
  it("aceita só celular brasileiro e normaliza para o formato do banco", () => {
    expect(telefoneProspeccao("(11) 99000-0001")).toBe("5511990000001");
    expect(telefoneProspeccao("+55 11 99000-0001")).toBe("5511990000001");
    expect(telefoneProspeccao("011990000001")).toBe("5511990000001");
    expect(telefoneProspeccao("(11) 3333-4444")).toBeNull();
    expect(telefoneProspeccao("99000-0001")).toBeNull();
    expect(telefoneProspeccao("")).toBeNull();
  });

  it("um contato por unidade (comprador primeiro), um envio por número, só unidades não abordadas do filtro", () => {
    const r = montarDestinosProspeccao(
      [
        unidade("u1", "Bravo"),
        unidade("u2", "Alfa"),
        unidade("u3", "Charlie"),
        unidade("u4", "Delta", { situacao: "Cliente" }),
        unidade("u5", "Eco", { uf: "RJ" }),
        unidade("u6", "Fox"),
      ],
      [
        { unidade_id: "u1", contato_id: "c1", papel: "Proprietário" },
        { unidade_id: "u1", contato_id: "c2", papel: "Comprador" },
        { unidade_id: "u2", contato_id: "c1", papel: "Proprietário" },
        { unidade_id: "u3", contato_id: "c3", papel: "Outro" },
        { unidade_id: "u4", contato_id: "c2", papel: "Comprador" },
        { unidade_id: "u5", contato_id: "c2", papel: "Comprador" },
        { unidade_id: "u6", contato_id: "c1", papel: "Proprietário" },
      ],
      [
        { id: "c1", nome: "Dona Sintética", telefone: "", whatsapp: "(11) 99000-0001" },
        { id: "c2", nome: "comprador teste", telefone: "11990000002", whatsapp: "" },
        { id: "c3", nome: "Fixo", telefone: "(11) 3333-4444", whatsapp: "" },
      ],
      { ...semFiltro, uf: "sp" },
    );
    expect(r).toMatchObject({ unidades: 4, semCelular: 1, repetidos: 1 });
    expect(r.destinos).toEqual([
      {
        unidade_id: "u2",
        contato_id: "c1",
        nome: "Dona Sintética",
        unidade: "Alfa",
        telefone: "5511990000001",
      },
      {
        unidade_id: "u1",
        contato_id: "c2",
        nome: "comprador teste",
        unidade: "Bravo",
        telefone: "5511990000002",
      },
    ]);
  });

  it("monta a mensagem com nome, unidade e variações; sem nome, a saudação fica limpa", () => {
    const m = "{Olá|Oi}, {nome}! Falamos com a unidade {unidade}. {Posso enviar?|Posso mandar?}";
    expect(renderMensagemProspeccao(m, { nome: "ANA maria", unidade: "Alfa" }, () => 0)).toBe(
      "Olá, Ana! Falamos com a unidade Alfa. Posso enviar?",
    );
    expect(renderMensagemProspeccao(m, { nome: "", unidade: "Alfa" }, () => 0.99)).toBe(
      "Oi! Falamos com a unidade Alfa. Posso mandar?",
    );
    expect(renderMensagemProspeccao("Olá, {nome}!", { nome: "11 99000", unidade: "" })).toBe(
      "Olá!",
    );
  });

  it("valida a campanha e estima os dias úteis", () => {
    const base = {
      nome: "Teste",
      mensagem: "Olá! Somos a MiMo, alimentos infantis.",
      vinculoId: crypto.randomUUID(),
      limiteDiario: 40,
      filtros: semFiltro,
    };
    expect(campanhaProspeccaoSchema.safeParse(base).success).toBe(true);
    expect(campanhaProspeccaoSchema.safeParse({ ...base, limiteDiario: 101 }).success).toBe(false);
    expect(campanhaProspeccaoSchema.safeParse({ ...base, mensagem: "curta" }).success).toBe(false);
    expect(diasUteisRestantes(2681, 40)).toBe(68);
    expect(diasUteisRestantes(0, 40)).toBe(0);
  });
});

describe("prospecção em massa: envio", () => {
  const trabalho: TrabalhoProspeccao = {
    id: "e1",
    reserva: "r1",
    empresa_id: "emp",
    campanha_id: "c1",
    vinculo_id: "v1",
    telefone: "5511990000001",
    nome: "Ana",
    unidade: "Alfa",
    mensagem: "{Olá|Oi}, {nome}! Unidade {unidade}.",
  };
  function deps(extra: object = {}) {
    return {
      reservar: vi.fn(async () => ({
        trabalho: trabalho as TrabalhoProspeccao | null,
        indisponivel: false,
      })),
      token: vi.fn(async () => "token-sintetico"),
      imagem: vi.fn(async () => null as string | null),
      enviar: vi.fn(async () => ({ id: "msg-1" }) as { id?: string }),
      concluir: vi.fn(async () => {}),
      sortear: () => 0.5,
      ...extra,
    };
  }

  it("envia uma mensagem e registra o texto enviado", async () => {
    const d = deps();
    expect(await processarProspeccao(d)).toBe("enviada");
    expect(d.enviar).toHaveBeenCalledTimes(1);
    expect(d.enviar).toHaveBeenCalledWith(
      "token-sintetico",
      "5511990000001",
      "Oi, Ana! Unidade Alfa.",
      null,
    );
    expect(d.concluir).toHaveBeenCalledWith(trabalho, "enviada", {
      messageId: "msg-1",
      texto: "Oi, Ana! Unidade Alfa.",
    });
  });

  it("espalha o limite do dia pela janela de 9 horas, com intervalo irregular", () => {
    expect([0, 0.5, 1].map((s) => intervaloEntreEnvios(10, () => s))).toEqual([35, 43, 52]);
    expect(intervaloEntreEnvios(5, () => 0.5)).toBe(86);
    // Nunca menos que o mínimo, mesmo no limite mais alto.
    expect(intervaloEntreEnvios(100, () => 0)).toBe(6);
    // No ritmo médio, e com a espera do cron e do sorteio, os envios do dia cabem na janela.
    for (const n of [5, 10, 20]) {
      expect((n - 1) * (intervaloEntreEnvios(n, () => 0.5) + 5)).toBeLessThan(540);
    }
  });

  it("campanha com imagem: vai numa mensagem só, com o texto como legenda", async () => {
    const d = deps({ imagem: vi.fn(async () => "https://exemplo.test/arte.jpg") });
    expect(await processarProspeccao(d)).toBe("enviada");
    expect(d.enviar).toHaveBeenCalledTimes(1);
    expect(d.enviar).toHaveBeenCalledWith(
      "token-sintetico",
      "5511990000001",
      "Oi, Ana! Unidade Alfa.",
      "https://exemplo.test/arte.jpg",
    );
  });

  it("imagem que não abre: pausa a campanha e não envia só o texto", async () => {
    const d = deps({
      imagem: vi.fn(async () => {
        throw Error("não foi possível abrir a imagem da campanha.");
      }),
    });
    expect(await processarProspeccao(d)).toBe("pausada");
    expect(d.enviar).not.toHaveBeenCalled();
    expect(d.concluir).toHaveBeenCalledWith(trabalho, "pendente", {
      motivo: expect.stringContaining("imagem da campanha"),
    });
  });

  it("pula execuções ao acaso e não faz nada sem fila ou sem a migração", async () => {
    const pulo = deps({ sortear: () => 0.1 });
    expect(await processarProspeccao(pulo)).toBe("aguardando");
    expect(pulo.reservar).not.toHaveBeenCalled();
    const vazia = deps({ reservar: vi.fn(async () => ({ trabalho: null, indisponivel: false })) });
    expect(await processarProspeccao(vazia)).toBe("vazia");
    const semMigracao = deps({
      reservar: vi.fn(async () => ({ trabalho: null, indisponivel: true })),
    });
    expect(await processarProspeccao(semMigracao)).toBe("indisponivel");
    expect(vazia.enviar).not.toHaveBeenCalled();
    expect(semMigracao.enviar).not.toHaveBeenCalled();
  });

  it("número de envio indisponível: devolve à fila, pausa a campanha e não envia", async () => {
    const d = deps({
      token: vi.fn(async () => {
        throw Error("O WhatsApp selecionado precisa estar conectado.");
      }),
    });
    expect(await processarProspeccao(d)).toBe("pausada");
    expect(d.enviar).not.toHaveBeenCalled();
    expect(d.concluir).toHaveBeenCalledWith(trabalho, "pendente", {
      motivo: expect.stringContaining("precisa estar conectado"),
    });
    const caiu = deps({
      enviar: vi.fn(async () => {
        throw new UazApiError("http", "/send/text", 500, true);
      }),
    });
    expect(await processarProspeccao(caiu)).toBe("pausada");
    expect(caiu.concluir).toHaveBeenCalledWith(trabalho, "pendente", expect.anything());
  });

  it("recusa clara vira falha; falha de rede ou aceite sem identificador vira incerta, sem repetir", async () => {
    const recusa = deps({
      enviar: vi.fn(async () => {
        throw new UazApiError("http", "/send/text", 400);
      }),
    });
    expect(await processarProspeccao(recusa)).toBe("falha");
    const rede = deps({
      enviar: vi.fn(async () => {
        throw new UazApiError("tempo", "/send/text");
      }),
    });
    expect(await processarProspeccao(rede)).toBe("incerta");
    expect(rede.enviar).toHaveBeenCalledTimes(1);
    const semId = deps({ enviar: vi.fn(async () => ({})) });
    expect(await processarProspeccao(semId)).toBe("incerta");
    expect(semId.concluir).toHaveBeenCalledWith(
      trabalho,
      "incerta",
      expect.objectContaining({ texto: "Oi, Ana! Unidade Alfa." }),
    );
  });
});

describe("prospecção em massa: pedido para sair", () => {
  it.each([
    "SAIR",
    "sair.",
    "Sair por favor",
    "  SAIR!! ",
    "Quero sair",
    "parar",
    "PARE",
    "Stop",
    "Não quero receber mensagens",
    "nao quero mais receber isso",
    "Não me mande mais nada",
    "Parem de mandar mensagem",
    "Tira meu número dessa lista",
    "me remova dessa lista, obrigado",
    "Descadastrar",
    "ok, sair",
  ])("bloqueia: %s", (texto) => {
    expect(pedidoSaidaProspeccao(texto)).toBe(true);
  });
  it.each([
    "",
    "Oi, tudo bem?",
    "Vou sair agora, falo com você depois",
    "Quero o catálogo",
    "Quem cuida das compras é a Ana",
    "Pode mandar o catálogo",
    "Não tenho interesse no momento",
    "Saindo para almoçar",
  ])("não bloqueia: %s", (texto) => {
    expect(pedidoSaidaProspeccao(texto)).toBe(false);
  });
});
