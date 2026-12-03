import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Audit and agent prompt with Claude Haiku 5.5. Only synthetic data; the SDK's HTTP surface is
// replaced (its real error classes stay in use) and Gemini is a mock.
const create = vi.hoisted(() => vi.fn());
const gemini = vi.hoisted(() => vi.fn());

vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const real = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  class AnthropicFalsa extends real.default {
    constructor(opcoes: ConstructorParameters<typeof real.default>[0]) {
      super(opcoes);
      this.messages = { create } as unknown as typeof this.messages;
    }
  }
  return { ...real, default: AnthropicFalsa };
});
vi.mock("./gemini.server", () => ({ chamarGemini: (...a: unknown[]) => gemini(...a) }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (t: string) => {
      throw new Error(`leitura de ${t} com service_role`);
    },
    rpc: async () => ({ data: null, error: null }),
  },
}));

import Anthropic from "@anthropic-ai/sdk";
import { chamarClaude } from "./claude.server";
import { auditarLoteAgente } from "./mimo-agente-auditoria.server";
import {
  RITMOS_IA_AUDITORIA,
  SCHEMA_AVALIACAO_AUDITORIA,
  categoriaFalhaIaAuditoria,
  conduzirAuditoriaAgente,
  minutosRestantesAuditoria,
  type PedidoLoteAuditoria,
} from "./mimo-agente-auditoria";
import { chamarModeloAgente, gerarRespostaAgente } from "./mimo-agente-modelo.server";
import { configInicialAgente, promptAgente, promptAgentePartes } from "./mimo-agente";

// In-memory tables (eq/in/is/not/order/limit), read through the "session" client only.
type Linha = Record<string, unknown>;
const tabelas: Record<string, Linha[]> = {};
function consulta(tabela: string) {
  let linhas = [...(tabelas[tabela] ?? [])];
  let ordem: { campo: string; asc: boolean } | null = null;
  let limite = Infinity;
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => ((linhas = linhas.filter((l) => l[c] === v)), q),
    in: (c: string, v: unknown[]) => ((linhas = linhas.filter((l) => v.includes(l[c]))), q),
    is: (c: string, v: unknown) => ((linhas = linhas.filter((l) => (l[c] ?? null) === v)), q),
    not: (c: string, _op: string, v: unknown) => (
      (linhas = linhas.filter((l) => (l[c] ?? null) !== v)),
      q
    ),
    order: (campo: string, o: { ascending: boolean }) => ((ordem = { campo, asc: o.ascending }), q),
    limit: (n: number) => ((limite = n), q),
    then: (ok: (r: { data: Linha[]; error: null }) => unknown) => {
      if (ordem) {
        const { campo, asc } = ordem;
        linhas.sort((a, b) => String(a[campo]).localeCompare(String(b[campo])) * (asc ? 1 : -1));
      }
      return Promise.resolve({ data: linhas.slice(0, limite), error: null }).then(ok);
    },
  };
  return q;
}
const sessao = { from: (t: string) => consulta(t) } as never;

const E = "10000000-0000-4000-8000-000000000001";
const id = (n: number) => `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const lead = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Conversations 1..7 need the model (agent alone with an interested lead); 8: the team replied. */
const IDS = [1, 2, 3, 4, 5, 6, 7, 8].map(id);
const PARA_MODELO = IDS.slice(0, 7);

const OK = JSON.stringify({ oportunidade: "alta", motivo: "Quer revender", proxima_acao: "Ligar" });
const respostaTexto = (texto: string, extra: Partial<Anthropic.Message> = {}) => ({
  id: "msg_sintetica",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content: [{ type: "text", text: texto }],
  stop_reason: "end_turn",
  stop_details: null,
  usage: { input_tokens: 1, output_tokens: 1 },
  ...extra,
});
const erroApi = (status: number, cabecalhos: Record<string, string> = {}, mensagem = "corpo privado") =>
  Anthropic.APIError.generate(
    status,
    { type: "error", error: { type: "x", message: mensagem } },
    mensagem,
    new Headers(cabecalhos),
  );
const saldoBaixo =
  "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.";

beforeEach(() => {
  create.mockReset();
  gemini.mockReset();
  vi.stubEnv("ANTHROPIC_API_KEY", "chave-sintetica");
  vi.stubEnv("GEMINI_API_KEY", "chave-gemini-sintetica");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const agora = Date.parse("2026-12-02T12:00:00Z");
  tabelas.mimo_agente_conversas = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    id: id(n),
    empresa_id: E,
    lead_id: lead(n),
    telefone: `55119000000${String(n).padStart(2, "0")}`,
    estado: n === 8 ? "humano" : "agente",
    motivo: n === 8 ? "mensagem_manual" : "",
    piloto: false,
  }));
  tabelas.mimo_leads = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    id: lead(n),
    empresa_id: E,
    nome_empresa: `Empresa Sintética ${n}`,
    nome_contato: "",
    etapa: "novo",
  }));
  tabelas.mimo_agente_fila = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    empresa_id: E,
    conversa_id: id(n),
    message_id: `AG${n}`,
    solicitado_por: null,
  }));
  const ev = (n: number, direcao: string, texto: string, minuto: number, message_id: string) => ({
    empresa_id: E,
    lead_id: lead(n),
    direcao,
    texto,
    message_id,
    contato_em: new Date(agora + (n * 10 + minuto) * 60_000).toISOString(),
  });
  tabelas.mimo_whatsapp_eventos = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [
    ev(n, "recebida", "Qual o preço para revenda?", 0, `M${n}`),
    // 1..7: the agent replied (queue id); 8: a person replied from the phone.
    ev(n, "enviada", "Qual é o seu ramo?", 1, n === 8 ? "MANUAL8" : `AG${n}`),
  ]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const instantaneo = { esperar: async () => {}, agora: () => 1_000_000 };

describe("auditoria com o Claude Haiku 5.5", () => {
  it("avalia pelo Claude com esforço baixo e saída estruturada, até 3 de cada vez e no ritmo do Claude", async () => {
    let emVoo = 0,
      maximoEmVoo = 0;
    create.mockImplementation(async () => {
      emVoo++;
      maximoEmVoo = Math.max(maximoEmVoo, emVoo);
      await new Promise((ok) => setTimeout(ok, 5));
      emVoo--;
      return respostaTexto(OK);
    });
    const esperas: number[] = [];
    const r = await auditarLoteAgente(sessao, E, IDS, {
      iaMaximo: 9,
      provedor: "claude",
      agora: () => 1_000_000,
      esperar: async (ms) => void esperas.push(ms),
    });
    expect(r.provedor).toBe("claude");
    expect(r.chamadasModelo).toBe(7);
    expect(r.adiadas).toEqual([]);
    expect(r.itens.filter((i) => i.avaliacao === "modelo").map((i) => i.conversaId)).toEqual(PARA_MODELO);
    expect(r.itens.find((i) => i.conversaId === id(8))).toMatchObject({ avaliacao: "sem_modelo" });
    expect(gemini).not.toHaveBeenCalled();
    expect(maximoEmVoo).toBe(RITMOS_IA_AUDITORIA.claude.concorrencia);
    // Starts are reserved 2 s apart (30 per minute), even with calls in flight.
    expect(esperas).toEqual([2000, 4000, 6000, 8000, 10000, 12000]);
    const corpo = create.mock.calls[0][0];
    expect(corpo).toMatchObject({
      model: "claude-haiku-5-5",
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: SCHEMA_AVALIACAO_AUDITORIA },
      },
    });
    expect(corpo.system[0].text).toContain("DADO NÃO CONFIÁVEL");
    expect(corpo.messages).toHaveLength(1);
    expect(corpo.messages[0].content).toContain("<conversa>");
    for (const proibido of ["temperature", "top_p", "top_k", "thinking"]) expect(corpo).not.toHaveProperty(proibido);
  });

  it("o schema exige os três campos, a oportunidade como enum e nada além", () => {
    expect(SCHEMA_AVALIACAO_AUDITORIA).toEqual({
      type: "object",
      properties: {
        oportunidade: { type: "string", enum: ["alta", "media", "baixa", "nenhuma"] },
        motivo: { type: "string" },
        proxima_acao: { type: "string" },
      },
      required: ["oportunidade", "motivo", "proxima_acao"],
      additionalProperties: false,
    });
  });

  it("400 por causa do schema: tenta uma vez sem a saída estruturada", async () => {
    create
      .mockRejectedValueOnce(erroApi(400, {}, "output_config.format.schema: unsupported keyword"))
      .mockResolvedValueOnce(respostaTexto(OK));
    const r = await auditarLoteAgente(sessao, E, [id(1)], { iaMaximo: 9, ...instantaneo });
    expect(r.itens[0]).toMatchObject({ avaliacao: "modelo", oportunidade: "alta" });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0][0].output_config.format).toBeDefined();
    expect(create.mock.calls[1][0].output_config).toEqual({ effort: "low" });
    expect(gemini).not.toHaveBeenCalled();
  });

  it("sem crédito na Anthropic cai no Gemini uma vez e passa o resto da auditoria para o ritmo do Gemini", async () => {
    create.mockRejectedValue(erroApi(400, {}, saldoBaixo));
    gemini.mockResolvedValue(OK);
    const r = await auditarLoteAgente(sessao, E, IDS, { iaMaximo: 9, provedor: "claude", ...instantaneo });
    expect(r.provedor).toBe("gemini");
    // One fallback only: the other Claude failures in flight are postponed, never sent to Gemini at once.
    expect(gemini).toHaveBeenCalledTimes(1);
    expect(r.itens.filter((i) => i.avaliacao === "modelo")).toHaveLength(1);
    expect(r.itens.some((i) => i.avaliacao === "falha")).toBe(false);
    expect(r.adiadas).toHaveLength(6);
    expect(new Set([...r.adiadas, ...r.itens.map((i) => i.conversaId)])).toEqual(new Set(IDS));

    // Next request on Gemini: Claude is not called again and the server keeps Gemini's cap (4).
    create.mockClear();
    const esperas: number[] = [];
    const segundo = await auditarLoteAgente(sessao, E, r.adiadas, {
      iaMaximo: 9,
      provedor: "gemini",
      agora: () => 1_000_000,
      esperar: async (ms) => void esperas.push(ms),
    });
    expect(create).not.toHaveBeenCalled();
    expect(segundo.provedor).toBe("gemini");
    expect(segundo.chamadasModelo).toBe(RITMOS_IA_AUDITORIA.gemini.lote);
    expect(segundo.adiadas).toHaveLength(2);
    expect(esperas).toEqual([10_000, 20_000, 30_000]); // one at a time, 6 per minute
  });

  it("o cliente segue no Gemini depois do fallback, com o lote e o intervalo dele", async () => {
    create.mockRejectedValue(erroApi(400, {}, saldoBaixo));
    gemini.mockResolvedValue(OK);
    const pedidos: PedidoLoteAuditoria[] = [];
    const esperas: number[] = [];
    const provedores: string[] = [];
    const r = await conduzirAuditoriaAgente({
      conversas: IDS,
      provedor: "claude",
      chamarLote: async (p) => {
        pedidos.push(p);
        return { ...(await auditarLoteAgente(sessao, E, p.conversas, { ...p, ...instantaneo })), salvo: true };
      },
      esperar: async (ms) => void esperas.push(ms),
      aoAvancar: (a) => provedores.push(a.provedor),
    });
    expect(r.provedor).toBe("gemini");
    expect(pedidos[0]).toMatchObject({ provedor: "claude", iaMaximo: 9 });
    expect(pedidos.slice(1).every((p) => p.provedor === "gemini" && p.conversas.length <= 4)).toBe(true);
    expect(esperas.every((ms) => ms === RITMOS_IA_AUDITORIA.gemini.intervaloMs)).toBe(true);
    expect(provedores[0]).toBe("claude");
    expect(provedores.at(-1)).toBe("gemini");
    expect(r.itens.filter((i) => i.avaliacao === "modelo").map((i) => i.conversaId).sort()).toEqual(PARA_MODELO);
  });

  it("429 do Claude: não usa a cota do Gemini, para o lote e devolve a espera sugerida", async () => {
    create.mockRejectedValue(erroApi(429, { "retry-after": "12" }));
    gemini.mockResolvedValue(OK);
    const r = await auditarLoteAgente(sessao, E, IDS, { iaMaximo: 9, provedor: "claude", ...instantaneo });
    expect(gemini).not.toHaveBeenCalled();
    expect(r.provedor).toBe("claude");
    expect(r.limite).toEqual({ esperarS: 12 });
    expect(r.adiadas).toEqual(PARA_MODELO);
    expect(r.itens.map((i) => [i.conversaId, i.avaliacao])).toEqual([[id(8), "sem_modelo"]]);
    const falha = await chamarClaude("p", [{ role: "user", content: "oi" }]).catch((e: unknown) => e);
    expect(categoriaFalhaIaAuditoria(falha)).toBe("limite_uso");
  });

  it("sem Gemini disponível, guarda a categoria da falha do Claude, sem detalhes do provedor", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const casos: [() => void, string][] = [
      [() => create.mockRejectedValue(erroApi(400, {}, saldoBaixo)), "erro"],
      [() => create.mockRejectedValue(erroApi(401)), "erro"],
      [() => create.mockRejectedValue(new Anthropic.APIConnectionTimeoutError()), "tempo_esgotado"],
      [() => create.mockResolvedValue(respostaTexto("", { content: [], stop_reason: "end_turn" })), "resposta_invalida"],
      [() => create.mockResolvedValue(respostaTexto("sem json")), "resposta_invalida"],
    ];
    for (const [preparar, categoria] of casos) {
      create.mockReset();
      preparar();
      const r = await auditarLoteAgente(sessao, E, [id(1)], { iaMaximo: 9, ...instantaneo });
      expect(r.adiadas).toEqual([]);
      expect(r.itens[0]).toMatchObject({ avaliacao: "falha", semModeloPor: categoria });
      expect(JSON.stringify(r.itens[0])).not.toMatch(/credit balance|corpo privado/);
    }
    expect(gemini).not.toHaveBeenCalled();
  });

  it("sem ANTHROPIC_API_KEY continua no Gemini, mesmo se o cliente pedir o Claude", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    gemini.mockResolvedValue(OK);
    const r = await auditarLoteAgente(sessao, E, IDS, { iaMaximo: 9, provedor: "claude", ...instantaneo });
    expect(create).not.toHaveBeenCalled();
    expect(r.provedor).toBe("gemini");
    expect(r.chamadasModelo).toBe(4);
  });

  it("estima o tempo restante pelo ritmo de cada provedor", () => {
    expect(minutosRestantesAuditoria(270, "claude")).toBe(9);
    expect(minutosRestantesAuditoria(270, "gemini")).toBe(45);
    expect(minutosRestantesAuditoria(270)).toBe(45);
  });
});

describe("cache do prompt do agente", () => {
  const dados = { nome: { valor: "Fulana Sintética", evidencia: "Sou Fulana Sintética" } };

  it("a parte estável não depende dos dados do cliente e vem antes deles", () => {
    const com = promptAgentePartes(configInicialAgente, dados);
    const sem = promptAgentePartes(configInicialAgente, {});
    expect(com.estavel).toBe(sem.estavel);
    expect(com.estavel).not.toContain("Fulana");
    expect(com.estavel).not.toContain("Informações já coletadas");
    expect(com.variavel).toBe(`Informações já coletadas: ${JSON.stringify(dados)}`);
    // Same rules as before, only the data line moved to the end.
    const inteiro = promptAgente(configInicialAgente, dados);
    expect(inteiro).toBe(`${com.estavel}\n${com.variavel}`);
    expect(inteiro.split("\n").at(-1)).toBe(com.variavel);
    expect(inteiro).toContain("Retorne somente JSON");
  });

  it("chamarClaude manda o system em dois blocos: o estável com cache e o variável sem", async () => {
    create.mockResolvedValue(respostaTexto("ok"));
    await chamarClaude({ estavel: "regras estáveis", variavel: "dados do turno" }, [{ role: "user", content: "oi" }]);
    expect(create.mock.calls[0][0].system).toEqual([
      { type: "text", text: "regras estáveis", cache_control: { type: "ephemeral" } },
      { type: "text", text: "dados do turno" },
    ]);
    create.mockClear();
    await chamarClaude({ estavel: "regras estáveis", variavel: " " }, [{ role: "user", content: "oi" }]);
    expect(create.mock.calls[0][0].system).toEqual([
      { type: "text", text: "regras estáveis", cache_control: { type: "ephemeral" } },
    ]);
  });

  it("o agente manda a parte estável em cache e os dados depois; o Gemini recebe os dois juntos", async () => {
    const aprovado = JSON.stringify({
      resposta: "Claro! Você já tem uma loja ou está começando agora?",
      dados: {},
      encaminhar: false,
      motivo: "",
      situacao: "indefinido",
    });
    create.mockResolvedValue(respostaTexto(aprovado));
    await gerarRespostaAgente(configInicialAgente, [{ role: "user", content: "Quero conhecer a marca." }], {});
    const [estavel, variavel, ...resto] = create.mock.calls[0][0].system;
    expect(resto).toEqual([]);
    expect(estavel).toEqual({
      type: "text",
      text: promptAgentePartes(configInicialAgente, {}).estavel,
      cache_control: { type: "ephemeral" },
    });
    expect(variavel.cache_control).toBeUndefined();
    expect(variavel.text.startsWith("Informações já coletadas: {}")).toBe(true);

    create.mockReset();
    create.mockRejectedValue(new Anthropic.APIConnectionTimeoutError());
    gemini.mockResolvedValue(aprovado);
    await chamarModeloAgente({ estavel: "regras estáveis", variavel: "dados do turno" }, [{ role: "user", content: "oi" }]);
    expect(gemini.mock.calls[0][0]).toBe("regras estáveis\ndados do turno");
  });
});
