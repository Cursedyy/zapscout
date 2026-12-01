// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { contagemVazia } from "@/lib/mimo-prospeccao";
import { MimoProspeccaoAba } from "./mimo-prospeccao-aba";

const api = vi.hoisted(() => ({
  painel: vi.fn(),
  previa: vi.fn(),
  criar: vi.fn(),
  estado: vi.fn(),
  envios: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-prospeccao.functions", () => ({
  painelProspeccaoMimo: api.painel,
  previaProspeccaoMimo: api.previa,
  criarProspeccaoMimo: api.criar,
  estadoProspeccaoMimo: api.estado,
  enviosProspeccaoMimo: api.envios,
}));

const VINCULO = "11111111-1111-4111-8111-111111111111";
const painel = (extra: object = {}) => ({
  disponivel: true,
  remetentes: [
    {
      id: "ia",
      numero: "5511900000000",
      permitido: false,
      motivo: "É o número do agente de atendimento.",
    },
    { id: VINCULO, numero: "5511911111111", permitido: true, motivo: "" },
  ],
  naoAbordadas: 2681,
  opcoes: { redes: ["Rede Sintética"], grupos: [], ufs: ["RJ", "SP"] },
  campanhas: [],
  ...extra,
});
const previa = {
  unidades: 120,
  semCelular: 20,
  repetidos: 5,
  jaLeads: 3,
  jaAbordados: 2,
  naFila: 90,
  exemplos: [{ nome: "Bia Teste", unidade: "Unidade Alfa", telefone: "+5511 99•••-0001" }],
};

function montar() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MimoProspeccaoAba />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("cria a campanha pausada com o número separado, mostrando a prévia e o exemplo da mensagem", async () => {
  api.painel.mockResolvedValue(painel());
  api.previa.mockResolvedValue(previa);
  api.criar.mockResolvedValue({
    id: "c1",
    na_fila: 90,
    ja_sao_leads: 0,
    ja_abordados: 0,
    invalidos: 0,
  });
  const user = userEvent.setup();
  montar();
  const lista = await screen.findByLabelText("Prévia da campanha");
  expect(within(lista).getByText("90")).toBeTruthy();
  // Só o número que não é do agente aparece.
  const numero = screen.getByLabelText("Número de envio") as HTMLSelectElement;
  expect([...numero.options].map((o) => o.textContent)).toEqual(["+5511911111111"]);
  expect(screen.getByTestId("exemplo-mensagem").textContent).toMatch(/^Olá, Bia! .*Unidade Alfa/);
  expect(screen.getByText(/cerca de 3 dias úteis/)).toBeTruthy();

  await user.selectOptions(screen.getByLabelText("Estado (UF)"), "SP");
  await user.type(screen.getByLabelText("Nome da campanha"), "Franquias SP");
  await user.click(screen.getByRole("button", { name: /Criar campanha/ }));
  expect(await screen.findByText(/Campanha criada com 90 contatos na fila/)).toBeTruthy();
  expect(api.criar.mock.calls[0][0].data).toMatchObject({
    nome: "Franquias SP",
    vinculoId: VINCULO,
    limiteDiario: 40,
    filtros: { uf: "SP", rede: "", grupo: "", classe: "" },
  });
  expect(api.previa.mock.calls.at(-1)![0].data.uf).toBe("SP");
});

it("sem segundo número, explica como conectar e não deixa criar", async () => {
  api.painel.mockResolvedValue(
    painel({ remetentes: [{ id: "ia", numero: "5511900000000", permitido: false, motivo: "x" }] }),
  );
  api.previa.mockResolvedValue(previa);
  montar();
  expect(await screen.findByText(/Conecte um segundo número de WhatsApp/)).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: /Criar campanha/ }) as HTMLButtonElement).disabled,
  ).toBe(true);
});

it("inicia e pausa uma campanha, mostra contagem, aviso de pausa automática e os envios", async () => {
  const campanha = {
    id: "c1",
    nome: "Franquias SP",
    mensagem: "Olá! Somos a MiMo.",
    vinculo_id: VINCULO,
    limite_diario: 40,
    estado: "pausada",
    aviso: "Pausada sozinha: o WhatsApp do número de envio desconectou.",
    created_at: "2026-12-01T13:00:00Z",
    numero: "5511911111111",
    contagem: { ...contagemVazia(), pendente: 88, enviada: 2 },
  };
  api.painel.mockResolvedValue(painel({ campanhas: [campanha] }));
  api.previa.mockResolvedValue(previa);
  api.estado.mockResolvedValue({ estado: "ativa" });
  api.envios.mockResolvedValue([
    {
      id: "e1",
      nome: "Bia",
      unidade: "Unidade Alfa",
      telefone: "5511990000001",
      estado: "enviada",
      motivo: "",
      enviado_em: "2026-12-01T13:10:00Z",
    },
    {
      id: "e2",
      nome: "",
      unidade: "Unidade Beta",
      telefone: "5511990000002",
      estado: "pulada",
      motivo: "Já é lead no painel",
      enviado_em: null,
    },
  ]);
  const user = userEvent.setup();
  montar();
  const cartao = await screen.findByRole("article", { name: "Franquias SP" });
  expect(within(cartao).getByText(/desconectou/)).toBeTruthy();
  expect(within(cartao).getByText("Na fila").nextElementSibling?.textContent).toBe("88");
  await user.click(within(cartao).getByRole("button", { name: /Ver envios/ }));
  const tabela = await within(cartao).findByRole("table", { name: "Envios da campanha" });
  expect(within(tabela).getByText("Já é lead no painel")).toBeTruthy();
  await user.click(within(cartao).getByRole("button", { name: /Iniciar envio/ }));
  expect(await screen.findByText(/Envio iniciado/)).toBeTruthy();
  expect(api.estado.mock.calls[0][0]).toEqual({ data: { id: "c1", estado: "ativa" } });
});

it("avisa quando a migração ainda não foi aplicada", async () => {
  api.painel.mockResolvedValue({ disponivel: false });
  montar();
  expect(await screen.findByText(/Falta aplicar a migração 0073/)).toBeTruthy();
});
