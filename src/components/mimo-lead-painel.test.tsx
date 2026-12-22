// @vitest-environment happy-dom
// Servidores simulados: nenhuma etapa, retorno ou lead real é gravado.
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PapelMimo } from "@/lib/mimo-acesso";
import type { MimoLead } from "@/lib/mimo-leads";
import { MimoLeadEditor } from "./mimo-lead-editor";
import { PainelLeadMimo } from "./mimo-lead-painel";

const api = vi.hoisted(() => ({
  abrir: vi.fn(),
  gravar: vi.fn(),
  followups: vi.fn(),
  agendar: vi.fn(),
}));
const aviso = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast: aviso }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
  }: {
    to: string;
    search: { lead: string };
    children: ReactNode;
  }) => <a href={`${to}?lead=${search.lead}`}>{children}</a>,
}));
vi.mock("@/lib/mimo-leads.functions", () => ({
  gravarLeadMimo: api.gravar,
  historicoLeadMimo: vi.fn(),
  verificarDuplicadosMimo: vi.fn(),
}));
vi.mock("@/lib/mimo-comercial.functions", () => ({
  abrirLeadComercialMimo: api.abrir,
  followupsMimo: api.followups,
  alterarFollowupMimo: api.agendar,
}));
vi.mock("@/lib/mimo-whatsapp.functions", () => ({
  mensagensLeadWhatsAppMimo: vi.fn(),
  enviarMensagemLeadMimo: vi.fn(),
}));
vi.mock("@/lib/mimo-campanhas-codigos.functions", () => ({
  listarCodigosCampanhaMimo: async () => ({ disponivel: false, codigos: [] }),
}));
vi.mock("./mimo-lead-contexto-comercial", () => ({ ContextoComercialLead: () => null }));
vi.mock("./mimo-lead-followups", () => ({ FollowupsLeadMimo: () => null }));
vi.mock("./mimo-revenda-fichas", () => ({ FichasRevenda: () => null }));

const usuario = "10000000-0000-4000-8000-000000000009";
const lead = {
  id: "10000000-0000-4000-8000-000000000001",
  empresa_id: "10000000-0000-4000-8000-000000000002",
  updated_at: "2026-11-20T12:00:00+00:00",
  nome_empresa: "Empório Fictício",
  nome_contato: "Cliente A",
  telefone: "5511900000001",
  perfil: "emporio",
  origem: "whatsapp",
  campanha_origem: "",
  anuncio_origem: "",
  entrada_em: "2026-11-01T12:00:00+00:00",
  etapa: "novo",
  qualificacao: "qualificado",
  responsavel_id: usuario,
  valor_pedido: null,
  conversao_em: null,
  motivo_perda: "",
  motivo_perda_codigo: null,
  observacoes: "Quer consultar o mix.",
  email: "",
  orcamento_estimado: null,
  prioridade_revisada: null,
  ultimo_contato_whatsapp_em: null,
  estado: "PR",
  ramo: "Empório",
} as unknown as MimoLead;

const onCadastro = vi.fn();
const onFollowups = vi.fn();
let client: QueryClient;

function montar(extra: Partial<MimoLead> = {}, papel: PapelMimo = "vendedor") {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PainelLeadMimo
        id="ficha"
        lead={{ ...lead, ...extra }}
        usuarioId={usuario}
        papel={papel}
        membros={{ [usuario]: "Vendas" }}
        onCadastro={onCadastro}
        onFicha={vi.fn()}
        onFollowups={onFollowups}
      />
    </QueryClientProvider>,
  );
}
const botao = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const marcada = () => screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent);

beforeEach(() => {
  api.abrir.mockResolvedValue(lead);
  api.gravar.mockResolvedValue({ id: lead.id });
  api.followups.mockResolvedValue({ disponivel: true, itens: [], historico: [] });
  api.agendar.mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  client?.clear();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it("etapa simples grava o lead completo sobre a versão atual, sem desfazer edição de outra pessoa", async () => {
  // A mensagem que chegou depois da lista mudou a versão; outra pessoa editou a observação.
  const atual = { ...lead, updated_at: "2026-11-20T12:05:00.123456+00:00", observacoes: "Editada" };
  api.abrir.mockResolvedValue(atual);
  montar();
  const revalidar = vi.spyOn(client, "invalidateQueries");
  let liberar!: () => void;
  api.gravar.mockImplementation(() => new Promise<void>((resolve) => (liberar = resolve)));
  fireEvent.click(botao("Em negociação"));
  await waitFor(() => expect(marcada()).toEqual(["Em negociação"]));
  expect(botao("Perdido").disabled).toBe(true);
  await waitFor(() => expect(liberar).toBeDefined());
  liberar();
  await waitFor(() => expect(revalidar).toHaveBeenCalled());
  const { empresa_id: _e, ultimo_contato_whatsapp_em: _u, ...campos } = atual;
  expect(api.gravar).toHaveBeenCalledExactlyOnceWith({
    data: { ...campos, etapa: "em_negociacao" },
  });
  expect(client.getQueryData(["mimo-lead-atendimento", usuario, lead.id])).toMatchObject({
    etapa: "em_negociacao",
  });
  expect(onCadastro).not.toHaveBeenCalled();
});

it.each(["Pedido fechado", "Perdido"])("%s abre o cadastro sem gravar", async (nome) => {
  montar();
  fireEvent.click(botao(nome));
  expect(marcada()).toEqual(["Novo"]);
  await waitFor(() => expect(onCadastro).toHaveBeenCalledTimes(1));
  expect(onCadastro).toHaveBeenCalledWith(lead, nome === "Perdido" ? "perdido" : "pedido_fechado");
  expect(api.gravar).not.toHaveBeenCalled();
});

it.each(["pedido_fechado", "perdido"])("sair de %s também passa pelo cadastro", async (etapa) => {
  const encerrado = { ...lead, etapa } as MimoLead;
  api.abrir.mockResolvedValue(encerrado);
  montar({ etapa });
  fireEvent.click(botao("Em negociação"));
  await waitFor(() => expect(onCadastro).toHaveBeenCalledWith(encerrado, "em_negociacao"));
  expect(api.gravar).not.toHaveBeenCalled();
});

it("o cadastro abre com a etapa escolhida, ainda sem gravar", async () => {
  client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MimoLeadEditor
        lead={lead}
        abaInicial="cadastro"
        etapaInicial="perdido"
        podeEditar
        usuarioId={usuario}
        vendedor
        membros={{ [usuario]: "Vendas" }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />
    </QueryClientProvider>,
  );
  expect(screen.getByRole("combobox", { name: "Etapa comercial" }).textContent).toBe("Perdido");
  expect(screen.getByRole("combobox", { name: "Motivo da perda *" })).toBeTruthy();
  // Sem motivo, o cadastro não grava.
  fireEvent.click(botao("Salvar lead"));
  expect(await screen.findByText("Escolha o motivo da perda.")).toBeTruthy();
  expect(api.gravar).not.toHaveBeenCalled();
});

it("erro ao gravar volta a etapa anterior e mostra a mensagem do servidor", async () => {
  let falhar!: (erro: Error) => void;
  api.gravar.mockImplementation(() => new Promise((_, reject) => (falhar = reject)));
  montar();
  fireEvent.click(botao("Contato realizado"));
  await waitFor(() => expect(marcada()).toEqual(["Contato realizado"]));
  await waitFor(() => expect(falhar).toBeDefined());
  falhar(new Error("O lead mudou durante a edição. Reabra antes de salvar."));
  await waitFor(() => expect(marcada()).toEqual(["Novo"]));
  expect(aviso.error.mock.calls).toEqual([
    ["Empório Fictício: O lead mudou durante a edição. Reabra antes de salvar.", expect.anything()],
  ]);
  expect(botao("Contato realizado").disabled).toBe(false);
});

it.each(["etapa", "retorno"])(
  "falha da %s ainda avisa se a pessoa já abriu outro lead",
  async (tipo) => {
    let falhar!: (erro: Error) => void;
    const lento = () => new Promise((_, reject) => (falhar = reject));
    api.gravar.mockImplementation(lento);
    api.agendar.mockImplementation(lento);
    montar();
    fireEvent.click(
      await screen.findByRole("button", { name: tipo === "etapa" ? "Em negociação" : "Amanhã" }),
    );
    await waitFor(() => expect(falhar).toBeDefined());
    cleanup();
    falhar(new Error("Sem conexão."));
    await waitFor(() =>
      expect(aviso.error).toHaveBeenCalledWith("Empório Fictício: Sem conexão.", expect.anything()),
    );
  },
);

it("não troca a etapa quando outra pessoa já mudou, e mantém a conversa aberta", async () => {
  api.abrir.mockResolvedValue({ ...lead, etapa: "perdido" });
  montar();
  fireEvent.click(botao("Contato realizado"));
  await waitFor(() => expect(aviso.error).toHaveBeenCalled());
  expect(aviso.error.mock.calls[0][0]).toContain("já mudou para Perdido");
  // Sem este registro, a lista filtrada tiraria o lead da tela, com o rascunho da mensagem.
  expect(client.getQueryData(["mimo-lead-atendimento", usuario, lead.id])).toMatchObject({
    etapa: "perdido",
  });
  expect(api.gravar).not.toHaveBeenCalled();
  expect(onCadastro).not.toHaveBeenCalled();
});

it("clique duplo grava uma vez, e a etapa atual não grava de novo", async () => {
  montar();
  fireEvent.click(botao("Novo"));
  expect(api.abrir).not.toHaveBeenCalled();
  const alvo = botao("Contato realizado");
  act(() => {
    alvo.click();
    alvo.click();
  });
  await waitFor(() => expect(api.gravar).toHaveBeenCalled());
  await waitFor(() => expect(alvo.disabled).toBe(false));
  expect(api.gravar).toHaveBeenCalledTimes(1);
});

it.each([
  ["Amanhã", "2026-12-23T12:00:00.000Z"],
  ["3 dias", "2026-12-25T12:00:00.000Z"],
  ["1 semana", "2026-12-29T12:00:00.000Z"],
])("retorno %s vai para as 9h de São Paulo, com observação e responsável", async (nome, prazo) => {
  // 22/12 às 22h30 em São Paulo; em UTC já é dia 23.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T01:30:00Z") });
  montar();
  const alvo = await screen.findByRole("button", { name: nome });
  act(() => {
    alvo.click();
    alvo.click();
  });
  await waitFor(() => expect(aviso.success).toHaveBeenCalledTimes(1));
  expect(api.agendar).toHaveBeenCalledExactlyOnceWith({
    data: {
      id: expect.any(String),
      lead_id: lead.id,
      versao: 0,
      operacao_id: expect.any(String),
      acao: "agendar",
      responsavel_id: usuario,
      prazo,
      observacao: "Retomar conversa no WhatsApp",
    },
  });
});

it("repetir o retorno depois de uma falha reenvia a mesma operação", async () => {
  api.agendar.mockRejectedValueOnce(new Error("Não foi possível salvar."));
  montar();
  fireEvent.click(await screen.findByRole("button", { name: "3 dias" }));
  await waitFor(() => expect(aviso.error).toHaveBeenCalled());
  await waitFor(() => expect(botao("3 dias").disabled).toBe(false));
  fireEvent.click(botao("3 dias"));
  await waitFor(() => expect(api.agendar).toHaveBeenCalledTimes(2));
  expect(api.agendar.mock.calls[1]).toEqual(api.agendar.mock.calls[0]);
});

it("não cria um segundo retorno se o agente ou um colega marcou um há pouco", async () => {
  montar();
  const alvo = await screen.findByRole("button", { name: "Amanhã" });
  api.followups.mockResolvedValue({
    disponivel: true,
    historico: [],
    itens: [{ id: "b", estado: "pendente", prazo: "2026-12-28T12:00:00Z" }],
  });
  fireEvent.click(alvo);
  expect(await screen.findByText(/Retorno marcado para 28\/12\/2026/)).toBeTruthy();
  expect(aviso.info).toHaveBeenCalledWith("Empório Fictício já tinha um retorno marcado.");
  expect(api.agendar).not.toHaveBeenCalled();
});

it("com retorno pendente mostra a data e leva a Follow-ups em vez de criar outro", async () => {
  api.followups.mockResolvedValue({
    disponivel: true,
    historico: [],
    itens: [
      { id: "a", estado: "concluido", prazo: "2026-12-01T12:00:00Z" },
      { id: "b", estado: "pendente", prazo: "2026-12-28T12:00:00Z" },
    ],
  });
  montar();
  expect(await screen.findByText(/Retorno marcado para 28\/12\/2026/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Amanhã" })).toBeNull();
  fireEvent.click(botao("Alterar em Follow-ups"));
  expect(onFollowups).toHaveBeenCalledTimes(1);
});

it("cargo sem permissão vê a ficha, mas não altera etapa nem retorno nem monta pedido", async () => {
  montar({}, "marketing");
  const amanha = await screen.findByRole<HTMLButtonElement>("button", { name: "Amanhã" });
  expect(amanha.disabled).toBe(true);
  const etapa = botao("Em negociação");
  expect(etapa.disabled).toBe(true);
  fireEvent.click(etapa);
  fireEvent.click(amanha);
  expect(api.abrir).not.toHaveBeenCalled();
  expect(api.agendar).not.toHaveBeenCalled();
  expect(screen.queryByRole("link", { name: "Montar pedido" })).toBeNull();
});

it("quem vende monta o pedido já com o lead e sempre vê o próximo passo", () => {
  montar();
  expect(screen.getByRole("link", { name: "Montar pedido" }).getAttribute("href")).toBe(
    `/mimo/tira-pedido?lead=${lead.id}`,
  );
  expect(screen.getByText("Fazer o primeiro contato.")).toBeTruthy();
  cleanup();
  montar({ perfil: "outro", qualificacao: "pendente" });
  expect(screen.getByText(/^Completar o cadastro\. Falta informar: .*qualificação/)).toBeTruthy();
});
