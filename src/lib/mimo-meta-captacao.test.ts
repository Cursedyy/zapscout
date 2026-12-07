import { expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ papel: "gestor" }));
vi.mock("@/lib/mimo-leads.server", () => ({
  exigirMimo: async () => ({ empresaId: "e", papel: f.papel }),
}));
import { campanhasDesativadas, definirCaptacao, somenteCaptadas } from "./mimo-meta-captacao.server";

const banco = (r: unknown) => {
  const q: any = { insert: vi.fn(async () => r), range: async () => r };
  for (const m of ["select", "eq", "order"]) q[m] = () => q;
  return { q, db: { from: () => q } as any };
};

it("tira só as linhas da campanha desativada", () => {
  const linhas = ["1", "2"].map((c) => ({ chave: `2026-12-01|2026-12-01|${c}|2|1` }));
  expect(somenteCaptadas(linhas, new Set(["1"]))).toEqual([linhas[1]]);
  expect(somenteCaptadas(linhas, new Set())).toEqual(linhas);
});

it("sem a tabela capta tudo, mas erro real não vira 'captar tudo'", async () => {
  expect((await campanhasDesativadas(banco({ error: { code: "PGRST205" } }).db, "e")).size).toBe(0);
  await expect(campanhasDesativadas(banco({ error: { code: "500" } }).db, "e")).rejects.toThrow();
});

it("vendedor não altera; gestor desativa e repetir não falha", async () => {
  const { q, db } = banco({ error: { code: "23505" } });
  const c = { id: "1", nome: "A", captar: false };
  f.papel = "vendedor";
  await expect(definirCaptacao(db, "u", c)).rejects.toThrow("Somente");
  expect(q.insert).not.toHaveBeenCalled();
  f.papel = "gestor";
  await definirCaptacao(db, "u", c);
  expect(q.insert).toHaveBeenCalledOnce();
});
