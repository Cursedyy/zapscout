// @vitest-environment happy-dom
// Servidores simulados: nenhum pedido, proposta ou mensagem real é gravado ou enviado.
import { Suspense, type ComponentProps, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MimoLead } from "@/lib/mimo-leads";
import type { PedidoSalvo } from "@/lib/mimo-pedido";
import { MENSAGENS_ENVIO_MIMO } from "@/lib/mimo-whatsapp";
import { MimoLeadsPage } from "./mimo-leads-page";
import type { EditorPedido } from "./mimo-pedido-editor";
import { PedidoLeadDialogo } from "./mimo-pedido-lead-dialogo";

const api = vi.hoisted(() => ({
  contexto: vi.fn(),
  listar: vi.fn(),
  emitir: vi.fn(),
  enviar: vi.fn(),
  leads: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({ useSearch: () => ({}), Link: () => null }));
vi.mock("./mimo-leads-espera", () => ({ MimoLeadsEspera: () => null }));
vi.mock("./mimo-lead-editor", () => ({ Escolha: () => null, MimoLeadEditor: () => null }));
vi.mock("@/lib/mimo-leads.functions", () => ({
  contextoLeadsMimo: async () => ({ usuarioId: usuario, papel: "vendedor", membros: [] }),
  listarLeadsMimo: api.leads,
  gravarLeadMimo: vi.fn(),
}));
vi.mock("@/lib/mimo-comercial.functions", () => ({
  // Nunca responde: a conversa tem de seguir com o que o pop-up guardou.
  abrirLeadComercialMimo: () => new Promise(() => {}),
  followupsMimo: async () => ({ disponivel: true, itens: [], historico: [] }),
  alterarFollowupMimo: vi.fn(),
}));
vi.mock("@/lib/mimo-pedido.functions", () => ({
  carregarTiraMimo: api.contexto,
  listarPedidosMimo: api.listar,
  emitirPropostaMimo: api.emitir,
}));
vi.mock("@/lib/mimo-whatsapp.functions", () => ({
  enviarMensagemLeadMimo: api.enviar,
  mensagensLeadWhatsAppMimo: async () => ({ mais: false, mensagens: [] }),
}));
vi.mock("./mimo-pedido-editor", () => ({
  EditorPedido: (p: ComponentProps<typeof EditorPedido>) => (
    <div>
      <p>{p.atual ? `Pedido #${p.atual.numero} v${p.atual.versao}` : "Novo pedido"}</p>
      <p>{`${p.embutido ? "travado" : "livre"} em ${p.leadInicial?.id}`}</p>
      <p>{`clientes ${p.contexto.leads.map((l) => l.id).join(" ")}`}</p>
      <button onClick={() => p.onSaved({ id: pedido.id, novo: true })}>Salvar</button>
      <button onClick={() => p.onSaved()}>Mudar situação</button>
      {p.onEnviarNoChat && (
        <button onClick={() => void p.onEnviarNoChat?.({ id: pedido.id, novo: true })}>
          Enviar proposta no chat
        </button>
      )}
      <button
        onClick={() =>
          void p.onEnviarNoChat?.({ id: pedido.id, novo: false, versao: p.atual?.versao })
        }
      >
        Enviar sem salvar
      </button>
    </div>
  ),
}));

const usuario = "10000000-0000-4000-8000-000000000009";
const lead = {
  id: "10000000-0000-4000-8000-000000000001",
  nome_empresa: "Empório Fictício",
  nome_contato: "Cliente A",
  telefone: "5500000000001",
  etapa: "novo",
  qualificacao: "qualificado",
  perfil: "emporio",
  origem: "whatsapp",
  observacoes: "",
  responsavel_id: usuario,
} as MimoLead;
const pedido = {
  id: "20000000-0000-4000-8000-000000000001",
  numero: 321,
  versao: 1,
  lead_id: lead.id,
} as PedidoSalvo;
const pagina = (...itens: PedidoSalvo[]) => ({ disponivel: true, itens, total: itens.length });
const contexto = (papel: string) => ({ papel, leads: [{ id: "outro" }, { id: lead.id }] });

const onClose = vi.fn();
let client: QueryClient;

function montar(
  tela: ReactNode = <PedidoLeadDialogo lead={lead} usuarioId={usuario} onClose={onClose} />,
) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{tela}</QueryClientProvider>);
}
/** Clica em enviar e espera o editor voltar para a tela. */
async function enviar() {
  fireEvent.click(await screen.findByText("Enviar proposta no chat"));
  await screen.findByText("Enviar proposta no chat");
}
const envios = () => api.enviar.mock.calls.map(([{ data }]) => data);

beforeEach(() => {
  api.contexto.mockResolvedValue(contexto("vendedor"));
  api.listar.mockResolvedValue(pagina(pedido));
  api.emitir.mockResolvedValueOnce({ id: "proposta-1" }).mockResolvedValue({ id: "proposta-2" });
  api.enviar.mockResolvedValue({ estado: "enviada" });
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it("na tela de Leads abre por cima e a conversa continua quando o lead sai do filtro", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  api.leads.mockResolvedValue({ leads: [lead], total: 1 });
  montar(
    <Suspense fallback="rota carregando">
      <MimoLeadsPage />
    </Suspense>,
  );
  fireEvent.click(await screen.findByRole("button", { name: /Empório Fictício/ }));
  const mensagem = await screen.findByLabelText<HTMLTextAreaElement>("Sua mensagem");
  fireEvent.change(mensagem, { target: { value: "Rascunho" } });
  fireEvent.click(screen.getByRole("button", { name: "Montar pedido" }));
  expect(screen.queryByText("rota carregando")).toBeNull();
  expect(await screen.findByText(`travado em ${lead.id}`)).toBeTruthy();

  // Com a proposta emitida, o lead sai de "Qualificados sem proposta".
  api.leads.mockResolvedValue({ leads: [], total: 0 });
  await enviar();
  await waitFor(() => expect(screen.queryByText(/^0 leads/)).toBeTruthy());
  expect(screen.getByText("Pedido #321 v1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByLabelText("Sua mensagem")).toBe(mensagem);
  expect(mensagem.value).toBe("Rascunho");
});

it("abre com o nome do lead e o editor travado nele", async () => {
  montar();
  expect(screen.getByRole("dialog", { name: "Montar pedido · Empório Fictício" })).toBeTruthy();
  expect(await screen.findByText("Novo pedido")).toBeTruthy();
  expect(screen.getByText(`travado em ${lead.id}`)).toBeTruthy();
  expect(screen.getByText(`clientes ${lead.id} outro`)).toBeTruthy();
});

it("depois de salvar relê o pedido e segue aberto, com o lead guardado antes de atualizar a tela", async () => {
  montar();
  await screen.findByText("Novo pedido");
  const aoAtualizar: unknown[] = [];
  vi.spyOn(client, "invalidateQueries").mockImplementation(async () => {
    aoAtualizar.push(client.getQueryData(["mimo-lead-atendimento", usuario, lead.id]));
  });
  let responder!: (v: unknown) => void;
  api.listar.mockReturnValueOnce(new Promise((r) => (responder = r)));
  fireEvent.click(screen.getByText("Salvar"));
  expect(screen.getByText("Carregando o pedido salvo…")).toBeTruthy();
  expect(screen.queryByText("Novo pedido")).toBeNull();
  expect(aoAtualizar).toEqual([lead]);
  await act(async () => responder(pagina({ ...pedido, id: "outro", numero: 999 }, pedido)));
  expect(screen.getByText("Pedido #321 v1")).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();

  // Situação, crédito e recebimento avisam sem dizer o pedido: vale o que está aberto.
  api.listar.mockResolvedValue(pagina({ ...pedido, versao: 2 }));
  fireEvent.click(screen.getByText("Mudar situação"));
  expect(await screen.findByText("Pedido #321 v2")).toBeTruthy();
  expect(api.listar.mock.calls.map(([{ data }]) => data.busca)).toEqual(["", "321"]);
});

it("envia: emite a versão relida e manda a proposta na conversa do lead", async () => {
  api.listar.mockResolvedValue(pagina({ ...pedido, versao: 3 }));
  montar();
  const atualizar = vi.spyOn(client, "invalidateQueries");
  fireEvent.click(await screen.findByText("Enviar proposta no chat"));
  expect(screen.getByText("Salvando e enviando a proposta no chat…")).toBeTruthy();
  expect(
    await screen.findByText(
      "Proposta enviada no chat de Empório Fictício. Feche para ver a conversa.",
    ),
  ).toBeTruthy();
  expect(screen.getByText("Pedido #321 v3")).toBeTruthy();
  expect(api.emitir).toHaveBeenCalledExactlyOnceWith({ data: { id: pedido.id, versao: 3 } });
  expect(api.enviar).toHaveBeenCalledExactlyOnceWith({
    data: {
      leadId: lead.id,
      tipo: "proposta",
      propostaId: "proposta-1",
      solicitacao: expect.stringMatching(/^[0-9a-f-]{36}$/),
    },
  });
  // A proposta emitida só aparece na aba Proposta se a tela atualizar depois do envio.
  expect(atualizar.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
    api.enviar.mock.invocationCallOrder[0]!,
  );
  // Uma mudança salva depois tira o aviso: ele falava da versão anterior.
  fireEvent.click(screen.getByText("Salvar"));
  expect(screen.queryByText(/^Proposta enviada/)).toBeNull();
  await screen.findByText("Enviar proposta no chat");
});

it("pedido de outro cliente: não emite nem envia", async () => {
  api.listar.mockResolvedValue(pagina({ ...pedido, lead_id: "outro" }));
  montar();
  await enviar();
  expect(screen.getByRole("alert").textContent).toBe(
    "Este pedido é de outro cliente; a proposta não foi enviada.",
  );
  expect(api.emitir).not.toHaveBeenCalled();
  expect(api.enviar).not.toHaveBeenCalled();
});

it("sem salvar agora, só vai ao cliente a versão que estava na tela", async () => {
  montar();
  fireEvent.click(await screen.findByText("Salvar"));
  await screen.findByText("Pedido #321 v1");
  // Outra pessoa salvou o pedido com o pop-up aberto.
  api.listar.mockResolvedValue(pagina({ ...pedido, versao: 2 }));
  fireEvent.click(screen.getByText("Enviar sem salvar"));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Este pedido foi alterado por outra pessoa; a proposta não foi enviada. Confira a versão atual e envie de novo.",
  );
  expect(screen.getByText("Pedido #321 v2")).toBeTruthy();
  expect(api.emitir).not.toHaveBeenCalled();
  expect(api.enviar).not.toHaveBeenCalled();

  // Com a versão nova na tela, o envio segue.
  fireEvent.click(screen.getByText("Enviar sem salvar"));
  await screen.findByText(/^Proposta enviada/);
  expect(api.emitir).toHaveBeenCalledExactlyOnceWith({ data: { id: pedido.id, versao: 2 } });
});

it.each([
  ["incerta", async () => ({ estado: "incerta" }), MENSAGENS_ENVIO_MIMO.incerta],
  ["em andamento", async () => ({ estado: "em_andamento" }), MENSAGENS_ENVIO_MIMO.em_andamento],
  [
    "perdida na conexão",
    () => Promise.reject(new TypeError("Failed to fetch")),
    MENSAGENS_ENVIO_MIMO.erro,
  ],
])("resposta %s: outro clique pergunta pelo mesmo envio", async (_, resposta, texto) => {
  api.enviar.mockImplementationOnce(resposta);
  montar();
  await enviar();
  expect(screen.getByRole("alert").textContent).toBe(texto);
  await enviar();
  const [primeiro, segundo] = envios();
  expect(segundo).toEqual(primeiro);
  expect(api.emitir).toHaveBeenCalledTimes(1);
});

it.each(["falha", "envio_pendente", "proposta_indisponivel", "enviada"])(
  "resultado certo (%s): outro clique é um envio novo da mesma proposta",
  async (estado) => {
    api.enviar.mockResolvedValue({ estado });
    montar();
    await enviar();
    await enviar();
    const [primeiro, segundo] = envios();
    expect(segundo).toEqual({ ...primeiro, solicitacao: expect.any(String) });
    expect(segundo.solicitacao).not.toBe(primeiro.solicitacao);
    expect(api.emitir).toHaveBeenCalledTimes(1);
  },
);

it("pedido alterado: emite outra proposta em vez de repetir a antiga", async () => {
  api.enviar.mockResolvedValueOnce({ estado: "incerta" });
  montar();
  await enviar();
  api.listar.mockResolvedValue(pagina({ ...pedido, versao: 2 }));
  await enviar();
  const [primeiro, segundo] = envios();
  expect(api.emitir).toHaveBeenLastCalledWith({ data: { id: pedido.id, versao: 2 } });
  expect([primeiro.propostaId, segundo.propostaId]).toEqual(["proposta-1", "proposta-2"]);
  expect(segundo.solicitacao).not.toBe(primeiro.solicitacao);
});

it.each([
  ["Acesso negado.", "Só quem responde por este lead (ou a gestão) emite a proposta."],
  ["Salve e reabra o pedido antes de emitir.", "Salve e reabra o pedido antes de emitir."],
  ["<!doctype html><title>Error</title>", MENSAGENS_ENVIO_MIMO.erro],
  ["", MENSAGENS_ENVIO_MIMO.erro],
])("emissão recusada com %j: explica e não envia", async (erro, texto) => {
  api.emitir.mockReset().mockRejectedValue(new Error(erro));
  montar();
  await enviar();
  expect(screen.getByRole("alert").textContent).toBe(texto);
  expect(api.enviar).not.toHaveBeenCalled();
});

it.each([
  ["a leitura falha", () => Promise.reject(new Error("fora do ar"))],
  ["o pedido não vem na lista", async () => pagina()],
])("salvo, mas %s: não envia nem mostra editor vazio, e tentar de novo só relê", async (_, r) => {
  api.listar.mockImplementationOnce(r);
  montar();
  fireEvent.click(await screen.findByText("Enviar proposta no chat"));
  expect(
    await screen.findByText("O pedido foi salvo, mas não foi possível recarregá-lo."),
  ).toBeTruthy();
  expect(screen.getByText("A proposta não foi enviada.")).toBeTruthy();
  expect(screen.queryByText("Novo pedido")).toBeNull();
  fireEvent.click(screen.getByText("Tentar de novo"));
  expect(await screen.findByText("Pedido #321 v1")).toBeTruthy();
  expect(api.listar).toHaveBeenCalledTimes(2);
  expect(api.emitir).not.toHaveBeenCalled();
  expect(api.enviar).not.toHaveBeenCalled();
});

it.each([
  ["administrador", true],
  ["gestor", true],
  ["vendedor", true],
  ["administrativo", false],
])("%s pode enviar no chat: %s", async (papel, pode) => {
  api.contexto.mockResolvedValue(contexto(papel));
  montar();
  await screen.findByText("Novo pedido");
  expect(!!screen.queryByText("Enviar proposta no chat")).toBe(pode);
});

it("não fecha durante o envio nem com um clique fora; depois fecha", async () => {
  let responder!: (v: unknown) => void;
  api.enviar.mockReturnValue(new Promise((r) => (responder = r)));
  montar();
  fireEvent.click(await screen.findByText("Enviar proposta no chat"));
  await waitFor(() => expect(api.enviar).toHaveBeenCalled());
  const fechar = screen.getByRole("button", { name: "Close" });
  fireEvent.click(fechar);
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => responder({ estado: "falha" }));
  expect(screen.getByRole("alert").textContent).toBe(MENSAGENS_ENVIO_MIMO.falha);
  fireEvent.pointerDown(document.body);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(fechar);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("se o Tira-pedido não carrega, avisa dentro do pop-up", async () => {
  api.contexto.mockRejectedValue(new Error("fora do ar"));
  montar();
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Não foi possível abrir o Tira-pedido.",
  );
});
