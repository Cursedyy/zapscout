// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MimoOmiePage } from "./mimo-omie-page";
const api = vi.hoisted(() => ({
  status: vi.fn(),
  consultar: vi.fn(),
  preparar: vi.fn(),
  confirmar: vi.fn(),
  autorizar: vi.fn(),
  aplicar: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-omie.functions", () => ({
  statusOmieMimo: api.status,
  consultarOmieMimo: api.consultar,
  prepararCfopMimo: api.preparar,
  confirmarCfopMimo: api.confirmar,
  autorizarTesteCfopMimo: api.autorizar,
  aplicarCfopTesteMimo: api.aplicar,
}));
beforeEach(() => {
  api.status.mockResolvedValue({
    disponivel: true,
    mensagem: "Modo de simulação: nenhuma alteração será enviada ao OMIE.",
    administrador: false,
    teste: null,
  });
  api.consultar.mockResolvedValue({
    pedidoId: 123,
    numero: "PV-1",
    versao: "a".repeat(64),
    editavel: true,
    itens: [{ itemId: 1, descricao: "Produto sintético", cfop: "5.102" }],
  });
  api.preparar.mockResolvedValue({
    id: "previa-sintetica",
    pedidoId: 123,
    expiraEm: "2026-12-01T12:00:00Z",
    mudancas: [{ itemId: 1, anterior: "5.102", novo: "6.102" }],
  });
  api.confirmar.mockResolvedValue({ estado: "simulada" });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function montar() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MimoOmiePage />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
it("apresenta configuração ausente sem oferecer ações", async () => {
  api.status.mockResolvedValue({ disponivel: false, mensagem: "Integração OMIE indisponível." });
  montar();
  expect(await screen.findByText("Integração OMIE indisponível.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Consultar pedido" })).toBeNull();
  expect(api.consultar).not.toHaveBeenCalled();
});
it("exige prévia e confirmação explícita, deixando claro que não grava no OMIE", async () => {
  const user = montar();
  await user.type(await screen.findByLabelText("Código interno do pedido OMIE"), "123");
  await user.click(screen.getByRole("button", { name: "Consultar pedido" }));
  await user.type(await screen.findByLabelText("Novo CFOP do item 1"), "6102");
  await user.click(screen.getByRole("button", { name: "Gerar prévia" }));
  expect(await screen.findByText("Item 1: 5.102 → 6.102")).toBeTruthy();
  const confirmar = screen.getByRole("button", {
    name: "Confirmar simulação",
  }) as HTMLButtonElement;
  expect(confirmar.disabled).toBe(true);
  expect(api.confirmar).not.toHaveBeenCalled();
  await user.click(screen.getByRole("checkbox"));
  await user.click(confirmar);
  expect(
    await screen.findByText(
      "Simulação registrada na auditoria. Nenhum pedido foi alterado no OMIE.",
    ),
  ).toBeTruthy();
  expect(api.preparar).toHaveBeenCalledWith({
    data: { pedidoId: 123, versao: "a".repeat(64), mudancas: [{ itemId: 1, cfop: "6.102" }] },
  });
  expect(api.confirmar).toHaveBeenCalledWith({
    data: { previaId: "previa-sintetica", confirmar: true },
  });
});
it("descarta prévia ao editar CFOP e trata falha de consulta sem manter dados anteriores", async () => {
  const user = montar();
  await user.type(await screen.findByLabelText("Código interno do pedido OMIE"), "123");
  await user.click(screen.getByRole("button", { name: "Consultar pedido" }));
  await user.type(await screen.findByLabelText("Novo CFOP do item 1"), "6102");
  await user.click(screen.getByRole("button", { name: "Gerar prévia" }));
  await screen.findByText("Item 1: 5.102 → 6.102");
  await user.clear(screen.getByLabelText("Novo CFOP do item 1"));
  expect(screen.queryByRole("button", { name: "Confirmar simulação" })).toBeNull();
  api.consultar.mockRejectedValue(Error("Pedido indisponível."));
  await user.click(screen.getByRole("button", { name: "Consultar pedido" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Pedido indisponível."));
  expect(screen.queryByLabelText("Novo CFOP do item 1")).toBeNull();
});

const comTeste = (estado: string, extra: object = {}) => ({
  disponivel: true,
  mensagem: "Modo de simulação, com alteração real liberada apenas para o pedido de teste 123.",
  administrador: true,
  teste: {
    pedidoId: 123,
    estado,
    expiraEm: "2999-01-01T00:00:00Z",
    detalhe: [],
    mensagem: "Pedido de teste autorizado. A alteração real ainda não foi enviada.",
    ...extra,
  },
});
async function ateAPrevia(user: ReturnType<typeof userEvent.setup>, codigo = "123") {
  await user.type(await screen.findByLabelText("Código interno do pedido OMIE"), codigo);
  await user.click(screen.getByRole("button", { name: "Consultar pedido" }));
  await user.type(await screen.findByLabelText("Novo CFOP do item 1"), "6102");
  await user.click(screen.getByRole("button", { name: "Gerar prévia" }));
  await screen.findByText("Confira antes de confirmar");
}
it("sem pedido de teste autorizado não existe botão de alteração real; só a administração autoriza", async () => {
  const user = montar();
  await ateAPrevia(user);
  expect(screen.getByText("Nenhum pedido de teste autorizado.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Aplicar no OMIE" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Autorizar pedido de teste" })).toBeNull();
  expect(api.aplicar).not.toHaveBeenCalled();
});
it("a administração autoriza o pedido de teste digitando AUTORIZO", async () => {
  api.status.mockResolvedValue({ disponivel: true, mensagem: "Modo de simulação.", administrador: true, teste: null });
  api.autorizar.mockResolvedValue({ pedidoId: 123 });
  const user = montar();
  await user.type(await screen.findByLabelText("Código interno do pedido de teste"), "123");
  await user.click(screen.getByRole("button", { name: "Autorizar pedido de teste" }));
  expect(await screen.findByText(/Digite AUTORIZO/, { selector: "[role=alert]" })).toBeTruthy();
  expect(api.autorizar).not.toHaveBeenCalled();
  await user.type(screen.getByLabelText("Digite AUTORIZO para confirmar"), "autorizo");
  await user.click(screen.getByRole("button", { name: "Autorizar pedido de teste" }));
  await waitFor(() =>
    expect(api.autorizar).toHaveBeenCalledWith({ data: { pedidoId: 123, confirmacao: "AUTORIZO" } }),
  );
  expect(await screen.findByText(/Pedido 123 autorizado para o teste/)).toBeTruthy();
});
it("aplica de verdade só no pedido de teste, com aceite próprio, e mostra o que mudou além do CFOP", async () => {
  api.status.mockResolvedValue(comTeste("autorizado"));
  api.aplicar.mockResolvedValue({
    resultado: "divergente",
    mensagem: "O OMIE aceitou a alteração, mas outros campos do pedido também mudaram.",
    diferencas: [{ caminho: "item 1.imposto.icms.aliq_icms", antes: "18", depois: "0" }],
  });
  const user = montar();
  await ateAPrevia(user);
  const botao = screen.getByRole("button", { name: "Aplicar no OMIE" }) as HTMLButtonElement;
  expect(botao.disabled).toBe(true);
  await user.click(screen.getByLabelText(/quero alterar este pedido no OMIE agora/));
  api.status.mockResolvedValue(
    comTeste("divergente", {
      mensagem: "O OMIE aceitou a alteração, mas outros campos do pedido também mudaram.",
      detalhe: [{ caminho: "item 1.imposto.icms.aliq_icms", antes: "18", depois: "0" }],
    }),
  );
  await user.click(botao);
  await waitFor(() =>
    expect(api.aplicar).toHaveBeenCalledWith({ data: { previaId: "previa-sintetica", confirmar: true } }),
  );
  expect(api.confirmar).not.toHaveBeenCalled();
  expect(await screen.findByRole("table", { name: "Campos alterados além do CFOP" })).toBeTruthy();
  expect(screen.getByText("item 1.imposto.icms.aliq_icms")).toBeTruthy();
  // Teste gasto: nada de novo botão nem de nova autorização.
  expect(screen.queryByRole("button", { name: "Aplicar no OMIE" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Autorizar pedido de teste" })).toBeNull();
});
it("outro pedido que não o de teste só permite simulação", async () => {
  api.status.mockResolvedValue(comTeste("autorizado"));
  api.consultar.mockResolvedValue({
    pedidoId: 456,
    numero: "PV-2",
    versao: "a".repeat(64),
    editavel: true,
    itens: [{ itemId: 1, descricao: "Produto sintético", cfop: "5.102" }],
  });
  api.preparar.mockResolvedValue({
    id: "previa-outra",
    pedidoId: 456,
    expiraEm: "2026-12-01T12:00:00Z",
    mudancas: [{ itemId: 1, anterior: "5.102", novo: "6.102" }],
  });
  const user = montar();
  await ateAPrevia(user, "456");
  expect(screen.getByRole("button", { name: "Confirmar simulação" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Aplicar no OMIE" })).toBeNull();
});
