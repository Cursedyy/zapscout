import { beforeEach, expect, it, vi } from "vitest";
import { sincronizarReacoesMimo } from "./mimo-agente-reacoes.server";

const f = vi.hoisted(() => ({ rpc: vi.fn(), listar: vi.fn(), segundos: { data: [] as unknown[] | null, error: null as unknown } }));
vi.mock("@/integrations/supabase/client.server", () => {
  const consulta = { select: () => consulta, eq: () => consulta, gte: () => consulta, like: () => Promise.resolve(f.segundos) };
  return { supabaseAdmin: { rpc: f.rpc, from: () => consulta } };
});
vi.mock("./mimo-agente-worker.server", () => ({ obterRemetenteAgente: async () => "token" }));
vi.mock("./uazapi.server", () => ({ uazConfirmarGrupoQuentes: async () => "grupo", uazListarReacoesGrupoQuentes: f.listar }));

const alvos = () => f.rpc.mock.calls.filter(([, a]) => a._acao === "registrar").flatMap(([, a]) => a._p.reacoes.map((r: { alvo: string }) => r.alvo));

beforeEach(() => {
  vi.clearAllMocks();
  f.segundos = { data: [{ message_id: "5511:WA1", erro: "sem_resposta_avisado:5511:WA2" }], error: null };
  f.rpc.mockImplementation(async (_n: string, a: { _acao: string }) =>
    a._acao === "consultar"
      ? { data: { empresa: "e", vinculo: "v", versao: 1, jid: "g@g.us", desde: "2026-12-22T00:00:00Z" }, error: null }
      : { data: 1, error: null });
});

it("reação no segundo aviso vale para o primeiro, com ou sem o prefixo do número", async () => {
  f.listar.mockResolvedValue([{ alvo: "WA2" }, { alvo: "5511:WA2" }, { alvo: "WA1" }, { alvo: "outro" }]);
  await sincronizarReacoesMimo();
  expect(alvos()).toEqual(["5511:WA1", "5511:WA1", "WA1", "outro"]);
});

it("sem conseguir ler os segundos avisos, não registra nada nesta rodada", async () => {
  f.listar.mockResolvedValue([{ alvo: "WA2" }]);
  f.segundos = { data: null, error: { message: "x" } };
  await expect(sincronizarReacoesMimo()).rejects.toThrow("segundo_aviso");
  expect(alvos()).toEqual([]);
});
