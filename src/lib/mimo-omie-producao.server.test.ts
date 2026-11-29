import { expect, it, vi } from "vitest";
import { consultarAutorizacaoOmie, reconciliarAutorizacaoOmie } from "./mimo-omie-producao.server";
import type { ConfigOmie } from "./mimo-omie.server";

const cfg: ConfigOmie = {
  appKey: "demo",
  secret: "sintetico",
  empresaId: "10000000-0000-4000-8000-000000000001",
  modo: "simulacao",
};
const pedido = { codigo: 14, integracao: "MIMO-9", assinatura: "a".repeat(64) };
const chave = "1".repeat(44);
const status = {
  codigo_pedido: pedido.codigo,
  codigo_pedido_integracao: pedido.integracao,
  cancelada: "N",
  faturada: "S",
  ambiente: "P",
  ListaNfe: [{ tipo: "S", chave_nfe: chave }],
};
const faturamento = {
  cAutorizado: "S",
  cDenegado: "N",
  cFaturado: "S",
  cAmbiente: "P",
  cChaveNFE: chave,
  cNumNFE: "87",
  dDtFat: "26/11/2026",
};
const etapas = (alteracoes: object = {}) => ({
  nTotPaginas: 1,
  etapasPedido: [
    {
      nCodPed: pedido.codigo,
      cCodIntPed: pedido.integracao,
      cancelamento: { cCancelado: "N" },
      faturamento: { ...faturamento, ...alteracoes },
    },
  ],
});

it("concilia uma única nota de saída autorizada no mesmo pedido de produção", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(status))
    .mockResolvedValueOnce(Response.json(etapas()));
  await expect(consultarAutorizacaoOmie(cfg, pedido, fetcher)).resolves.toEqual({
    estado: "autorizado",
    nfe: { chave, numero: "87", data: "2026-11-26" },
  });
  expect(fetcher.mock.calls.map(([, r]) => JSON.parse(String(r?.body)).call)).toEqual([
    "StatusPedido",
    "ListarEtapasPedido",
  ]);
});

it.each([{ cAutorizado: "N" }, { cAmbiente: "H" }, { cChaveNFE: "2".repeat(44) }])(
  "não confirma uma nota com retorno ambíguo ou de outro ambiente (%o)",
  async (alteracoes) => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(status))
      .mockResolvedValueOnce(Response.json(etapas(alteracoes)));
    await expect(consultarAutorizacaoOmie(cfg, pedido, fetcher)).resolves.toEqual({
      estado: "aguardando",
    });
  },
);

it("diferencia um pedido aberto sem realizar qualquer operação de emissão", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ...status, faturada: "N", ListaNfe: [] }));
  await expect(consultarAutorizacaoOmie(cfg, pedido, fetcher)).resolves.toEqual({
    estado: "aberto",
    producao: true,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)).call).toBe("StatusPedido");
});

const autorizada = {
  estado: "autorizado" as const,
  nfe: { chave, numero: "87", data: "2026-11-26" },
};

it("não persiste quando a leitura comercial mais nova deixa de estar faturada", async () => {
  const confirmar = vi.fn(async () => ({ estado: "autorizado" as const, nota: "87" }));
  const consultar = vi.fn().mockResolvedValue(autorizada);
  const conferir = vi.fn().mockResolvedValue({ faturado: false, fiscal: {} });
  await expect(
    reconciliarAutorizacaoOmie(cfg, pedido, confirmar, { consultar, conferir }),
  ).rejects.toThrow(/deixou de constar como faturado/);
  expect(confirmar).not.toHaveBeenCalled();
  expect(consultar).toHaveBeenCalledTimes(1);
});

it.each([
  { nome: "cancelamento", segunda: { estado: "cancelado" as const } },
  {
    nome: "outra NF-e",
    segunda: { ...autorizada, nfe: { ...autorizada.nfe, chave: "2".repeat(44) } },
  },
])("não persiste diante de $nome na revalidação final", async ({ segunda }) => {
  const confirmar = vi.fn(async () => ({ estado: "autorizado" as const, nota: "87" }));
  const consultar = vi.fn().mockResolvedValueOnce(autorizada).mockResolvedValueOnce(segunda);
  const conferir = vi.fn().mockResolvedValue({ faturado: true, fiscal: {} });
  await expect(
    reconciliarAutorizacaoOmie(cfg, pedido, confirmar, { consultar, conferir }),
  ).rejects.toThrow(/autorização da NF-e mudou/);
  expect(confirmar).not.toHaveBeenCalled();
  expect(consultar).toHaveBeenCalledTimes(2);
});

it("persiste somente depois de revalidar a mesma NF-e autorizada", async () => {
  const confirmado = { estado: "autorizado" as const, nota: "87" };
  const confirmar = vi.fn(async () => confirmado);
  const consultar = vi.fn().mockResolvedValueOnce(autorizada).mockResolvedValueOnce(autorizada);
  const conferir = vi.fn().mockResolvedValue({ faturado: true, fiscal: {} });
  await expect(
    reconciliarAutorizacaoOmie(cfg, pedido, confirmar, { consultar, conferir }),
  ).resolves.toEqual(confirmado);
  expect(confirmar).toHaveBeenCalledWith(autorizada);
  expect(consultar).toHaveBeenCalledTimes(2);
});
