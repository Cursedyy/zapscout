import { beforeEach, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), single: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: f.from } }));
import { resumoMinimoEncaminhadoAgente } from "./mimo-agente-minimo.server";
beforeEach(() => {
  vi.resetAllMocks();
  const query = { select: () => query, eq: f.eq, maybeSingle: f.single };
  f.eq.mockReturnValue(query);
  f.from.mockReturnValue(query);
});
it("lê somente o snapshot enviado do alerta e da empresa selecionados", async () => {
  f.single.mockResolvedValueOnce({ data: { encaminhamento_fila_id: "fila" } }).mockResolvedValueOnce({ data: {
    resultado: { estado: "humano", dados: { minimo_revenda: { valor: "Aceitou o pedido mínimo de R$ 1.500,00", evidencia: "Sim" } } },
  } });
  expect(await resumoMinimoEncaminhadoAgente("empresa", "alerta", "lead")).toContain("aceitou na conversa");
  expect(f.eq.mock.calls).toEqual([["empresa_id", "empresa"], ["id", "alerta"], ["lead_id", "lead"],
    ["empresa_id", "empresa"], ["id", "fila"], ["estado", "enviada"]]);
});
it.each([
  ["Aceitou o pedido mínimo de R$ 1.500,00", "Pedido mínimo de R$ 1.500,00: aceitou na conversa."],
  ["Aceitou o pedido mínimo de R$ 1.000,00", "Pedido mínimo de R$ 1.000,00: aceitou na conversa."],
])("informa o valor que a pessoa aceitou, inclusive no aceite antigo: %s", async (valor, resumo) => {
  f.single.mockResolvedValueOnce({ data: { encaminhamento_fila_id: "fila" } }).mockResolvedValueOnce({ data: {
    resultado: { estado: "humano", dados: { minimo_revenda: { valor, evidencia: "Sim" } } },
  } });
  expect(await resumoMinimoEncaminhadoAgente("empresa", "alerta", "lead")).toBe(`${resumo} Não comprova compra ou pagamento.`);
});
it("não inventa aceite quando não há encaminhamento", async () => {
  f.single.mockResolvedValueOnce({ data: null });
  expect(await resumoMinimoEncaminhadoAgente("empresa", "alerta", "lead")).toBe("");
  expect(f.from).toHaveBeenCalledTimes(1);
});
it.each([null, { estado: "agente", dados: {} }, { estado: "humano", dados: {} },
  { estado: "humano", dados: { minimo_revenda: { valor: "Recusou o pedido mínimo de R$ 1.500,00", evidencia: "Não" } } },
  { estado: "humano", dados: { minimo_revenda: { valor: "Recusou o pedido mínimo de R$ 1.000,00", evidencia: "Não" } } },
  { estado: "humano", dados: { minimo_revenda: { valor: "Não confirmou o pedido mínimo de R$ 1.000,00", evidencia: "Talvez" } } },
])("não anuncia aceite para snapshot sem comprovação: %j", async resultado => {
  f.single.mockResolvedValueOnce({ data: { encaminhamento_fila_id: "fila" } }).mockResolvedValueOnce({ data: { resultado } });
  expect(await resumoMinimoEncaminhadoAgente("empresa", "alerta", "lead")).toBe("");
});
it.each([0, 1])("interrompe a preparação em erro de leitura %i", async etapa => {
  if (etapa) f.single.mockResolvedValueOnce({ data: { encaminhamento_fila_id: "fila" } });
  f.single.mockResolvedValueOnce({ error: { message: "indisponível" } });
  await expect(resumoMinimoEncaminhadoAgente("empresa", "alerta", "lead")).rejects.toThrow("aceite_minimo_indisponivel");
});
