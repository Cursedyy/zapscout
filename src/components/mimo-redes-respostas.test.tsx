// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { MimoRedesRespostas } from "./mimo-redes-respostas";

const api = vi.hoisted(() => ({
  painel: vi.fn(),
  configurar: vi.fn(),
  assumir: vi.fn(),
  autorizar: vi.fn(),
  responder: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-redes-agente.functions", () => ({
  painelRedesMimo: api.painel,
  configurarRedesMimo: api.configurar,
  assumirConversaRedesMimo: api.assumir,
  autorizarConversaRedesMimo: api.autorizar,
  responderConversaRedesMimo: api.responder,
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const conversa = (extra: object = {}) => ({
  id: "c1",
  loja: "Mundo Verde Água Verde",
  rede: "Mundo Verde",
  telefone: "5541999990001",
  estado: "equipe",
  motivo: "Indicou o contato de compras.",
  respostas: 1,
  contatoCompras: { nome: "Mirian", telefone: "5541999126763" },
  resumo: "",
  ultima: {
    direcao: "enviada",
    texto: "Agradeço! A equipe vai falar com a Mirian.",
    em: "2026-12-11T15:00:00Z",
  },
  atualizada: "2026-12-11T15:00:00Z",
  tipo: "pessoa",
  esperaDesde: "2026-12-11T15:00:00Z",
  ...extra,
});
const abrir = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MimoRedesRespostas />
    </QueryClientProvider>,
  );

it("mostra quem espera a equipe com o contato de compras e devolve ao agente", async () => {
  api.painel.mockResolvedValue({
    disponivel: true,
    ativo: true,
    podeConfigurar: true,
    conversas: [conversa()],
  });
  abrir();
  const item = await screen.findByRole("listitem", { name: "Mundo Verde Água Verde" });
  expect(within(item).getByText(/Mirian \(\+5541999126763\)/)).toBeTruthy();
  expect(within(item).getByText("Com a equipe")).toBeTruthy();
  expect(screen.getByText(/1 loja espera a equipe comercial/)).toBeTruthy();
  api.assumir.mockResolvedValue({});
  await userEvent.click(within(item).getByRole("button", { name: /Devolver ao agente/ }));
  expect(api.assumir).toHaveBeenCalledWith({ data: { id: "c1", para: "agente" } });
});

it("equipe assume uma conversa do agente; administrador desliga o agente", async () => {
  api.painel.mockResolvedValue({
    disponivel: true,
    ativo: true,
    podeConfigurar: true,
    conversas: [conversa({ estado: "agente", contatoCompras: null, esperaDesde: null })],
  });
  abrir();
  await userEvent.click(
    await screen.findByRole("button", { name: "Assumir conversa de Mundo Verde Água Verde" }),
  );
  expect(api.assumir).toHaveBeenCalledWith({ data: { id: "c1", para: "equipe" } });
  await userEvent.click(screen.getByRole("button", { name: "Desligar" }));
  expect(api.configurar).toHaveBeenCalledWith({ data: { ativo: false } });
});

it("gestor não liga nem desliga; sem migração mostra o aviso", async () => {
  api.painel.mockResolvedValue({
    disponivel: true,
    ativo: true,
    podeConfigurar: false,
    conversas: [],
  });
  abrir();
  expect(await screen.findByText("Nenhuma loja respondeu ainda.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Desligar" })).toBeNull();
  cleanup();
  api.painel.mockResolvedValue({
    disponivel: false,
    motivo: "O agente das redes ainda não foi ativado no banco (migração 0094).",
  });
  abrir();
  expect(await screen.findByText(/migração 0094/)).toBeTruthy();
});

it("responde a loja pelo chip e mostra o erro quando o chip está desconectado", async () => {
  api.painel.mockResolvedValue({
    disponivel: true,
    ativo: true,
    podeConfigurar: false,
    conversas: [conversa()],
  });
  abrir();
  await userEvent.click(
    await screen.findByRole("button", { name: "Responder Mundo Verde Água Verde pelo chip" }),
  );
  await userEvent.type(
    screen.getByRole("textbox", { name: "Mensagem para Mundo Verde Água Verde" }),
    "  Desculpe a confusão!  ",
  );
  api.responder.mockRejectedValueOnce(Error("O chip desta conversa não está conectado."));
  await userEvent.click(screen.getByRole("button", { name: "Enviar pelo chip" }));
  expect(await screen.findByText("O chip desta conversa não está conectado.")).toBeTruthy();
  api.responder.mockResolvedValueOnce({ id: "c1", enviada: true });
  await userEvent.click(screen.getByRole("button", { name: "Enviar pelo chip" }));
  expect(api.responder).toHaveBeenLastCalledWith({
    data: { id: "c1", texto: "Desculpe a confusão!", para: "loja" },
  });
  expect(await screen.findByText("Mensagem enviada pelo chip.")).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("chama o contato de compras indicado pelo chip", async () => {
  api.painel.mockResolvedValue({
    disponivel: true,
    ativo: true,
    podeConfigurar: true,
    conversas: [conversa()],
  });
  abrir();
  await userEvent.click(await screen.findByRole("button", { name: "Chamar Mirian pelo chip" }));
  const caixa = screen.getByRole("textbox", {
    name: "Mensagem para Mirian",
  }) as HTMLTextAreaElement;
  // Já vem com a mensagem padrão (sem preço); a equipe pode ajustar antes de enviar.
  expect(caixa.value).toMatch(/^Olá, Mirian! Tudo bem\?.*Mundo Verde Água Verde.*catálogo\?$/);
  api.responder.mockResolvedValueOnce({ id: "c1", enviada: true });
  await userEvent.click(screen.getByRole("button", { name: "Enviar pelo chip" }));
  expect(api.responder).toHaveBeenCalledWith({
    data: { id: "c1", texto: caixa.value, para: "compras" },
  });
  expect(await screen.findByText("Mensagem enviada pelo chip.")).toBeTruthy();
});

it("quem espera há mais tempo vem primeiro; a equipe marca quem autorizou", async () => {
  api.painel.mockResolvedValue({
    disponivel: true,
    ativo: true,
    podeConfigurar: true,
    podeAutorizar: true,
    conversas: [
      conversa({ id: "c2", loja: "Respondida", esperaDesde: null, tipo: "automatica" }),
      conversa({ id: "c3", loja: "Recente", esperaDesde: new Date().toISOString() }),
      conversa({ loja: "Antiga" }),
    ],
  });
  abrir();
  await screen.findByText(/2 lojas esperam a equipe comercial, a mais antiga há \d+ dias/);
  const nomes = screen.getAllByRole("listitem").map((x) => x.getAttribute("aria-label"));
  expect(nomes).toEqual(["Antiga", "Recente", "Respondida"]);
  expect(screen.getByText("Esperando há 0 min")).toBeTruthy();
  expect(screen.getByText("Só resposta automática")).toBeTruthy();
  api.autorizar.mockResolvedValue({});
  await userEvent.click(
    screen.getByRole("button", { name: "Marcar que autorizou receber: Respondida" }),
  );
  expect(api.autorizar).toHaveBeenCalledWith({ data: { id: "c2", autorizou: true } });
});

it("sem contato de compras não mostra o botão de chamar", async () => {
  api.painel.mockResolvedValue({
    disponivel: true,
    ativo: true,
    podeConfigurar: true,
    conversas: [conversa({ contatoCompras: null })],
  });
  abrir();
  await screen.findByRole("button", { name: /Responder .* pelo chip/ });
  expect(screen.queryByRole("button", { name: /^Chamar / })).toBeNull();
});
