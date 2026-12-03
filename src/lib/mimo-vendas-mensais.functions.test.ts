import { beforeEach, expect, it, vi } from "vitest";
import { abrirMesCorrente, consultarVendasMensais, salvarValorVendas } from "./mimo-vendas-mensais.functions";
import { montarDemonstrativoMes } from "./mimo-vendas-mensais";
const f = vi.hoisted(() => ({ acesso: vi.fn(), upsert: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn };
  return builder;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("./mimo-leads.server", () => ({ exigirMimo: f.acesso }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: () => ({ upsert: f.upsert }) } }));
const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(), limit: vi.fn() };
const pedidosQuery = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(),
  gte: vi.fn().mockReturnThis(), lte: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
  range: vi.fn(async () => ({ data: [] as unknown[], error: null })) };
const from = vi.fn((tabela: string) => (tabela === "mimo_tira_pedidos_seguros" ? pedidosQuery : query));
const ler = (data?: unknown) => (consultarVendasMensais as unknown as (args: unknown) => Promise<unknown>)(
  { context: { supabase: { from }, userId: "usuario" }, data });
const mes = (competencia: string, meta = 5_000_000) =>
  ({ competencia, demonstrativo: montarDemonstrativoMes(competencia, meta), ajustes: {} });
beforeEach(() => { vi.clearAllMocks(); vi.useRealTimers(); });
it.each(["administrador", "gestor"])("consulta os meses da empresa para %s", async papel => {
  f.acesso.mockResolvedValue({ papel, empresaId: "empresa" });
  query.limit.mockResolvedValue({ data: [], error: null });
  expect(await ler()).toBeNull();
  expect(query.eq).toHaveBeenCalledWith("empresa_id", "empresa");
  expect(query.order).toHaveBeenCalledWith("competencia", { ascending: false });
  expect(f.upsert).not.toHaveBeenCalled(); // sem mês anterior não há meta para copiar
});
it("abre o mês novo com a meta do anterior e devolve a lista de meses", async () => {
  vi.useFakeTimers(); vi.setSystemTime(Date.parse("2026-12-01T12:00:00Z"));
  f.acesso.mockResolvedValue({ papel: "gestor", empresaId: "empresa" });
  f.upsert.mockResolvedValue({ error: null });
  query.limit.mockResolvedValueOnce({ data: [mes("2026-11-01", 4_000_000)], error: null })
    .mockResolvedValueOnce({ data: [mes("2026-12-01", 4_000_000), mes("2026-11-01", 4_000_000)], error: null });
  expect(await ler()).toMatchObject({ competencia: "2026-12-01", competencias: ["2026-12-01", "2026-11-01"], total: { orcado: 4_000_000 } });
  expect(f.upsert).toHaveBeenCalledWith(expect.objectContaining({ empresa_id: "empresa", competencia: "2026-12-01", ajustes: {} }),
    { onConflict: "empresa_id,competencia", ignoreDuplicates: true });
});
it("consulta um mês anterior escolhido sem abrir nada", async () => {
  vi.useFakeTimers(); vi.setSystemTime(Date.parse("2026-12-01T12:00:00Z"));
  f.acesso.mockResolvedValue({ papel: "gestor", empresaId: "empresa" });
  query.limit.mockResolvedValue({ data: [mes("2026-11-01"), mes("2026-10-01")], error: null });
  expect(await ler({ competencia: "2026-10-01" })).toMatchObject({ competencia: "2026-10-01" });
  expect(f.upsert).not.toHaveBeenCalled();
});
it("não recria nem altera um mês que já existe", async () => {
  expect(await abrirMesCorrente("empresa", [mes("2026-11-01")], Date.parse("2026-11-30T12:00:00Z"))).toBe(false);
  expect(f.upsert).not.toHaveBeenCalled();
});
it.each(["administrativo", "marketing", "vendedor"])("bloqueia a consulta direta por %s", async papel => {
  f.acesso.mockResolvedValue({ papel, empresaId: "empresa" });
  await expect(ler()).rejects.toThrow("Acesso negado");
  expect(from).not.toHaveBeenCalled();
});

const rpc = vi.fn();
const editar = () => (salvarValorVendas as unknown as (args: unknown) => Promise<unknown>)({
  context: { supabase: { from, rpc }, userId: "usuario" },
  data: { competencia: "2025-01-01", dia: null, esperado: 1000, valor: 2000 },
});
it("salva no escopo do usuário e devolve os totais recalculados", async () => {
  f.acesso.mockResolvedValue({ papel: "gestor", empresaId: "empresa" });
  rpc.mockResolvedValue({ data: { competencia: "2025-01-01", ajustes: { meta: 2000 },
    demonstrativo: { total: { orcado: 1000 }, semanas: [{ numero: 1, dias: [{ data: "2025-01-02", feriado: false, realizado: 500 }] }] } } });
  expect(await editar()).toMatchObject({ total: { orcado: 2000, realizado: 500, coberturaBps: 2500, diferenca: -1500 } });
  expect(rpc).toHaveBeenCalledWith("mimo_vendas_definir_valor", {
    _empresa: "empresa", _competencia: "2025-01-01", _dia: null, _esperado: 1000, _valor: 2000,
  });
});
it("recusa o salvamento a perfis sem acesso e informa conflitos de edição", async () => {
  f.acesso.mockResolvedValue({ papel: "vendedor", empresaId: "empresa" });
  await expect(editar()).rejects.toThrow("Acesso negado");
  expect(rpc).not.toHaveBeenCalled();
  f.acesso.mockResolvedValue({ papel: "administrador", empresaId: "empresa" });
  rpc.mockResolvedValue({ error: { code: "40001" } });
  await expect(editar()).rejects.toThrow("Outra pessoa");
});

it("soma no realizado os pedidos do mês pela data de Brasília, sem frete, fora rascunhos e cancelados", async () => {
  vi.useFakeTimers(); vi.setSystemTime(Date.parse("2026-12-02T15:00:00Z"));
  f.acesso.mockResolvedValue({ papel: "gestor", empresaId: "empresa" });
  query.limit.mockResolvedValue({ data: [mes("2026-12-01", 4_000_000)], error: null });
  pedidosQuery.range.mockResolvedValueOnce({ data: [
    { total: 30359, status: "confirmado", created_at: "2026-12-02T13:00:00Z" },
    { total: 1506282, status: "confirmado", created_at: "2026-12-03T01:30:00Z" }, // 22h30 de 02/12 em Brasília
    { total: 112000, frete: 12000, fretePagador: "cliente", status: "confirmado", created_at: "2026-12-02T14:00:00Z" },
    { total: 50000, frete: 9000, fretePagador: "mimo", status: "confirmado", created_at: "2026-12-02T15:00:00Z" },
  ], error: null });
  const r = await ler() as { semanas: { dias: { data: string; pedidos: number; realizado: number }[] }[] };
  // O frete pago pelo cliente sai; o pago pela MiMo nunca esteve no total.
  expect(r.semanas[0].dias.find((d) => d.data === "2026-12-02")).toMatchObject({ pedidos: 1686641, realizado: 1686641 });
  expect(pedidosQuery.not).toHaveBeenCalledWith("status", "in", "(rascunho,cancelado)");
  expect(pedidosQuery.gte).toHaveBeenCalledWith("created_at", "2026-12-01T00:00:00-03:00");
  expect(pedidosQuery.lte).toHaveBeenCalledWith("created_at", "2026-12-31T23:59:59.999-03:00");
});
