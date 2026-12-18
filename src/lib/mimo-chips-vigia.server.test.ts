import { expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
import type { StatusChip } from "./mimo-central-disparos";
import { vigiarChips, type DependenciasVigia } from "./mimo-chips-vigia.server";

const STATUS: Record<string, StatusChip> = {
  a: "conectado",
  b: "desconectado",
  c: "desconhecido",
};
const deps = (extra: Partial<DependenciasVigia> = {}) => ({
  agora: () => new Date("2026-12-18T15:30:00Z"),
  empresas: async () => ["emp"],
  chips: async () => [
    { id: "a", numero: "5511900000001" },
    { id: "b", numero: "5511900000002" },
    { id: "c", numero: "5511900000003" },
  ],
  status: async (_: string, id: string) => STATUS[id],
  destinatarios: async () => ["gestor"],
  avisar: vi.fn(async () => {}),
  ...extra,
});

it("avisa só do chip que caiu; consulta que falhou não é queda", async () => {
  const d = deps();
  expect(await vigiarChips(d)).toEqual({ caidos: 1 });
  expect(d.avisar).toHaveBeenCalledTimes(1);
  expect(d.avisar).toHaveBeenCalledWith(["gestor"], "Chip final 0002 desconectado");
});

it("não repete o aviso de quem já recebeu hoje e só confere a cada meia hora", async () => {
  const d = deps({ destinatarios: async () => [] });
  await vigiarChips(d);
  expect(d.avisar).not.toHaveBeenCalled();
  expect(await vigiarChips(deps({ agora: () => new Date("2026-12-18T15:35:00Z") }))).toBe(
    "aguardando",
  );
});
