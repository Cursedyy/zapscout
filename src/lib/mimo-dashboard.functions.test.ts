import { carregarRetornoCampanhas } from "./mimo-dashboard-retorno.server";
import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ exigir: vi.fn(), from: vi.fn(), adminFrom: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const b = { middleware: () => b, inputValidator: () => b, handler: (h: unknown) => h };
  return b;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/lib/mimo-leads.server", () => ({ exigirMimo: f.exigir }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: f.adminFrom } }));
vi.mock("./mimo-dashboard-retorno.server", () => ({ carregarRetornoCampanhas: vi.fn(async () => ({ campanhas: [], naoAtribuidos: {}, avisos: {} })) }));
import { dashboardMimo } from "./mimo-dashboard.functions";
const filtro = { inicio: "2026-09-01", fim: "2026-10-31", campanha: "", origem: "" };
const rows = [
  { empresa_id: "empresa", responsavel_id: "ana", entrada_em: "2026-09-10T12:00:00Z", perfil: "revendedor", origem: "whatsapp", campanha_origem: "Pessoal", qualificacao: "qualificado", etapa: "pedido_fechado", conversao_em: "2026-10-10T12:00:00Z", valor_pedido: "100" },
  { empresa_id: "empresa", responsavel_id: "bia", entrada_em: "2026-09-11T12:00:00Z", perfil: "revendedor", origem: "whatsapp", campanha_origem: "Colega", qualificacao: "qualificado", etapa: "novo", conversao_em: null, valor_pedido: null },
  { empresa_id: "outra", responsavel_id: "ana", entrada_em: "2026-09-12T12:00:00Z", perfil: "revendedor", origem: "whatsapp", campanha_origem: "Outra empresa", qualificacao: "pendente", etapa: "novo", conversao_em: null, valor_pedido: null },
];
let consultas: { tabela: string; filtros: [string, string, string][] }[];
beforeEach(() => {
  vi.resetAllMocks(); consultas = [];
  f.exigir.mockResolvedValue({ empresaId: "empresa", papel: "vendedor" });
  f.from.mockImplementation((tabela: string) => {
    const filtros: [string, string, string][] = []; consultas.push({ tabela, filtros });
    const q = {
      select: () => q,
      eq: (k: string, v: string) => { filtros.push(["eq", k, v]); return q; },
      gte: (k: string, v: string) => { filtros.push(["gte", k, v]); return q; },
      lte: (k: string, v: string) => { filtros.push(["lte", k, v]); return q; },
      order: () => q,
      limit: () => q,
      in: () => q,
      range: async () => {
        const data = tabela === "mimo_leads" ? rows.filter(r => filtros.every(([op, k, v]) => {
          if (k.includes(".")) return true; // Embedded filters keep the parent lead.
          const value = r[k as keyof typeof r];
          return op === "eq" ? value === v : op === "gte" ? String(value) >= v : String(value) <= v;
        })).map(r => ({ ...r, saida: [{ contato_em: r.entrada_em }], contato: [], qualificado: [{ created_at: r.entrada_em }] })) : [];
        return { error: null, data, count: data.length };
      },
    };
    return q;
  });
});
const executar = (usuario = "ana", data: unknown = filtro) => (dashboardMimo as unknown as (v: unknown) => Promise<any>)({ context: { supabase: { from: f.from }, userId: usuario }, data });
it("cada vendedor consulta somente seu historico, mesmo forjando outro responsavel", async () => {
  const ana = await executar("ana", { ...filtro, responsavel_id: "bia", usuarioId: "bia", empresaId: "outra" });
  expect(ana).toMatchObject({ permitido: true, escopo: "pessoal", indicadores: { leadsGerados: 1, qualificados: 1, novosClientes: 0, receita: 0, investimento: null, cpl: null, cacMidia: null } });
  expect(ana.porCampanha.map((c: any) => c.campanha)).toEqual(["Pessoal"]);
  expect(ana.serie.find((p: any) => p.periodo === "2026-09-10").leads).toBe(1);
  expect(ana.evolucaoClientes.find((p: any) => p.periodo === "2026-09-10")).toMatchObject({ atendidos: 1, qualificados: 1, convertidos: 0 });
  expect(ana.serie.find((p: any) => p.periodo === "2026-10-10").pedidos).toBe(0); // fechamento só no CRM não converte
  const bia = await executar("bia");
  expect(bia.indicadores).toMatchObject({ leadsGerados: 1, novosClientes: 0, receita: 0 });
  expect(bia.porCampanha.map((c: any) => c.campanha)).toEqual(["Colega"]);
  expect(new Set(consultas.map(c => c.tabela))).toEqual(new Set(["mimo_leads", "mimo_pedidos_conversao"]));
  expect(f.adminFrom).not.toHaveBeenCalled();
});
it("filtro de periodo permite consultar meses anteriores sem incluir outros periodos", async () => {
  const d = await executar("ana", { ...filtro, inicio: "2026-10-01" });
  expect(d.indicadores.leadsGerados).toBe(0);
  expect(d.indicadores.novosClientes).toBe(0);
});
it.each(["administrador", "gestor"])("%s preserva o dashboard geral", async papel => {
  f.exigir.mockResolvedValue({ empresaId: "empresa", papel });
  const d = await executar();
  expect(d.escopo).toBe("empresa");
  expect(d.indicadores.leadsGerados).toBe(2);
  expect(consultas.some(c => c.tabela === "mimo_meta_ads_metricas")).toBe(true);
  expect(consultas[0].filtros.some(([, k]) => k === "responsavel_id")).toBe(false);
});
it("administrativo nao consulta os dados", async () => {
  f.exigir.mockResolvedValue({ empresaId: "empresa", papel: "administrativo" });
  expect(await executar()).toEqual({ permitido: false });
  expect(f.from).not.toHaveBeenCalled();
});
it("vinculo inativo ou ausente falha antes de consultar estatisticas", async () => {
  f.exigir.mockRejectedValue(Error("Acesso negado."));
  await expect(executar()).rejects.toThrow("Acesso negado");
  expect(f.from).not.toHaveBeenCalled();
});

it("mantém os indicadores do administrador quando só a consulta de retorno falha", async () => {
  f.exigir.mockResolvedValue({ empresaId: "empresa", papel: "administrador" });
  vi.mocked(carregarRetornoCampanhas).mockRejectedValueOnce(Error("erro interno do banco"));
  const d = await executar();
  expect(d.indicadores.leadsGerados).toBe(2);
  expect(d.retorno).toBeNull();
  expect(d.avisoRetorno).toMatch(/retorno por campanha/i);
  expect(d.avisoRetorno).not.toMatch(/banco|período/i);
});
it("gestao conta o pedido confirmado do Tira-pedido como conversao, sem amostras nem fechamento manual", async () => {
  f.exigir.mockResolvedValue({ empresaId: "empresa", papel: "gestor" });
  const base = f.from.getMockImplementation()!;
  f.from.mockImplementation((tabela: string) => {
    const q = base(tabela);
    if (tabela === "mimo_leads") {
      const range = q.range;
      q.range = async (...a: unknown[]) => {
        const r = await range(...a);
        return { ...r, data: r.data.map((l: any) => ({ ...l, id: l.campanha_origem === "Colega" ? "lead-bia" : "lead-ana" })) };
      };
    }
    if (tabela === "mimo_pedidos_conversao") q.range = async () => ({ error: null, count: 2, data: [
      { id: "p1", lead_id: "lead-bia", status: "faturado", total: 15000, primeira_confirmacao: "2026-09-20T14:00:00Z" },
      { id: "p2", lead_id: "lead-bia", status: "confirmado", primeira_confirmacao: "2026-09-15T14:00:00Z" },
    ] });
    if (tabela === "mimo_tira_pedidos_seguros") q.in = () => Promise.resolve({ error: null, data: [{ id: "p1", amostra: null, frete: 5000, fretePagador: "cliente" }, { id: "p2", amostra: "true" }] });
    return q;
  });
  const d = await executar();
  expect(d.evolucaoClientes.find((p: any) => p.periodo === "2026-09-20").convertidos).toBe(1);
  expect(d.evolucaoClientes.find((p: any) => p.periodo === "2026-09-15").convertidos).toBe(0);
  expect(d.evolucaoClientes.find((p: any) => p.periodo === "2026-10-10").convertidos).toBe(0);
  expect(d.indicadores).toMatchObject({ novosClientes: 1, receita: 100 });
});
