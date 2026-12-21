import { afterEach, beforeEach, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({ acesso: vi.fn(), retorno: vi.fn(), metas: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (h: unknown) => h };
    return b;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("./mimo-dashboard.functions", () => ({ acessoDashboard: f.acesso }));
vi.mock("./mimo-dashboard-retorno.server", () => ({ carregarRetornoCampanhas: f.retorno }));
vi.mock("./mimo-metas-indicadores.functions", () => ({ lerMetasIndicadores: f.metas }));
import { ErroConsultaComercial } from "./mimo-comercial-paginacao";
import { performanceMetaAdsMimo } from "./mimo-performance-ads.functions";

const supabase = { nome: "rls" }, db = { nome: "coorte" }, eventosDb = { nome: "servidor" };
const acesso = { empresaId: "empresa", papel: "gestor" };
const metas = { competencia: "2026-12-01", metas: { ads_capturados: 100 }, versao: 1, herdadaDe: null, migracaoPendente: false, podeEditar: true };
const linha = {
  identidade: "id:1001", campanha: "Campanha A", alcance: 800, impressoes: 1000, investimento: 1234,
  receitaAtribuida: 12345, leadsCrm: 4, qualificados: 2, leadsComPedido: 1, pedidosFechados: 3, roas: 10,
};
const chamar = (data: unknown) =>
  (performanceMetaAdsMimo as unknown as (v: unknown) => Promise<Record<string, unknown>>)({
    context: { supabase, userId: "u1" },
    data,
  });
const semMeta = { leads: 0, qualificados: 0, clientes: 0, receita: 0 };
const executar = (competencia = "2026-12-01") => chamar({ competencia });

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));
  f.acesso.mockResolvedValue({ acesso, pessoal: false, db, eventosDb });
  f.metas.mockResolvedValue(metas);
  f.retorno.mockResolvedValue({
    campanhas: [linha],
    naoAtribuidos: { leads: 7 }, metaSemCampanha: semMeta,
    avisos: { parciais: 2, pedidosDisponiveis: true },
  });
});
afterEach(() => vi.useRealTimers());

it("lê o retorno por campanha do dia 1 até ontem e leva só as colunas do painel", async () => {
  const r = await executar();
  expect(f.retorno).toHaveBeenCalledWith(
    supabase, db, acesso,
    { inicio: "2026-12-01", fim: "2026-12-07", campanha: "", origem: "" },
    "2026-12-01T00:00:00-03:00", "2026-12-07T23:59:59.999-03:00", eventosDb,
  );
  // Histórico: os 60 dias antes do período.
  expect(f.retorno).toHaveBeenCalledWith(
    supabase, db, acesso,
    { inicio: "2026-10-02", fim: "2026-11-30", campanha: "", origem: "" },
    "2026-10-02T00:00:00-03:00", "2026-11-30T23:59:59.999-03:00", eventosDb,
  );
  expect(f.retorno).toHaveBeenCalledTimes(2);
  expect(f.metas).toHaveBeenCalledWith({ supabase, userId: "u1" }, "2026-12-01");
  expect(r).toEqual({
    permitido: true,
    competencia: "2026-12-01",
    periodo: { inicio: "2026-12-01", fim: "2026-12-07", fechado: false },
    metas,
    campanhas: [{
      identidade: "id:1001", campanha: "Campanha A", alcance: 800, impressoes: 1000, faturamento: 12345,
      investimento: 1234, capturados: 4, qualificados: 2, convertidos: 1,
    }],
    historico: [{
      identidade: "id:1001", campanha: "Campanha A", alcance: 800, impressoes: 1000, faturamento: 12345,
      investimento: 1234, capturados: 4, qualificados: 2, convertidos: 1,
    }],
    pedidosDisponiveis: true,
    linhasParciais: 2,
    leadsSemCampanha: 7,
    aviso: null,
  });
});

it("mês fechado usa o mês inteiro; a virada do dia segue o horário de São Paulo", async () => {
  expect((await executar("2026-11-01")).periodo).toEqual({ inicio: "2026-11-01", fim: "2026-11-30", fechado: true });
  // 02h UTC do dia 9 ainda é dia 8 em São Paulo.
  vi.setSystemTime(new Date("2026-12-09T02:00:00Z"));
  expect((await executar()).periodo).toMatchObject({ fim: "2026-12-07" });
});

it("atalhos do Tele-venda: período até ontem e metas do mês em que ele termina", async () => {
  // 08/12/2026 é terça: o último dia útil é a segunda, 07/12.
  expect(await chamar({ periodo: "ontem" })).toMatchObject({
    periodo: { inicio: "2026-12-07", fim: "2026-12-07", fechado: false },
    competencia: "2026-12-01",
  });
  expect((await chamar({ periodo: "semana" })).periodo).toMatchObject({ inicio: "2026-12-01", fim: "2026-12-07" });
  // No dia 1 o "mês até ontem" é o mês anterior, com as metas dele.
  vi.setSystemTime(new Date("2026-12-01T15:00:00Z"));
  expect(await chamar({ periodo: "mes" })).toMatchObject({
    periodo: { inicio: "2026-11-01", fim: "2026-11-30" },
    competencia: "2026-11-01",
  });
  expect(f.metas).toHaveBeenLastCalledWith({ supabase, userId: "u1" }, "2026-11-01");
});

it("falha só no histórico deixa a coluna em branco e mantém o período", async () => {
  f.retorno.mockImplementation(async (_s, _d, _a, filtro: { fim: string }) => {
    if (filtro.fim === "2026-11-30") throw new Error("histórico");
    return { campanhas: [linha], naoAtribuidos: { leads: 7 }, metaSemCampanha: semMeta, avisos: { parciais: 2, pedidosDisponiveis: true } };
  });
  expect(await executar()).toMatchObject({ historico: null, aviso: null, campanhas: [{ identidade: "id:1001" }] });
});

it("no dia 1 não há dia fechado: não consulta o retorno", async () => {
  vi.setSystemTime(new Date("2026-12-01T15:00:00Z"));
  const r = await executar();
  expect(f.retorno).not.toHaveBeenCalled();
  expect(r).toMatchObject({ permitido: true, periodo: null, campanhas: null, aviso: null, metas });
});

it("falha na leitura vira aviso, nunca campanhas zeradas", async () => {
  f.retorno.mockRejectedValue(new ErroConsultaComercial("Consulta incompleta. Atualize os indicadores."));
  expect(await executar()).toMatchObject({ campanhas: null, aviso: "Consulta incompleta. Atualize os indicadores." });
  f.retorno.mockRejectedValue(new Error("detalhe interno"));
  expect(await executar()).toMatchObject({
    campanhas: null,
    aviso: "Não foi possível carregar o retorno por campanha. Tente novamente.",
  });
});

it("vendedor e cargos sem o painel geral não recebem nada", async () => {
  f.acesso.mockResolvedValue({ acesso: { ...acesso, papel: "vendedor" }, pessoal: true, db });
  expect(await executar()).toEqual({ permitido: false });
  f.acesso.mockResolvedValue(null);
  expect(await executar()).toEqual({ permitido: false });
  expect(f.retorno).not.toHaveBeenCalled();
  expect(f.metas).not.toHaveBeenCalled();
});

it("leads marcados Meta Ads sem campanha viram uma linha própria e saem do aviso de sem campanha", async () => {
  f.retorno.mockResolvedValue({
    campanhas: [linha],
    naoAtribuidos: { leads: 7 },
    metaSemCampanha: { leads: 2, qualificados: 1, clientes: 1, receita: 1029992 },
    avisos: { parciais: 0, pedidosDisponiveis: true },
  });
  const r = await executar();
  expect(r.campanhas).toContainEqual({
    identidade: "meta-sem-campanha", campanha: "Meta Ads sem campanha identificada", alcance: 0, impressoes: 0,
    investimento: 0, faturamento: 1029992, capturados: 2, qualificados: 1, convertidos: 1,
  });
  expect(r.leadsSemCampanha).toBe(5);
});
