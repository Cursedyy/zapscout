// @vitest-environment happy-dom
import type { AnchorHTMLAttributes, PropsWithChildren } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MimoPainelPedidos } from "./mimo-painel-pedidos";
import { CATALOGO, itemDeProduto, novoPedido } from "@/lib/mimo-pedido";
const f = vi.hoisted(() => ({
  listar: vi.fn(),
  contexto: vi.fn(),
  alterar: vi.fn(),
  comprovantes: vi.fn(),
  listarAnexos: vi.fn(),
  abrirAnexo: vi.fn(),
  noOmie: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/mimo-comprovante-pix.functions", () => ({
  listarComprovantesPedidosMimo: f.comprovantes,
  listarComprovantesPixMimo: f.listarAnexos,
  abrirComprovantePixMimo: f.abrirAnexo,
  prepararComprovantePixMimo: vi.fn(),
  conferirComprovantePixMimo: vi.fn(),
  removerComprovantePixMimo: vi.fn(),
}));
vi.mock("@/components/mimo-vendas-vendedor", () => ({
  MimoVendasVendedor: () => <p>vendas por vendedor</p>,
}));
vi.mock("@/components/mimo-faturar-omie", () => ({ MimoFaturarOmie: () => null }));
vi.mock("@/components/mimo-enviar-omie", () => ({
  MimoEnviarOmie: () => null,
  usePedidosNoOmie: (habilitado: boolean) => (habilitado ? f.noOmie() : null),
}));
vi.mock("@/components/mimo-cobertura-pedidos", () => ({
  MimoCoberturaPedidos: () => <p>cobertura</p>,
}));
vi.mock("@/lib/mimo-vendas-vendedor.functions", () => ({
  PAPEIS_VENDAS_VENDEDOR: ["administrador", "gestor", "administrativo"],
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-pedido.functions", () => ({
  listarPedidosMimo: f.listar,
  alterarStatusPedidoMimo: f.alterar,
  carregarTiraMimo: f.contexto,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search: _search,
    children,
    ...props
  }: PropsWithChildren<
    AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; search?: unknown }
  >) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
const empresa = "10000000-0000-4000-8000-000000000001";
const usuario = "20000000-0000-4000-8000-000000000001";
const pedido = {
  id: "pedido-1",
  numero: 42,
  empresa_id: empresa,
  versao: 1,
  status: "rascunho",
  total: 12345,
  created_at: "2026-11-01T12:00:00Z",
  updated_at: "2026-11-24T12:00:00Z",
  documento: { ...novoPedido(), cliente: "Cliente sintético", responsavelId: usuario },
  pix: null,
};
const resposta = {
  disponivel: true,
  itens: [pedido],
  total: 21,
  contextoPedidos: {
    "pedido-1": { origemLead: "whatsapp", responsavelNome: "Responsável sintético" },
  },
};
beforeEach(() => {
  f.contexto.mockResolvedValue({
    disponivel: true,
    empresaId: empresa,
    usuarioId: usuario,
    papel: "vendedor",
  });
  f.listar.mockResolvedValue(resposta);
  f.comprovantes.mockResolvedValue({ disponivel: true, porPedido: {} });
  f.listarAnexos.mockResolvedValue([]);
  f.noOmie.mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
function montar() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MimoPainelPedidos />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const detalheAberto = () => screen.findByRole("region", { name: "Cliente sintético" });
it("apresenta os dados canônicos e mantém vendedor sem ação de faturar", async () => {
  montar();
  const detalhe = within(await detalheAberto());
  expect(screen.getByRole("link", { name: "Abrir pedido 42" }).getAttribute("href")).toBe(
    "/mimo/tira-pedido",
  );
  expect(detalhe.getByText("R$ 123,45")).toBeTruthy();
  expect(screen.getByText("01/11/2026")).toBeTruthy();
  expect(screen.getByText("24/11/2026")).toBeTruthy();
  expect(screen.getByText("WhatsApp")).toBeTruthy();
  expect(screen.getByText("Responsável sintético")).toBeTruthy();
  expect(detalhe.getByText("Rascunho")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Faturar pedido/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /ao Omie/ })).toBeNull();
  expect(screen.getByText("1 de 21 pedidos")).toBeTruthy();
});
it("a gestão abre cobertura e vendas por vendedor só quando quer; o vendedor não vê os blocos", async () => {
  f.contexto.mockResolvedValue({
    disponivel: true,
    empresaId: empresa,
    usuarioId: usuario,
    papel: "gestor",
  });
  montar();
  const bloco = (await screen.findByText("Cobertura: o que falta faturar")).closest("details")!;
  expect(screen.queryByText("cobertura")).toBeNull();
  bloco.open = true;
  fireEvent(bloco, new Event("toggle"));
  expect(await screen.findByText("cobertura")).toBeTruthy();
  expect(screen.queryByText("vendas por vendedor")).toBeNull();
  expect(screen.getByText("Faturar pelas NFs do Omie")).toBeTruthy();
  cleanup();
  f.contexto.mockResolvedValue({
    disponivel: true,
    empresaId: empresa,
    usuarioId: usuario,
    papel: "vendedor",
  });
  montar();
  await detalheAberto();
  expect(screen.queryByText("Cobertura: o que falta faturar")).toBeNull();
});
it("combina filtros no servidor, volta ao começo da lista e permite limpar", async () => {
  const user = montar();
  await detalheAberto();
  await user.click(screen.getByRole("button", { name: "Carregar mais" }));
  await waitFor(() =>
    expect(f.listar).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ pagina: 2, incluirContexto: true }),
    }),
  );
  await user.type(screen.getByLabelText("Cliente ou número"), "42");
  await user.selectOptions(screen.getByLabelText("Status"), "entregue");
  fireEvent.change(screen.getByLabelText("Criados de"), { target: { value: "2026-11-01" } });
  fireEvent.change(screen.getByLabelText("Criados até"), { target: { value: "2026-11-24" } });
  f.listar.mockResolvedValue({ ...resposta, total: 1 });
  await user.click(screen.getByRole("button", { name: "Aplicar filtros" }));
  await waitFor(() =>
    expect(f.listar).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        pagina: 1,
        busca: "42",
        status: "entregue",
        inicio: "2026-11-01",
        fim: "2026-11-24",
      }),
    }),
  );
  await user.click(screen.getByRole("button", { name: "Limpar filtros" }));
  await waitFor(() =>
    expect(f.listar).toHaveBeenLastCalledWith({
      data: expect.objectContaining({
        pagina: 1,
        busca: "",
        status: null,
        inicio: null,
        fim: null,
      }),
    }),
  );
});
it("não envia intervalo invertido e encolhe a lista após recarga", async () => {
  const user = montar();
  await detalheAberto();
  fireEvent.change(screen.getByLabelText("Criados de"), { target: { value: "2026-12-01" } });
  fireEvent.change(screen.getByLabelText("Criados até"), { target: { value: "2026-11-01" } });
  await user.click(screen.getByRole("button", { name: "Aplicar filtros" }));
  expect(screen.getByRole("alert").textContent).toContain("data inicial");
  expect(f.listar).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Carregar mais" }));
  await waitFor(() =>
    expect(f.listar).toHaveBeenLastCalledWith({ data: expect.objectContaining({ pagina: 2 }) }),
  );
  f.listar.mockResolvedValue({ ...resposta, total: 1 });
  await user.click(screen.getByRole("button", { name: "Atualizar pedidos" }));
  await waitFor(() =>
    expect(f.listar).toHaveBeenLastCalledWith({ data: expect.objectContaining({ pagina: 1 }) }),
  );
  expect(await screen.findByText("1 de 1 pedido")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Carregar mais" })).toBeNull();
});
it("carrega mais ao chegar ao fim da lista, sem repetir pedido nem trocar o que está aberto", async () => {
  let chegarAoFim = () => {};
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(aviso: (entradas: { isIntersecting: boolean }[]) => void) {
        chegarAoFim = () => aviso([{ isIntersecting: true }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  const outro = {
    ...pedido,
    id: "pedido-2",
    numero: 43,
    documento: { ...pedido.documento, cliente: "Segundo cliente" },
  };
  f.listar.mockImplementation(async ({ data }: { data: { pagina: number } }) =>
    data.pagina === 1
      ? resposta
      : {
          ...resposta,
          itens: [pedido, outro],
          contextoPedidos: { "pedido-2": { origemLead: null, responsavelNome: "Outra pessoa" } },
        },
  );
  const user = montar();
  await detalheAberto();
  f.listar.mockRejectedValueOnce(Error("rede"));
  act(() => chegarAoFim());
  // A falha ao carregar mais não apaga o que já está na tela.
  expect(await screen.findByText("Não foi possível carregar mais pedidos.")).toBeTruthy();
  expect(await detalheAberto()).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Carregar mais" }));
  await user.click(await screen.findByRole("button", { name: /#43/ }));
  expect(screen.getAllByRole("button", { name: /#42/ })).toHaveLength(1);
  expect(screen.queryByText("Não foi possível carregar mais pedidos.")).toBeNull();
  const detalhe = within(await screen.findByRole("region", { name: "Segundo cliente" }));
  expect(detalhe.getByText("Outra pessoa")).toBeTruthy();
  act(() => chegarAoFim());
  // 21 pedidos em levas de 20: não existe terceira leva.
  expect(f.listar).toHaveBeenCalledTimes(3);
  expect(await screen.findByRole("region", { name: "Segundo cliente" })).toBeTruthy();
});
it("filtra pelo próximo passo no servidor, com a contagem de cada aba e sem perder a busca", async () => {
  f.listar.mockResolvedValue({
    ...resposta,
    abas: { todos: 21, confirmar: 14, faturar: 2, baixa: 3, em_dia: 1, cancelados: 0 },
  });
  const user = montar();
  await detalheAberto();
  await user.type(screen.getByLabelText("Cliente ou número"), "42");
  await user.click(screen.getByRole("button", { name: "Carregar mais" }));
  const baixa = screen.getByRole("button", { name: /^Conferir baixa ?3$/ });
  expect(baixa.getAttribute("aria-pressed")).toBe("false");
  await user.click(baixa);
  await waitFor(() =>
    expect(f.listar).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ aba: "baixa", pagina: 1 }),
    }),
  );
  expect(baixa.getAttribute("aria-pressed")).toBe("true");
  // Sem escolha, o primeiro da lista já vem aberto e marcado.
  expect(screen.getByRole("button", { name: /#42/ }).getAttribute("aria-pressed")).toBe("true");
  await user.click(screen.getByRole("button", { name: "Aplicar filtros" }));
  await waitFor(() =>
    expect(f.listar).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ aba: "baixa", busca: "42" }),
    }),
  );
  f.listar.mockResolvedValue({ ...resposta, itens: [], total: 0 });
  await user.click(screen.getByRole("button", { name: /^Cancelados/ }));
  expect(await screen.findByText("Nenhum pedido em “Cancelados”.")).toBeTruthy();
});
it("mostra carregamento, falha recuperável e vazio", async () => {
  f.listar
    .mockRejectedValueOnce(Error("rede"))
    .mockResolvedValue({ ...resposta, itens: [], total: 0 });
  const user = montar();
  expect(screen.getByText("Carregando pedidos…")).toBeTruthy();
  expect(await screen.findByRole("alert")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
  expect(await screen.findByText("Nenhum pedido encontrado.")).toBeTruthy();
});
it("não consulta pedidos se a autorização do contexto falhar", async () => {
  f.contexto.mockRejectedValue(Error("Acesso negado"));
  montar();
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(f.listar).not.toHaveBeenCalled();
});

it("exibe o faturamento sem oferecer teste do Omie nos pedidos confirmados", async () => {
  f.contexto.mockResolvedValue({
    empresaId: empresa,
    usuarioId: usuario,
    papel: "administrador",
    disponivel: true,
  });
  f.listar.mockResolvedValue({ ...resposta, itens: [{ ...pedido, status: "confirmado" }] });
  montar();
  expect(await screen.findByRole("button", { name: "Faturar pedido 42" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Enviar pedido 42 ao Omie" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Testar no Omie" })).toBeNull();
});

it("mostra a etapa No Omie no pedido confirmado que já foi criado no Omie", async () => {
  f.contexto.mockResolvedValue({
    empresaId: empresa,
    usuarioId: usuario,
    papel: "administrador",
    disponivel: true,
  });
  f.noOmie.mockReturnValue({
    42: { numeroOmie: "1234", etapa: "Faturar", faturado: false, cancelado: false },
  });
  f.listar.mockResolvedValue({ ...resposta, itens: [{ ...pedido, status: "confirmado" }] });
  montar();
  expect(within(await detalheAberto()).getByText("No Omie · nº 1234")).toBeTruthy();
  expect(screen.queryByText("Confirmado", { selector: "span" })).toBeNull();
});

it("pedido cancelado no Omie continua como Confirmado", async () => {
  f.contexto.mockResolvedValue({
    empresaId: empresa,
    usuarioId: usuario,
    papel: "administrador",
    disponivel: true,
  });
  f.noOmie.mockReturnValue({
    42: { numeroOmie: "1234", etapa: "Faturar", faturado: false, cancelado: true },
  });
  f.listar.mockResolvedValue({ ...resposta, itens: [{ ...pedido, status: "confirmado" }] });
  montar();
  expect(await screen.findByRole("button", { name: "Faturar pedido 42" })).toBeTruthy();
  expect(screen.queryByText("No Omie · nº 1234")).toBeNull();
});
const arquivo = "30000000-0000-4000-8000-000000000001__comprovante-sintetico.pdf";
const boletoFreteAntecipado = {
  ...pedido,
  status: "confirmado",
  frete: 3000,
  recebimentos: [],
  documento: {
    ...pedido.documento,
    itens: [
      {
        id: "i1",
        codigo: "M001",
        nome: "Produto sintético",
        unidade: "Unidade",
        tipo: "misturinha",
        quantidade: 1,
        precoOriginal: 9345,
        precoNegociado: 9345,
        desconto: { modo: "percentual", valor: 0 },
        brinde: false,
        custoInterno: null,
        pesoG: 300,
      },
    ],
    fretePagador: "cliente",
    fretePagoAntecipado: true,
    pagamento: { ...pedido.documento.pagamento, forma: "boleto", diasBoleto: ["28"] },
  },
};

it("mostra pagamento, frete e comprovantes de cada pedido sem abrir o editor", async () => {
  montar();
  const tabela = within(await detalheAberto());
  expect(tabela.getByText("Não pago")).toBeTruthy();
  expect(tabela.getByText("Pix sem recebimento confirmado")).toBeTruthy();
  expect(tabela.getByText("Frete a definir")).toBeTruthy();
  expect(
    await tabela.findByRole("button", {
      name: "Comprovantes de pagamento do pedido 42: Sem comprovante",
    }),
  ).toBeTruthy();
  expect(f.comprovantes).toHaveBeenCalledTimes(1);
  expect(f.comprovantes).toHaveBeenCalledWith({ data: { pedidoIds: ["pedido-1"] } });
});

it("marca Pago e Pago em parte pelos recebimentos confirmados", async () => {
  const recebimento = { valor: 12345, usuarioId: usuario, confirmadoEm: "2026-11-20T12:00:00Z" };
  f.listar.mockResolvedValue({
    ...resposta,
    itens: [
      { ...pedido, recebimentos: [recebimento] },
      {
        ...boletoFreteAntecipado,
        id: "pedido-2",
        numero: 43,
        recebimentos: [{ ...recebimento, valor: 3000 }],
      },
    ],
  });
  const user = montar();
  expect(within(await detalheAberto()).getByText("Pago")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /#43/ }));
  const detalhe = within(await detalheAberto());
  expect(detalhe.getByRole("link", { name: "Abrir pedido 43" })).toBeTruthy();
  expect(detalhe.getByText("Pago em parte")).toBeTruthy();
  expect(detalhe.getByText("Frete pago antecipado (Pix)")).toBeTruthy();
});

it("aponta frete antecipado sem comprovante como pendência, sem tirar ações", async () => {
  f.contexto.mockResolvedValue({
    empresaId: empresa,
    usuarioId: usuario,
    papel: "administrador",
    disponivel: true,
  });
  f.listar.mockResolvedValue({ ...resposta, itens: [boletoFreteAntecipado] });
  montar();
  const tabela = within(await detalheAberto());
  expect(await tabela.findByText("Frete antecipado sem comprovante")).toBeTruthy();
  expect(tabela.getByText("Boleto · a vencer")).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Faturar pedido 42" }) as HTMLButtonElement).disabled,
  ).toBe(false);
});

it("conta os comprovantes e abre o arquivo pelo link assinado", async () => {
  f.listar.mockResolvedValue({ ...resposta, itens: [boletoFreteAntecipado] });
  const anexo = { arquivo, enviadoEm: "2026-11-21T12:00:00Z" };
  f.comprovantes.mockResolvedValue({ disponivel: true, porPedido: { "pedido-1": [anexo] } });
  f.listarAnexos.mockResolvedValue([anexo]);
  f.abrirAnexo.mockResolvedValue({ url: "https://exemplo.invalid/assinado" });
  const janela = { location: { href: "" }, close: vi.fn() };
  vi.spyOn(window, "open").mockReturnValue(janela as unknown as Window);
  const user = montar();
  await user.click(
    await screen.findByRole("button", {
      name: "Comprovantes de pagamento do pedido 42: 1 comprovante",
    }),
  );
  expect(screen.getByText("Frete pago antecipado (Pix)")).toBeTruthy();
  const dialogo = within(await screen.findByRole("dialog"));
  expect(dialogo.getByText("Comprovantes de pagamento · Pedido #42")).toBeTruthy();
  expect(await dialogo.findByText(/comprovante-sintetico.pdf/)).toBeTruthy();
  expect(dialogo.getByText("Anexar comprovante")).toBeTruthy();
  expect(dialogo.queryByRole("button", { name: /Remover/ })).toBeNull();
  await user.click(dialogo.getByRole("button", { name: "Ver" }));
  await waitFor(() => expect(janela.location.href).toBe("https://exemplo.invalid/assinado"));
  expect(f.abrirAnexo).toHaveBeenCalledWith({ data: { pedidoId: "pedido-1", arquivo } });
});

it("avisa quando o anexo de comprovantes ainda não foi ativado no banco", async () => {
  f.listar.mockResolvedValue({ ...resposta, itens: [boletoFreteAntecipado] });
  f.comprovantes.mockResolvedValue({ disponivel: false, porPedido: {} });
  montar();
  expect(await screen.findByText(/ainda não foi ativado no banco/)).toBeTruthy();
  expect(screen.getByText("Frete antecipado (Pix) declarado")).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Comprovantes de pagamento do pedido 42: Comprovantes" }),
  ).toBeTruthy();
});

it("abre o pedido para corrigir uma pendência que impede o faturamento", async () => {
  f.contexto.mockResolvedValue({
    empresaId: empresa,
    usuarioId: usuario,
    papel: "administrador",
    disponivel: true,
  });
  f.listar.mockResolvedValue({ ...resposta, itens: [{ ...pedido, status: "confirmado" }] });
  const user = montar();

  await user.click(await screen.findByRole("button", { name: "Faturar pedido 42" }));

  const dialogo = within(await screen.findByRole("dialog"));
  expect(dialogo.getByRole("alert").textContent).toContain("Confirme o recebimento PIX");
  expect(
    (dialogo.getByRole("button", { name: "Confirmar faturamento" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(dialogo.getByRole("link", { name: "Abrir pedido" }).getAttribute("href")).toBe(
    "/mimo/tira-pedido",
  );
  expect(f.alterar).not.toHaveBeenCalled();
});

it("registra o faturamento manual quando a consulta ao Omie está indisponível", async () => {
  f.contexto.mockResolvedValue({
    empresaId: empresa,
    usuarioId: usuario,
    papel: "administrativo",
    disponivel: true,
  });
  f.listar.mockResolvedValue({
    ...resposta,
    itens: [
      {
        ...boletoFreteAntecipado,
        documento: {
          ...boletoFreteAntecipado.documento,
          status: "confirmado",
          leadId: usuario,
          destinoCep: "96085440",
          endereco: "Endereço sintético",
          itens: [
            {
              ...boletoFreteAntecipado.documento.itens[0],
              codigo: "",
              brinde: true,
            },
          ],
        },
      },
    ],
  });
  f.alterar.mockResolvedValue({ salvo: true });
  const user = montar();

  await user.click(await screen.findByRole("button", { name: "Faturar pedido 42" }));
  const dialogo = within(await screen.findByRole("dialog"));
  fireEvent.change(dialogo.getByLabelText("Data de faturamento"), {
    target: { value: "2026-12-15" },
  });
  await user.click(dialogo.getByRole("button", { name: "Confirmar faturamento" }));

  expect(f.alterar).toHaveBeenCalledWith({
    data: {
      id: pedido.id,
      versao: pedido.versao,
      status: "faturado",
      motivo: null,
      faturadoEm: "2026-12-15",
    },
  });
  expect(await screen.findByText("Pedido #42 faturado.")).toBeTruthy();
});
it("exporta o Excel do pedido aberto; pedido sem itens não exporta", async () => {
  const criar = vi.fn((_: Blob) => "blob:excel");
  Object.assign(URL, { createObjectURL: criar, revokeObjectURL: vi.fn() });
  const baixar = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const itens = [itemDeProduto(CATALOGO[0]!, 2)];
  f.listar.mockResolvedValue({
    ...resposta,
    itens: [
      { ...pedido, documento: { ...pedido.documento, itens } },
      { ...pedido, id: "pedido-2", numero: 43 },
    ],
  });
  const u = montar();
  await u.click(await screen.findByRole("button", { name: "Exportar Excel do pedido 42" }));
  await waitFor(() => expect(baixar).toHaveBeenCalledOnce());
  expect(criar.mock.calls[0]![0].type).toContain("spreadsheetml");
  await u.click(screen.getByRole("button", { name: /#43/ }));
  expect(
    screen.getByRole("button", { name: "Exportar Excel do pedido 43" }).hasAttribute("disabled"),
  ).toBe(true);
  baixar.mockRestore();
});
