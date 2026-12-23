import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ acesso: vi.fn(), sessao: vi.fn(), getUser: vi.fn() }));
vi.mock("@/lib/mimo.functions", () => ({ obterAcessoMimo: s.acesso }));
vi.mock("@/lib/wait-for-session", () => ({ waitForSession: async () => true }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: s.sessao, getUser: s.getUser } },
}));
import { Route as Autenticado } from "@/routes/_authenticated/route";
import { Route as Mimo } from "@/routes/_authenticated/mimo";

let queryClient: QueryClient;
const entrar = async (id: string | null) => {
  s.sessao.mockResolvedValue({ data: { session: id ? { user: { id } } : null } });
  const rodar = (rota: { options: { beforeLoad?: unknown } }, context: object) =>
    (rota.options.beforeLoad as (a: object) => Promise<object>)({ context });
  const contexto = await rodar(Autenticado, { queryClient });
  return rodar(Mimo, { queryClient, ...contexto });
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  s.acesso.mockResolvedValue({ autorizado: true, papel: "gestor" });
  queryClient = new QueryClient();
});
afterEach(() => {
  queryClient.clear();
  vi.useRealTimers();
});

it("trocar de menu não confere login e acesso de novo; depois de 5 minutos, sim", async () => {
  expect(await entrar("u1")).toEqual({ mimoAcesso: { autorizado: true, papel: "gestor" } });
  await entrar("u1");
  expect(s.acesso).toHaveBeenCalledTimes(1);
  expect(s.getUser).not.toHaveBeenCalled();
  vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
  await entrar("u1");
  expect(s.acesso).toHaveBeenCalledTimes(2);
});

it("outro usuário nunca reaproveita o acesso do anterior", async () => {
  await entrar("u1");
  s.acesso.mockResolvedValue({ autorizado: false });
  expect(await entrar("u2")).toEqual({ mimoAcesso: { autorizado: false } });
});

it("sem sessão vai para o login e não consulta o acesso", async () => {
  await expect(entrar(null)).rejects.toMatchObject({ options: { to: "/login" } });
  expect(s.acesso).not.toHaveBeenCalled();
});

it("falha ao conferir não fica guardada", async () => {
  s.acesso.mockRejectedValueOnce(new Error("rede"));
  await expect(entrar("u1")).rejects.toThrow("rede");
  await expect(entrar("u1")).resolves.toBeTruthy();
});
