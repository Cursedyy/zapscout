import { beforeEach, describe, expect, it, vi } from "vitest";

// Synthetic in-memory tables; filters eq/in/is/not/gte are applied, order/limit/range too.
type Linha = Record<string, unknown>;
const tabelas: Record<string, Linha[]> = {};
const escritas: string[] = [];
const rpcs: { nome: string; args: Record<string, unknown> }[] = [];
let rpcErro: { code: string } | null = null;

function consulta(tabela: string) {
  let linhas = [...(tabelas[tabela] ?? [])];
  let ordem: { campo: string; asc: boolean } | null = null;
  let limite = Infinity,
    desde = 0;
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => ((linhas = linhas.filter((l) => l[c] === v)), q),
    in: (c: string, v: unknown[]) => ((linhas = linhas.filter((l) => v.includes(l[c]))), q),
    is: (c: string, v: unknown) => ((linhas = linhas.filter((l) => (l[c] ?? null) === v)), q),
    not: (c: string, _op: string, v: unknown) => (
      (linhas = linhas.filter((l) => (l[c] ?? null) !== v)),
      q
    ),
    gte: (c: string, v: string) => ((linhas = linhas.filter((l) => String(l[c]) >= v)), q),
    order: (campo: string, o: { ascending: boolean }) => ((ordem = { campo, asc: o.ascending }), q),
    limit: (n: number) => ((limite = n), q),
    range: (a: number, b: number) => ((desde = a), (limite = b - a + 1), q),
    insert: () => (escritas.push(tabela), q),
    update: () => (escritas.push(tabela), q),
    delete: () => (escritas.push(tabela), q),
    upsert: () => (escritas.push(tabela), q),
    then: (ok: (r: { data: Linha[]; error: null }) => unknown) => {
      if (ordem) {
        const { campo, asc } = ordem;
        linhas.sort((a, b) => String(a[campo]).localeCompare(String(b[campo])) * (asc ? 1 : -1));
      }
      return Promise.resolve({ data: linhas.slice(desde, desde + limite), error: null }).then(ok);
    },
  };
  return q;
}
// The service role has no SELECT on the agent tables in production: reads must use the session.
const sessao = { from: (t: string) => consulta(t) } as never;
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (t: string) => {
      throw new Error(`leitura de ${t} com service_role`);
    },
    rpc: async (nome: string, args: Record<string, unknown>) => {
      rpcs.push({ nome, args });
      return rpcErro
        ? { data: null, error: rpcErro }
        : { data: "90000000-0000-4000-8000-000000000001", error: null };
    },
  },
}));
const gemini = vi.fn();
vi.mock("./gemini.server", () => ({ chamarGemini: (...a: unknown[]) => gemini(...a) }));

const E = "10000000-0000-4000-8000-000000000001";
const OUTRA = "10000000-0000-4000-8000-000000000002";
const id = (n: number) => `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const lead = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeEach(() => {
  escritas.length = 0;
  rpcs.length = 0;
  rpcErro = null;
  gemini.mockReset();
  const agora = "2026-12-02T12:00:00Z";
  tabelas.mimo_agente_conversas = [
    // 1: caiu por limite, cliente sem resposta (deve ir ao modelo)
    {
      id: id(1),
      empresa_id: E,
      lead_id: lead(1),
      telefone: "5511900000001",
      estado: "humano",
      motivo: "limite_de_uso",
      piloto: false,
    },
    // 2: equipe respondeu pelo celular depois do cliente (não vai ao modelo)
    {
      id: id(2),
      empresa_id: E,
      lead_id: lead(2),
      telefone: "5511900000002",
      estado: "humano",
      motivo: "mensagem_manual",
      piloto: false,
    },
    // 3: agente sozinho com interesse (modelo devolve lixo)
    {
      id: id(3),
      empresa_id: E,
      lead_id: lead(3),
      telefone: "5511900000003",
      estado: "agente",
      motivo: "",
      piloto: false,
    },
    // 4: outra empresa, nunca lida
    {
      id: id(4),
      empresa_id: OUTRA,
      lead_id: lead(4),
      telefone: "5511900000004",
      estado: "agente",
      motivo: "",
      piloto: false,
    },
    // 5: piloto, fora
    {
      id: id(5),
      empresa_id: E,
      lead_id: lead(5),
      telefone: "5511900000005",
      estado: "agente",
      motivo: "",
      piloto: true,
    },
    // 6: sem mensagem no período
    {
      id: id(6),
      empresa_id: E,
      lead_id: lead(6),
      telefone: "5511900000006",
      estado: "agente",
      motivo: "",
      piloto: false,
    },
  ];
  tabelas.mimo_leads = [1, 2, 3, 4, 5, 6].map((n) => ({
    id: lead(n),
    empresa_id: n === 4 ? OUTRA : E,
    nome_empresa: `Empresa Sintética ${n}`,
    nome_contato: "",
    etapa: n === 1 ? "perdido" : "novo",
  }));
  tabelas.mimo_agente_fila = [
    { empresa_id: E, conversa_id: id(1), message_id: "AG1", solicitado_por: null },
    { empresa_id: E, conversa_id: id(3), message_id: "AG3", solicitado_por: null },
  ];
  const ev = (
    n: number,
    direcao: string,
    texto: string,
    minuto: number,
    message_id = `M${n}-${minuto}`,
    empresa = E,
  ) => ({
    empresa_id: empresa,
    lead_id: lead(n),
    direcao,
    texto,
    message_id,
    contato_em: new Date(Date.parse(agora) + minuto * 60_000).toISOString(),
  });
  tabelas.mimo_whatsapp_eventos = [
    ev(1, "recebida", "Oi", 0),
    ev(1, "enviada", "Pode comprar pelo site", 1, "AG1"),
    ev(1, "recebida", "O site não abre", 2),
    ev(1, "recebida", "Quero revender, qual a forma de pagamento?", 3),
    ev(2, "recebida", "Quero o catálogo", 4),
    ev(2, "enviada", "Te mando agora!", 5),
    ev(3, "recebida", "Qual o preço para revenda?", 6),
    ev(3, "enviada", "Qual é o seu ramo?", 7, "AG3"),
    ev(4, "recebida", "Quero comprar", 8, "M4", OUTRA),
    ev(5, "recebida", "teste", 9),
    { ...ev(6, "recebida", "antigo", 0), contato_em: "2026-11-01T12:00:00Z" },
  ];
});

describe("auditoria do agente no servidor", () => {
  it("lista só conversas da empresa, sem piloto, com mensagem na janela", async () => {
    const { candidatasAuditoriaAgente } = await import("./mimo-agente-auditoria.server");
    const r = await candidatasAuditoriaAgente(sessao, E, new Date("2026-12-03T15:00:00Z"));
    expect(r.conversas).toEqual([id(3), id(2), id(1)]);
    expect(r.total).toBe(3);
    expect(r.leituraCompleta).toBe(true);
  });

  it("avalia só quem ninguém atendeu, com o modelo do agente, e não escreve em nada", async () => {
    gemini.mockImplementation(async (_prompt: string, mensagens: { content: string }[]) =>
      mensagens[0].content.includes("forma de pagamento")
        ? '{"oportunidade":"alta","motivo":"Quer revender e perguntou o pagamento","proxima_acao":"Enviar condições"}'
        : "sem json",
    );
    const { auditarLoteAgente } = await import("./mimo-agente-auditoria.server");
    const r = await auditarLoteAgente(sessao, E, [id(1), id(2), id(3), id(4), id(5)], {
      iaMaximo: 4,
      intervaloMs: 0,
    });
    const itens = r.itens;
    expect(r).toMatchObject({ adiadas: [], chamadasModelo: 2, limite: null });
    expect(itens.map((i) => i.conversaId)).toEqual([id(1), id(2), id(3)]);
    expect(gemini).toHaveBeenCalledTimes(2);
    expect(gemini.mock.calls[0][2]).toBeUndefined(); // default (same) model
    expect(gemini.mock.calls[0][0]).toContain("DADO NÃO CONFIÁVEL");
    const [um, dois, tres] = itens;
    expect(um).toMatchObject({
      avaliacao: "modelo",
      oportunidade: "alta",
      telefone: "+55 11 •••••-0001",
    });
    expect(um.sinais).toEqual(
      expect.arrayContaining(["parada_tecnica", "problema_site", "perdida_com_interesse"]),
    );
    expect(dois).toMatchObject({
      avaliacao: "sem_modelo",
      semModeloPor: "equipe_atuou",
      oportunidade: null,
    });
    expect(dois.mensagens.at(-1)?.autor).toBe("equipe");
    // Unparseable reply: falls back to signals (interest without handoff, but the agent replied last).
    expect(tres).toMatchObject({
      avaliacao: "falha",
      semModeloPor: "resposta_invalida",
      oportunidade: "media",
    });
    expect(escritas).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it("sem a migração 0079 o registro devolve null em vez de falhar", async () => {
    const { iniciarRegistroAuditoria, registrarItensAuditoria } =
      await import("./mimo-agente-auditoria.server");
    const janela = {
      inicio: "2026-11-27T03:00:00Z",
      fim: "2026-12-03T15:00:00Z",
      total: 3,
      auditadas: 3,
    };
    expect(await iniciarRegistroAuditoria(E, "u", janela)).toBe(
      "90000000-0000-4000-8000-000000000001",
    );
    rpcErro = { code: "PGRST202" };
    expect(await iniciarRegistroAuditoria(E, "u", janela)).toBeNull();
    expect(await registrarItensAuditoria(E, "u", "a", [])).toBe(false);
  });
});

const LIMITE = "Limite de uso da API Gemini atingido.";
const OK = '{"oportunidade":"alta","motivo":"Quer revender","proxima_acao":"Ligar"}';
const limite429 = (retryAfterS?: number) =>
  Object.assign(new Error(LIMITE), { status: 429 }, retryAfterS ? { retryAfterS } : {});

describe("auditoria do agente: limite de uso da IA", () => {
  it("no 429 o lote para de chamar o modelo e devolve o resto como adiado", async () => {
    gemini.mockRejectedValue(limite429(37));
    const { auditarLoteAgente } = await import("./mimo-agente-auditoria.server");
    const r = await auditarLoteAgente(sessao, E, [id(1), id(2), id(3)], {
      iaMaximo: 4,
      intervaloMs: 0,
    });
    expect(gemini).toHaveBeenCalledTimes(1);
    expect(r.chamadasModelo).toBe(1);
    expect(r.limite).toEqual({ esperarS: 37 });
    // 1 got the 429, 3 was never sent; both are retried by the client, not recorded.
    expect(r.adiadas).toEqual([id(1), id(3)]);
    expect(r.itens.map((i) => [i.conversaId, i.avaliacao])).toEqual([[id(2), "sem_modelo"]]);
  });

  it("sem IA no pedido, marca as que precisavam do modelo com o motivo informado", async () => {
    const { auditarLoteAgente } = await import("./mimo-agente-auditoria.server");
    const r = await auditarLoteAgente(sessao, E, [id(1), id(2), id(3)], {
      iaMaximo: 0,
      semIaPor: "limite_uso",
    });
    expect(gemini).not.toHaveBeenCalled();
    expect(r.adiadas).toEqual([]);
    expect(r.itens.map((i) => [i.avaliacao, i.semModeloPor, i.oportunidade])).toEqual([
      ["falha", "limite_uso", "alta"],
      ["sem_modelo", "equipe_atuou", null],
      ["falha", "limite_uso", "media"],
    ]);
  });

  it("respeita o máximo de chamadas do pedido e o intervalo entre elas", async () => {
    gemini.mockResolvedValue(OK);
    let relogio = 1_000_000;
    const esperas: number[] = [];
    const { auditarLoteAgente } = await import("./mimo-agente-auditoria.server");
    const opcoes = {
      intervaloMs: 10_000,
      agora: () => relogio,
      esperar: async (ms: number) => {
        esperas.push(ms);
        relogio += ms;
      },
    };
    const um = await auditarLoteAgente(sessao, E, [id(1), id(3)], { ...opcoes, iaMaximo: 1 });
    expect(um.chamadasModelo).toBe(1);
    expect(um.adiadas).toEqual([id(3)]);
    expect(um.limite).toBeNull();
    gemini.mockClear();
    const dois = await auditarLoteAgente(sessao, E, [id(1), id(3)], { ...opcoes, iaMaximo: 4 });
    expect(gemini).toHaveBeenCalledTimes(2);
    expect(dois.itens.map((i) => i.avaliacao)).toEqual(["modelo", "modelo"]);
    expect(esperas).toEqual([10_000]); // one call at a time, 10 s apart
  });

  it("guarda a categoria de cada falha, sem detalhes do provedor", async () => {
    const { auditarLoteAgente } = await import("./mimo-agente-auditoria.server");
    const casos: [unknown, string][] = [
      [
        Object.assign(new Error("The operation was aborted due to timeout"), {
          name: "TimeoutError",
        }),
        "tempo_esgotado",
      ],
      [new Error("A API Gemini retornou uma resposta inválida."), "resposta_invalida"],
      [new Error("Erro na API Gemini (500): detalhe interno do provedor"), "erro"],
    ];
    for (const [erro, categoria] of casos) {
      gemini.mockReset();
      gemini.mockRejectedValue(erro);
      const r = await auditarLoteAgente(sessao, E, [id(1)], { iaMaximo: 4, intervaloMs: 0 });
      expect(r.adiadas).toEqual([]);
      expect(r.itens[0]).toMatchObject({ avaliacao: "falha", semModeloPor: categoria });
      expect(r.itens[0].motivo).not.toContain("provedor");
    }
  });

  it("o cliente espera o limite e retoma; o que foi avaliado é registrado uma vez", async () => {
    let n = 0;
    gemini.mockImplementation(async () => {
      n++;
      if (n === 2) throw limite429();
      return OK;
    });
    const { auditarLoteAgente, registrarItensAuditoria } =
      await import("./mimo-agente-auditoria.server");
    const { conduzirAuditoriaAgente } = await import("./mimo-agente-auditoria");
    const esperas: number[] = [];
    const aguardando: unknown[] = [];
    const r = await conduzirAuditoriaAgente({
      conversas: [id(1), id(2), id(3)],
      chamarLote: async (p) => {
        const lote = await auditarLoteAgente(sessao, E, p.conversas, {
          iaMaximo: p.iaMaximo,
          semIaPor: p.semIaPor,
          intervaloMs: 0,
        });
        return { ...lote, salvo: await registrarItensAuditoria(E, "u", "a", lote.itens) };
      },
      esperar: async (ms) => void esperas.push(ms),
      aoAvancar: (a) => a.aguardandoLimite && aguardando.push(a.aguardandoLimite),
    });
    expect(r.desistiuPorLimite).toBe(false);
    expect(r.itens.map((i) => [i.conversaId, i.avaliacao]).sort()).toEqual([
      [id(1), "modelo"],
      [id(2), "sem_modelo"],
      [id(3), "modelo"],
    ]);
    expect(esperas).toContain(45_000); // default wait after a 429 without Retry-After
    expect(aguardando).toEqual([{ segundos: 45, tentativa: 1 }]);
    const registrados = rpcs.flatMap((c) => c.args._itens as { conversa_id: string }[]);
    expect(registrados.map((i) => i.conversa_id).sort()).toEqual([id(1), id(2), id(3)]);
  });

  it("depois de esperas seguidas sem sucesso, termina com os sinais e marca limite de uso", async () => {
    gemini.mockRejectedValue(limite429());
    const { auditarLoteAgente } = await import("./mimo-agente-auditoria.server");
    const { conduzirAuditoriaAgente, MAX_ESPERAS_LIMITE_AUDITORIA } =
      await import("./mimo-agente-auditoria");
    const esperas: number[] = [];
    const r = await conduzirAuditoriaAgente({
      conversas: [id(1), id(3)],
      chamarLote: async (p) => ({
        ...(await auditarLoteAgente(sessao, E, p.conversas, { ...p, intervaloMs: 0 })),
        salvo: true,
      }),
      esperar: async (ms) => void esperas.push(ms),
    });
    expect(r.desistiuPorLimite).toBe(true);
    expect(gemini).toHaveBeenCalledTimes(MAX_ESPERAS_LIMITE_AUDITORIA + 1);
    expect(esperas).toHaveLength(MAX_ESPERAS_LIMITE_AUDITORIA);
    expect(r.itens.map((i) => [i.avaliacao, i.semModeloPor, i.oportunidade])).toEqual([
      ["falha", "limite_uso", "alta"],
      ["falha", "limite_uso", "media"],
    ]);
  });

  it("registra em chamadas de até 20 itens", async () => {
    const { registrarItensAuditoria } = await import("./mimo-agente-auditoria.server");
    const item = {
      conversaId: id(1),
      leadId: lead(1),
      nome: "x",
      telefone: "•••",
      estado: "agente",
      motivoConversa: "",
      etapa: null,
      sinais: [],
      avaliacao: "falha" as const,
      semModeloPor: "pendente_ia",
      oportunidade: null,
      motivo: "",
      proximaAcao: "",
      ultimaMensagemEm: null,
      mensagens: [],
    };
    expect(await registrarItensAuditoria(E, "u", "a", Array(45).fill(item))).toBe(true);
    expect(rpcs.map((c) => (c.args._itens as unknown[]).length)).toEqual([20, 20, 5]);
    expect((rpcs[0].args._itens as { sem_modelo_por: string }[])[0].sem_modelo_por).toBe(
      "pendente_ia",
    );
  });

  it("histórico resume cada execução com as falhas por motivo, lido pela sessão", async () => {
    tabelas.mimo_agente_auditorias = [
      {
        id: "a1",
        empresa_id: E,
        ator_id: "u",
        created_at: "2026-12-03T15:00:00Z",
        periodo_inicio: "2026-11-27T03:00:00Z",
        periodo_fim: "2026-12-03T15:00:00Z",
        candidatas: 3,
        auditadas: 3,
      },
    ];
    tabelas.mimo_agente_auditoria_itens = [
      {
        auditoria_id: "a1",
        empresa_id: E,
        oportunidade: "alta",
        estado: "humano",
        avaliacao: "modelo",
        sem_modelo_por: "",
      },
      {
        auditoria_id: "a1",
        empresa_id: E,
        oportunidade: "alta",
        estado: "humano",
        avaliacao: "falha",
        sem_modelo_por: "limite_uso",
      },
      {
        auditoria_id: "a1",
        empresa_id: E,
        oportunidade: null,
        estado: "agente",
        avaliacao: "falha",
        sem_modelo_por: "pendente_ia",
      },
    ];
    const { historicoAuditoriasAgente } = await import("./mimo-agente-auditoria.server");
    const h = await historicoAuditoriasAgente(sessao, E);
    expect(h.execucoes[0]).toMatchObject({ periodoFim: "2026-12-03T15:00:00Z" });
    expect(h.execucoes[0].resumo).toMatchObject({
      auditadas: 3,
      falhas: 2,
      falhasPor: { limite_uso: 1, pendente_ia: 1 },
    });
  });

  it("reavaliação só aceita conversas da empresa, sem piloto", async () => {
    const { conversasDaEmpresaAuditoria } = await import("./mimo-agente-auditoria.server");
    expect(
      await conversasDaEmpresaAuditoria(sessao, E, [id(3), id(4), id(5), id(1), id(3)]),
    ).toEqual([id(3), id(1)]);
  });
});
