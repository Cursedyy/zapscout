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
    const itens = await auditarLoteAgente(sessao, E, [id(1), id(2), id(3), id(4), id(5)]);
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
    expect(tres).toMatchObject({ avaliacao: "falha", oportunidade: "media" });
    expect(escritas).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it("falha do modelo não derruba o lote", async () => {
    gemini.mockRejectedValue(new Error("Limite de uso da API Gemini atingido."));
    const { auditarLoteAgente } = await import("./mimo-agente-auditoria.server");
    const itens = await auditarLoteAgente(sessao, E, [id(1)]);
    expect(itens[0]).toMatchObject({ avaliacao: "falha", oportunidade: "alta" });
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
