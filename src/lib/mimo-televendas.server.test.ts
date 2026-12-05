import { beforeEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { documentoDreVazio } from "./mimo-televendas-dre";
const f = vi.hoisted(() => ({ acesso: vi.fn(), rpc: vi.fn(), admin: vi.fn() }));
vi.mock("./mimo-leads.server", () => ({ exigirMimo: f.acesso }));
vi.mock("@/integrations/supabase/client.server", () => {
  f.admin();
  return { supabaseAdmin: { rpc: f.rpc } };
});
import {
  consultarTele,
  salvarTele,
  validarTele,
  faltaEstruturaTele,
} from "./mimo-televendas.server";
const c = { supabase: {} as SupabaseClient<Database>, userId: "ator-verificado" };
const dados = {
  competencia: "2001-02-01",
  versao: 0,
  documento: documentoDreVazio("2001-02-01"),
  metas: {},
  fonte: "Financeiro sintético",
};
beforeEach(() => {
  vi.clearAllMocks();
  f.acesso.mockResolvedValue({ empresaId: "empresa-verificada", papel: "gestor" });
  f.rpc.mockResolvedValue({ data: { versao: 1 }, error: null });
});
it.each(["vendedor", "marketing", "lider_marketing", "administrativo"])(
  "nega %s em todas as operações antes do cliente privilegiado",
  async (papel) => {
    f.acesso.mockResolvedValue({ empresaId: "empresa", papel });
    await expect(consultarTele(c, dados.competencia)).rejects.toThrow(/Acesso/);
    await expect(salvarTele(c, dados)).rejects.toThrow(/Acesso/);
    await expect(
      validarTele(c, {
        competencia: dados.competencia,
        versao: 1,
        responsavelFinanceiro: "Pessoa",
        comprovacao: "Documento",
      }),
    ).rejects.toThrow(/Acesso/);
    expect(f.rpc).not.toHaveBeenCalled();
  },
);
it("usa empresa do acesso e ator autenticado, nunca parâmetros do navegador", async () => {
  await salvarTele(c, dados);
  expect(f.rpc).toHaveBeenCalledWith(
    "mimo_televendas_gravar",
    expect.objectContaining({
      _empresa: "empresa-verificada",
      _ator: "ator-verificado",
      _versao: 0,
      _acao: "salvar",
    }),
  );
  await expect(salvarTele(c, { ...dados, empresa_id: "outra" })).rejects.toThrow();
  await expect(
    validarTele(c, {
      competencia: dados.competencia,
      versao: 1,
      responsavelFinanceiro: "Pessoa",
      comprovacao: "Documento",
      operacional: [],
    }),
  ).rejects.toThrow();
  expect(f.rpc).toHaveBeenCalledTimes(1);
});
it("propaga ausência de associação, conflitos e erros sem fabricar zeros", async () => {
  f.acesso.mockRejectedValueOnce(Error("Acesso negado"));
  await expect(salvarTele(c, dados)).rejects.toThrow(/Acesso/);
  f.rpc.mockResolvedValue({ data: null, error: { code: "40001" } });
  await expect(salvarTele(c, dados)).rejects.toThrow(/mudou/);
  f.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
  await expect(salvarTele(c, dados)).rejects.toThrow(/ativação/);
  expect(faltaEstruturaTele({ code: "42501" })).toBe(false);
  expect(faltaEstruturaTele({ code: "57014" })).toBe(false);
});
it("não valida competência futura e não envia dados ao RPC", async () => {
  await expect(
    validarTele(c, {
      competencia: "2199-02-01",
      versao: 1,
      responsavelFinanceiro: "Pessoa",
      comprovacao: "Documento",
    }),
  ).rejects.toThrow(/futura/);
  expect(f.rpc).not.toHaveBeenCalled();
});
