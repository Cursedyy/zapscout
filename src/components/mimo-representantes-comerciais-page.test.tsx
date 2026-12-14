// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { calcularDesempenho } from "@/lib/mimo-representantes-comerciais";
import type { SubregiaoRep, UnidadeSubregiao } from "@/lib/mimo-representantes-subregioes";
import { calcularDesempenhoOmie, normalizarNotasOmie } from "@/lib/mimo-representantes-omie";
import { MimoRepresentantesComerciaisPage } from "./mimo-representantes-comerciais-page";

const api = vi.hoisted(() => ({
  carregar: vi.fn(),
  desempenho: vi.fn(),
  omie: vi.fn(),
  salvar: vi.fn(),
  importar: vi.fn(),
  atribuir: vi.fn(),
  historico: vi.fn(),
  comissoesOmie: vi.fn(),
  lancamentos: vi.fn(),
  salvarNf: vi.fn(),
  vincular: vi.fn(),
  salvarSub: vi.fn(),
  excluirSub: vi.fn(),
  zona: vi.fn(),
  modeloSp: vi.fn(),
}));
vi.mock("@/lib/mimo-representantes-comerciais.functions", () => ({
  carregarRepresentantesComerciais: api.carregar,
  desempenhoRepresentantesComerciais: api.desempenho,
  faturamentoOmieRepresentantesComerciais: api.omie,
  salvarRepresentanteComercial: api.salvar,
  importarRepresentantesComerciais: api.importar,
  atribuirClienteRepresentante: api.atribuir,
  historicoRepresentantesComerciais: api.historico,
  comissoesNfOmieRepresentantes: api.comissoesOmie,
  lancamentosComissoesNf: api.lancamentos,
  salvarLancamentoComissaoNf: api.salvarNf,
  vincularVendedorOmie: api.vincular,
  salvarSubregiaoRepresentantes: api.salvarSub,
  excluirSubregiaoRepresentantes: api.excluirSub,
  definirSubregiaoUnidade: api.zona,
  carregarModeloSubregioesSp: api.modeloSp,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

// Base sintética.
const R1 = "10000000-0000-4000-8000-0000000000a1",
  R2 = "10000000-0000-4000-8000-0000000000a2",
  U1 = "30000000-0000-4000-8000-000000000001",
  U2 = "30000000-0000-4000-8000-000000000002";
const rep = (id: string, nome: string, comissao_bps: number) => ({
  id,
  empresa_id: "e",
  nome,
  chave: nome.toLowerCase(),
  ativo: true,
  comissao_bps,
  telefone: "",
  email: "",
  observacoes: "",
  versao: 1,
  criado_por: "u",
  atualizado_por: "u",
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
});
const ter = (uf: string, representante_id: string, principal: boolean) => ({
  empresa_id: "e",
  uf,
  representante_id,
  principal,
  regiao: "Sul",
  estado: "",
  updated_at: "",
});
const base = {
  representantes: [rep(R1, "Rep Sintético Um", 500), rep(R2, "Rep Sintético Dois", 350)],
  territorios: [ter("PR", R1, true), ter("PR", R2, false)],
  clientes: [],
  unidades: [
    { id: U1, nome: "Loja Alfa", cidade: "Curitiba", uf: "PR" },
    { id: U2, nome: "Loja Sem UF", cidade: "", uf: "" },
  ],
  subregioes: [] as SubregiaoRep[],
  unidadesSubregiao: [] as UnidadeSubregiao[],
  subregioesDisponivel: true,
};

/** Resultado do Omie calculado com as mesmas funções do servidor sobre notas sintéticas. */
function resultadoOmie(periodo: { de: string; ate: string }) {
  const r = normalizarNotasOmie(
    [
      {
        compl: { nIdNF: 1 },
        ide: {
          nNF: "10",
          serie: "1",
          dEmi: "02/11/2026",
          tpNF: "1",
          finNFe: "1",
          dCan: "",
          cDeneg: "N",
        },
        nfDestInt: { nCodCli: 77, cnpj_cpf: "" },
        total: { ICMSTot: { vNF: 2000 } },
      },
      {
        compl: { nIdNF: 2 },
        ide: {
          nNF: "11",
          serie: "1",
          dEmi: "03/11/2026",
          tpNF: "1",
          finNFe: "1",
          dCan: "04/11/2026",
        },
        nfDestInt: { nCodCli: 77, cnpj_cpf: "" },
        total: { ICMSTot: { vNF: 999 } },
      },
    ],
    { de: "2026-11-01", ate: "2026-11-30" },
  );
  return {
    ...calcularDesempenhoOmie({
      ...base,
      unidadesManuais: [],
      notas: r.notas,
      clientesOmie: new Map([[77, { codigo: 77, uf: "PR", documento: "" }]]),
    }),
    periodo,
    geradoEm: "2026-11-27T12:00:00.000Z",
    notasLidas: 2,
    notasConsideradas: r.notas.length,
    invalidas: 0,
    duplicadas: 0,
    excluidas: r.excluidas,
    clientesOmie: { consultados: 1, naoConsultados: 0 },
    avisos: ["Aviso sintético do Omie."],
  };
}

function montar(b: typeof base = base) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.carregar.mockResolvedValue(b);
  api.omie.mockImplementation(({ data }) =>
    Promise.resolve({ disponivel: true, resultado: resultadoOmie(data) }),
  );
  api.desempenho.mockImplementation(({ data }) =>
    Promise.resolve({
      periodo: data,
      ...calcularDesempenho({
        ...base,
        negociacoes: [{ unidade_id: U1, lead_id: "L1" }],
        pedidos: [
          { id: "p1", lead_id: "L1", status: "faturado", total: 123_456, faturado_em: data.de },
        ],
      }),
    }),
  );
  render(
    <QueryClientProvider client={qc}>
      <MimoRepresentantesComerciaisPage />
    </QueryClientProvider>,
  );
}

it("usa o Omie como fonte padrão: notas, comissão, exclusões e avisos", async () => {
  montar();
  const tabela = await screen.findByRole("table", { name: "Desempenho por representante" });
  const linha = within(tabela).getByText("Rep Sintético Um").closest("tr")!;
  expect(linha.textContent).toMatch(/2\.000,00/);
  expect(linha.textContent).toMatch(/100,00/); // 2.000,00 × 5%
  expect(within(tabela).getByRole("columnheader", { name: "Notas" })).toBeTruthy();
  // Faturamento x Cliente: o cliente da nota aparece amarrado ao representante da UF.
  const clientes = screen.getByRole("table", { name: "Faturamento por cliente" });
  const cliente = within(clientes).getByText("Cliente 77").closest("tr")!;
  expect(cliente.textContent).toMatch(/Rep Sintético Um/);
  expect(cliente.textContent).toMatch(/Representante principal da UF/);
  expect(cliente.textContent).toMatch(/2\.000,00/);
  expect(screen.getByRole("button", { name: "Exportar clientes (CSV)" })).toBeTruthy();
  expect(screen.getByText(/Canceladas 1/)).toBeTruthy();
  expect(screen.getByText("Aviso sintético do Omie.")).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Omie (notas fiscais)" }).getAttribute("aria-pressed"),
  ).toBe("true");
  expect(api.omie).toHaveBeenCalledTimes(1);
  expect(api.desempenho).not.toHaveBeenCalled();
});

it("mostra mensagem honesta quando o Omie está indisponível, sem números", async () => {
  montar();
  api.omie.mockResolvedValue({
    disponivel: false,
    mensagem: "Integração Omie indisponível: teste.",
  });
  expect(await screen.findByText("Integração Omie indisponível: teste.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByText(/R\$/)).toBeNull();
});

it("mostra o erro do Omie (ex.: limite de notas) sem tabela", async () => {
  montar();
  api.omie.mockRejectedValue(Error("O Omie tem 6.000 notas fiscais de saída no período."));
  expect(await screen.findByText(/6\.000 notas fiscais/)).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});

it("consulta o Omie de novo só ao clicar em Consultar", async () => {
  const user = userEvent.setup();
  montar();
  await screen.findByRole("table", { name: "Desempenho por representante" });
  const de = screen.getByLabelText("Data inicial");
  await user.clear(de);
  await user.type(de, "2026-10-01");
  expect(api.omie).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Consultar" }));
  await waitFor(() =>
    expect(api.omie).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ de: "2026-10-01" }),
    }),
  );
});

it("alterna para os pedidos do painel: faturamento, comissão e Sem representante", async () => {
  const user = userEvent.setup();
  montar();
  await screen.findByRole("table", { name: "Desempenho por representante" });
  await user.click(screen.getByRole("button", { name: "Pedidos do painel" }));
  await screen.findByRole("columnheader", { name: "Pedidos" });
  const tabela = await screen.findByRole("table", { name: "Desempenho por representante" });
  const linha = within(tabela).getByText("Rep Sintético Um").closest("tr")!;
  expect(linha.textContent).toContain("5%");
  expect(linha.textContent).toMatch(/1\.234,56/);
  expect(linha.textContent).toMatch(/61,73/); // 1.234,56 × 5% = 61,728 → 61,73
  const sem = within(tabela).getByText("Sem representante").closest("tr")!;
  expect(sem.textContent).toContain("1"); // Loja Sem UF
  expect(api.desempenho).toHaveBeenCalledWith({
    data: expect.objectContaining({ de: expect.any(String) }),
  });
});

it("importa planilha colada após a pré-visualização", async () => {
  const user = userEvent.setup();
  montar();
  api.importar.mockResolvedValue({ criados: 1, atualizados: 0, inalterados: 0, territorios: 1 });
  await user.click(await screen.findByRole("tab", { name: "Importar planilha" }));
  await user.click(screen.getByLabelText(/cole as linhas/i));
  await user.paste(
    "REGIÃO\tESTADO\tUF\tREPRESENTANTE(S)\tCOMISSÕES %\tCONTAR UF\nSul\tParaná\tPR\tRep Novo\t0,035\t1",
  );
  await user.click(screen.getByRole("button", { name: "Pré-visualizar" }));
  expect(await screen.findByText("Rep Novo")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /Importar 1 representantes/ }));
  await waitFor(() =>
    expect(api.importar).toHaveBeenCalledWith({
      data: {
        representantes: [{ nome: "Rep Novo", comissao_bps: 350 }],
        territorios: [
          { uf: "PR", nome: "Rep Novo", principal: true, regiao: "Sul", estado: "Paraná" },
        ],
      },
    }),
  );
});

it("bloqueia importação com erros", async () => {
  const user = userEvent.setup();
  montar();
  await user.click(await screen.findByRole("tab", { name: "Importar planilha" }));
  await user.click(screen.getByLabelText(/cole as linhas/i));
  await user.paste("UF\tREPRESENTANTE\tCOMISSAO\nPR\tRep A\t0,035\nPR\tRep B\t0,05");
  await user.click(screen.getByRole("button", { name: "Pré-visualizar" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/CONTAR UF/);
  expect((screen.getByRole("button", { name: /^Importar/ }) as HTMLButtonElement).disabled).toBe(
    true,
  );
});

it("atribui cliente manualmente com motivo", async () => {
  const user = userEvent.setup();
  montar();
  api.atribuir.mockResolvedValue({});
  await user.click(await screen.findByRole("tab", { name: "Clientes" }));
  const linha = (await screen.findByText("Loja Alfa")).closest("tr")!;
  expect(linha.textContent).toMatch(/Rep Sintético Um\s*\(pela UF\)/);
  // Só aparecem clientes amarrados a representante.
  expect(screen.queryByText("Loja Sem UF")).toBeNull();
  expect(screen.getByText(/1 da carteira sem representante/)).toBeTruthy();
  await user.click(within(linha).getByRole("button", { name: "Alterar" }));
  const dialog = await screen.findByRole("dialog");
  await user.selectOptions(within(dialog).getByRole("combobox"), R2);
  await user.type(within(dialog).getByRole("textbox"), "Atende a rede inteira");
  await user.click(within(dialog).getByRole("button", { name: "Salvar" }));
  await waitFor(() =>
    expect(api.atribuir).toHaveBeenCalledWith({
      data: { unidade_id: U1, representante_id: R2, motivo: "Atende a rede inteira", versao: null },
    }),
  );
});

it("Clientes: vincula cliente sem representante buscando na carteira", async () => {
  const user = userEvent.setup();
  montar();
  api.atribuir.mockResolvedValue({});
  await user.click(await screen.findByRole("tab", { name: "Clientes" }));
  await user.click(await screen.findByRole("button", { name: "Vincular cliente" }));
  const busca = await screen.findByRole("dialog");
  await user.type(within(busca).getByLabelText("Buscar na carteira"), "sem uf");
  await user.click(within(busca).getByRole("button", { name: /Loja Sem UF/ }));
  const dialog = await screen.findByRole("dialog", { name: /Representante de Loja Sem UF/ });
  await user.selectOptions(within(dialog).getByRole("combobox"), R1);
  await user.type(within(dialog).getByRole("textbox"), "Cliente atendido pelo Um");
  await user.click(within(dialog).getByRole("button", { name: "Salvar" }));
  await waitFor(() =>
    expect(api.atribuir).toHaveBeenCalledWith({
      data: {
        unidade_id: U2,
        representante_id: R1,
        motivo: "Cliente atendido pelo Um",
        versao: null,
      },
    }),
  );
});

it("Clientes: filtra por representante", async () => {
  const user = userEvent.setup();
  montar({
    ...base,
    clientes: [
      {
        empresa_id: "e",
        unidade_id: U2,
        representante_id: R2,
        motivo: "manual",
        versao: 1,
        atualizado_por: "u",
        updated_at: "",
      },
    ],
  } as unknown as typeof base);
  await user.click(await screen.findByRole("tab", { name: "Clientes" }));
  expect(await screen.findByText("Loja Sem UF")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Filtrar por representante"), R1);
  expect(screen.queryByText("Loja Sem UF")).toBeNull();
  expect(screen.getByText("Loja Alfa")).toBeTruthy();
});

it("cadastra representante com comissão em percentual e território", async () => {
  const user = userEvent.setup();
  montar();
  api.salvar.mockResolvedValue({});
  await user.click(await screen.findByRole("tab", { name: "Representantes" }));
  await user.click(screen.getByRole("button", { name: "Novo representante" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Nome"), "Rep Sintético Três");
  await user.type(within(dialog).getByLabelText("Comissão (%)"), "4,25");
  await user.selectOptions(within(dialog).getByLabelText("Território SP"), "principal");
  await user.selectOptions(within(dialog).getByLabelText("Território PR"), "secundario");
  await user.click(within(dialog).getByRole("button", { name: "Salvar" }));
  await waitFor(() =>
    expect(api.salvar).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id: null,
        nome: "Rep Sintético Três",
        comissao_bps: 425,
        territorios: expect.arrayContaining([
          { uf: "SP", principal: true },
          { uf: "PR", principal: false },
        ]),
      }),
    }),
  );
});

// ------------------------------------------------------------------ clientes e comissões (por NF)

const VEND = 77,
  VEND_INTERNO = 99;
/** Dados do Omie já normalizados (sintéticos); vencimentos longe de hoje para o status ser estável. */
function dadosComissoes(periodo: { de: string; ate: string }) {
  const nota = (id: number, razao: string, produtos: number, pedido: number) => ({
    id,
    numero: String(300 + id),
    emissao: "2020-08-04",
    saida: "2020-08-04",
    cliente: 500 + id,
    documento: "11222333000181",
    razao,
    chave: `CH${id}`,
    pedido,
    produtos,
  });
  return {
    periodo,
    geradoEm: "2026-12-09T12:00:00.000Z",
    notas: [
      nota(1, "Mercado Alfa Ltda", 4_645_440, 9001),
      nota(2, "Mercado Beta Ltda", 100_000, 9002),
      nota(3, "Cliente Televendas", 50_000, 9003),
    ],
    pedidos: [
      { id: 9001, vendedor: VEND, etapa: "60", devolvido: false },
      { id: 9002, vendedor: VEND, etapa: "60", devolvido: true },
      { id: 9003, vendedor: VEND_INTERNO, etapa: "60", devolvido: false },
    ],
    titulos: [
      {
        id: 1,
        chave: "CH1",
        pedido: 9001,
        nf: "301",
        vencimento: "2020-11-02",
        valor: 1,
        situacao: "recebido",
      },
      {
        id: 2,
        chave: "CH2",
        pedido: 9002,
        nf: "302",
        vencimento: "2099-01-05",
        valor: 1,
        situacao: "aberto",
      },
    ],
    vendedores: [
      { codigo: VEND, nome: "VENDEDOR SINTÉTICO NO OMIE" },
      { codigo: VEND_INTERNO, nome: "TELEVENDAS INTERNO" },
    ],
    avisos: [],
  };
}
const lancamentosHabilitados = {
  habilitado: true,
  vinculos: [
    { omie_vendedor: VEND, representante_id: R1, nome_omie: "VENDEDOR SINTÉTICO NO OMIE" },
  ],
  lancamentos: [
    {
      omie_nf: 1,
      numero_nf: "301",
      data_carregamento: "2020-08-05",
      data_entrega: "2020-08-07",
      devolucao_centavos: null,
      recebimento_confirmado: false,
      comissao_paga_em: null,
      observacao: "",
      versao: 3,
    },
  ],
};

async function abrirComissoes(lancamentos: unknown = lancamentosHabilitados) {
  const user = userEvent.setup();
  montar();
  api.comissoesOmie.mockImplementation(({ data }) =>
    Promise.resolve({ disponivel: true, dados: dadosComissoes(data) }),
  );
  api.lancamentos.mockResolvedValue(lancamentos);
  await screen.findByRole("table", { name: "Desempenho por representante" });
  await user.click(screen.getByRole("tab", { name: "Clientes e comissões" }));
  const tabela = await screen.findByRole("table", { name: "Comissões por nota fiscal" });
  await within(tabela).findByText("Mercado Alfa Ltda");
  return { user, tabela };
}

it("Clientes e comissões: uma linha por NF do representante, no modelo da planilha", async () => {
  const { tabela } = await abrirComissoes();
  expect(api.comissoesOmie).toHaveBeenCalledTimes(1);
  const cab = [...tabela.querySelectorAll("thead th")].map((th) => th.textContent);
  expect(cab).toEqual(
    expect.arrayContaining([
      "Representante",
      "Data faturamento",
      "Data carregamento",
      "Nº NF",
      "Cliente",
      "Valor TT produtos",
      "Prazo",
      "Vencimento",
      "Devolução",
      "% Comissão",
      "Comissão",
      "Data pgto comissão",
      "Status comissão",
      "Data entrega",
      "Status entrega",
    ]),
  );
  const alfa = within(tabela).getByText("Mercado Alfa Ltda").closest("tr")!;
  expect(alfa.textContent).toContain("Rep Sintético Um");
  expect(alfa.textContent).toContain("04/08/2020");
  expect(alfa.textContent).toContain("05/08/2020");
  expect(alfa.textContent).toContain("301");
  expect(alfa.textContent).toMatch(/46\.454,40/);
  expect(alfa.textContent).toContain("90");
  expect(alfa.textContent).toContain("02/11/2020");
  expect(alfa.textContent).toContain("5%");
  expect(alfa.textContent).toMatch(/2\.322,72/);
  expect(alfa.textContent).toContain("10/12/2020");
  expect(alfa.textContent).toContain("A pagar");
  expect(alfa.textContent).toContain("07/08/2020");
  expect(alfa.textContent).toContain("Concluída");
  const beta = within(tabela).getByText("Mercado Beta Ltda").closest("tr")!;
  expect(beta.textContent).toContain("Programada");
  expect(beta.textContent).toContain("Sim (informar valor)");
  expect(beta.textContent).toContain("saída da NF");
  // Vendedor interno sem vínculo: fora da tabela, listado no quadro de vendedores.
  expect(within(tabela).queryByText("Cliente Televendas")).toBeNull();
  expect(screen.getByText("1 com NF sem vínculo")).toBeTruthy();
  expect(tabela.querySelector("tfoot")!.textContent).toMatch(/2 NF/);
  // Filtro por status.
  const user = userEvent.setup();
  await user.selectOptions(screen.getByLabelText("Filtrar por status da comissão"), "programada");
  expect(within(tabela).queryByText("Mercado Alfa Ltda")).toBeNull();
  expect(within(tabela).getByText("Mercado Beta Ltda")).toBeTruthy();
});

it("Clientes e comissões: filtra pelo vencimento e pela data de pagamento da comissão", async () => {
  const { user, tabela } = await abrirComissoes();
  await user.type(screen.getByLabelText("Vencimento até"), "2020-12-31");
  expect(within(tabela).getByText("Mercado Alfa Ltda")).toBeTruthy();
  expect(within(tabela).queryByText("Mercado Beta Ltda")).toBeNull();
  expect(tabela.querySelector("tfoot")!.textContent).toMatch(/Total do filtro: 1 NF/);
  await user.click(screen.getByRole("button", { name: "Limpar filtros" }));
  expect(within(tabela).getByText("Mercado Beta Ltda")).toBeTruthy();
  const pagto = screen.getByLabelText("Filtrar por data de pagamento da comissão");
  expect([...pagto.querySelectorAll("option")].map((o) => o.textContent)).toEqual([
    "Todas",
    "10/12/2020",
    "10/02/2099",
  ]);
  await user.selectOptions(pagto, "2099-02-10");
  expect(within(tabela).queryByText("Mercado Alfa Ltda")).toBeNull();
  expect(within(tabela).getByText("Mercado Beta Ltda")).toBeTruthy();
});

it("Clientes e comissões: lança entrega e devolução da NF com a versão atual", async () => {
  const { user, tabela } = await abrirComissoes();
  api.salvarNf.mockResolvedValue({});
  const alfa = within(tabela).getByText("Mercado Alfa Ltda").closest("tr")!;
  await user.click(within(alfa).getByRole("button", { name: "Lançar" }));
  const dialog = await screen.findByRole("dialog");
  const devol = within(dialog).getByLabelText("Valor devolvido (R$)");
  await user.type(devol, "1.234,56");
  // Recebido no Omie: a confirmação manual fica travada.
  const recebido = within(dialog).getByLabelText("Valor total recebido (baixado no Omie)");
  expect((recebido as HTMLInputElement).disabled).toBe(true);
  await user.click(within(dialog).getByRole("button", { name: "Salvar" }));
  await waitFor(() =>
    expect(api.salvarNf).toHaveBeenCalledWith({
      data: {
        omie_nf: 1,
        numero_nf: "301",
        versao: 3,
        data_carregamento: "2020-08-05",
        data_entrega: "2020-08-07",
        devolucao_centavos: 123_456,
        recebimento_confirmado: false,
        comissao_paga_em: null,
        observacao: "",
      },
    }),
  );
});

const abrirParcelada = async (extra: Record<string, unknown> = {}) => {
  const user = userEvent.setup();
  montar();
  api.comissoesOmie.mockImplementation(({ data }) => {
    const d = dadosComissoes(data);
    const parcela = (id: number, vencimento: string, situacao: string) => ({
      ...d.titulos[0],
      id,
      vencimento,
      situacao,
    });
    d.titulos = [
      parcela(1, "2020-11-02", "recebido"),
      parcela(2, "2020-12-02", "cancelado"),
      parcela(3, "2020-12-15", "aberto"),
      parcela(4, "2099-01-05", "aberto"),
    ] as typeof d.titulos;
    return Promise.resolve({ disponivel: true, dados: d });
  });
  api.lancamentos.mockResolvedValue({
    ...lancamentosHabilitados,
    parcelasHabilitadas: true,
    ...extra,
  });
  await screen.findByRole("table", { name: "Desempenho por representante" });
  await user.click(screen.getByRole("tab", { name: "Clientes e comissões" }));
  const tabela = await screen.findByRole("table", { name: "Comissões por nota fiscal" });
  await within(tabela).findByText("Mercado Alfa Ltda");
  return { user, tabela };
};

it("Clientes e comissões: NF parcelada mostra uma data de pagamento por parcela", async () => {
  const { tabela } = await abrirParcelada();
  expect(screen.queryByText(/mimo-representantes-comissoes-parcelas.sql/)).toBeNull();
  const primeira = within(tabela).getByText("Mercado Alfa Ltda").closest("tr")!;
  const segunda = primeira.nextElementSibling!,
    terceira = segunda.nextElementSibling!;
  expect(primeira.textContent).toMatch(/1\/302\/11\/2020/);
  expect(primeira.textContent).toMatch(/774,24/);
  expect(primeira.textContent).toContain("10/12/2020");
  expect(primeira.textContent).toContain("A pagar");
  expect(segunda.textContent).toMatch(/2\/315\/12\/2020/);
  expect(segunda.textContent).toContain("10/01/2021");
  expect(segunda.textContent).toContain("Retida");
  expect(segunda.textContent).toContain("Parcela não recebida");
  expect(terceira.textContent).toContain("10/02/2099");
  expect(terceira.textContent).toContain("Programada");
});

it("Clientes e comissões: lança por parcela, com todas as parcelas mesmo com a tabela filtrada", async () => {
  const { user, tabela } = await abrirParcelada();
  api.salvarNf.mockResolvedValue({});
  await user.selectOptions(
    screen.getByLabelText("Filtrar por data de pagamento da comissão"),
    "2021-01-10",
  );
  const linha = within(tabela).getByText("Mercado Alfa Ltda").closest("tr")!;
  expect(linha.textContent).toContain("2/3");
  await user.click(within(linha).getByRole("button", { name: "Lançar" }));
  const dialog = await screen.findByRole("dialog");
  const omie = within(dialog).getByLabelText("Parcela de 02/11/2020 recebida");
  expect((omie as HTMLInputElement).disabled).toBe(true);
  await user.type(
    within(dialog).getByLabelText("Comissão da parcela de 02/11/2020 paga em"),
    "2020-12-10",
  );
  await user.click(within(dialog).getByLabelText("Parcela de 15/12/2020 recebida"));
  expect(within(dialog).getByLabelText("Parcela de 05/01/2099 recebida")).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "Salvar" }));
  await waitFor(() =>
    expect(api.salvarNf).toHaveBeenCalledWith({
      data: expect.objectContaining({
        omie_nf: 1,
        versao: 3,
        recebimento_confirmado: false,
        comissao_paga_em: null,
        parcelas: {
          "2020-11-02": { recebida: false, paga_em: "2020-12-10" },
          "2020-12-15": { recebida: true, paga_em: null },
        },
      }),
    }),
  );
});

it("Clientes e comissões: o que foi pago na NF inteira passa para as parcelas ao salvar", async () => {
  const { user, tabela } = await abrirParcelada({
    lancamentos: [
      {
        ...lancamentosHabilitados.lancamentos[0],
        comissao_paga_em: "2020-12-10",
        parcelas: { "2020-10-01": { recebida: true, paga_em: "2020-11-10" } },
      },
    ],
  });
  api.salvarNf.mockResolvedValue({});
  const linha = within(tabela).getByText("Mercado Alfa Ltda").closest("tr")!;
  await user.click(within(linha).getByRole("button", { name: "Lançar" }));
  const dialog = await screen.findByRole("dialog");
  // Pagamento de vencimento que saiu do Omie: fica à vista para corrigir.
  await user.clear(within(dialog).getByLabelText(/Vencimento 01\/10\/2020, paga em/));
  await user.click(within(dialog).getByRole("button", { name: "Salvar" }));
  const pago = { recebida: false, paga_em: "2020-12-10" };
  await waitFor(() =>
    expect(api.salvarNf).toHaveBeenCalledWith({
      data: expect.objectContaining({
        comissao_paga_em: null,
        parcelas: { "2020-11-02": pago, "2020-12-15": pago, "2099-01-05": pago },
      }),
    }),
  );
});

it("Clientes e comissões: sem a migração das parcelas avisa e lança para a NF inteira", async () => {
  await abrirComissoes();
  expect(
    screen.getByText(/migração pendente: mimo-representantes-comissoes-parcelas.sql/),
  ).toBeTruthy();
});

it("Clientes e comissões: vincula vendedor do Omie a representante", async () => {
  const { user } = await abrirComissoes();
  api.vincular.mockResolvedValue({});
  await user.click(screen.getByText("Vendedores do Omie → representantes"));
  await user.selectOptions(
    screen.getByLabelText("Representante do vendedor TELEVENDAS INTERNO"),
    R2,
  );
  await waitFor(() =>
    expect(api.vincular).toHaveBeenCalledWith({
      data: { omie_vendedor: VEND_INTERNO, representante_id: R2, nome_omie: "TELEVENDAS INTERNO" },
    }),
  );
});

it("Clientes e comissões: sem migração avisa e não deixa lançar", async () => {
  const user = userEvent.setup();
  montar();
  api.comissoesOmie.mockImplementation(({ data }) =>
    Promise.resolve({ disponivel: true, dados: dadosComissoes(data) }),
  );
  api.lancamentos.mockResolvedValue({ habilitado: false, vinculos: [], lancamentos: [] });
  await screen.findByRole("table", { name: "Desempenho por representante" });
  await user.click(screen.getByRole("tab", { name: "Clientes e comissões" }));
  expect(
    await screen.findByText(/migração pendente: mimo-representantes-comissoes-nf.sql/),
  ).toBeTruthy();
  expect(await screen.findByText("Nenhuma NF de representante no período.")).toBeTruthy();
});

it("Clientes e comissões: Omie indisponível mostra a mensagem", async () => {
  const user = userEvent.setup();
  montar();
  api.comissoesOmie.mockResolvedValue({
    disponivel: false,
    mensagem: "Integração Omie indisponível: teste NF.",
  });
  api.lancamentos.mockResolvedValue(lancamentosHabilitados);
  await screen.findByRole("table", { name: "Desempenho por representante" });
  await user.click(screen.getByRole("tab", { name: "Clientes e comissões" }));
  expect(await screen.findByText("Integração Omie indisponível: teste NF.")).toBeTruthy();
});

const S1 = "40000000-0000-4000-8000-000000000001",
  S2 = "40000000-0000-4000-8000-000000000002",
  U3 = "30000000-0000-4000-8000-000000000003",
  U4 = "30000000-0000-4000-8000-000000000004";
const subr = (
  id: string,
  nome: string,
  cidades: string[],
  representante_id: string | null,
): SubregiaoRep => ({
  id,
  empresa_id: "e",
  uf: "PR",
  nome,
  cidades,
  representante_id,
  versao: 1,
  atualizado_por: "u",
  updated_at: "",
});
const baseSub = {
  ...base,
  unidades: [
    ...base.unidades,
    { id: U3, nome: "Loja Londrina", cidade: "LONDRINA", uf: "PR" },
    { id: U4, nome: "Loja Capital PR", cidade: "Curitiba", uf: "PR" },
  ],
  subregioes: [
    subr(S1, "Norte do PR", ["Londrina", "Maringá"], R2),
    subr(S2, "Curitiba · Zona Sul", [], null),
  ],
};

it("Clientes: cliente da sub-região segue o representante dela", async () => {
  const user = userEvent.setup();
  montar(baseSub);
  await user.click(await screen.findByRole("tab", { name: "Clientes" }));
  const linha = (await screen.findByText("Loja Londrina")).closest("tr")!;
  expect(linha.textContent).toMatch(/Rep Sintético Dois\s*\(pela sub-região Norte do PR\)/);
  expect(screen.getByText("Loja Alfa").closest("tr")!.textContent).toMatch(/\(pela UF\)/);
});

it("Clientes: escolhe a sub-região (zona) da unidade no diálogo", async () => {
  const user = userEvent.setup();
  montar(baseSub);
  api.zona.mockResolvedValue({});
  await user.click(await screen.findByRole("tab", { name: "Clientes" }));
  const linha = (await screen.findByText("Loja Capital PR")).closest("tr")!;
  await user.click(within(linha).getByRole("button", { name: "Alterar" }));
  const dialog = await screen.findByRole("dialog");
  await user.selectOptions(within(dialog).getByLabelText("Sub-região"), S2);
  await user.click(within(dialog).getByRole("button", { name: "Salvar sub-região" }));
  await waitFor(() =>
    expect(api.zona).toHaveBeenCalledWith({ data: { unidade_id: U4, subregiao_id: S2 } }),
  );
});

it("Sub-regiões: lista por UF, conta clientes e oferece zona para quem ficou fora", async () => {
  const user = userEvent.setup();
  montar(baseSub);
  api.zona.mockResolvedValue({});
  await user.click(await screen.findByRole("tab", { name: "Sub-regiões" }));
  await user.selectOptions(screen.getByLabelText("UF das sub-regiões"), "PR");
  const tabela = await screen.findByRole("table", { name: "Sub-regiões de PR" });
  const norte = within(tabela).getByText("Norte do PR").closest("tr")!;
  expect(norte.textContent).toMatch(/2.*Rep Sintético Dois.*1/);
  expect(within(tabela).getByText("Curitiba · Zona Sul").closest("tr")!.textContent).toMatch(
    /Escolhida à mão.*Principal da UF/,
  );
  // Loja Alfa e Loja Capital PR (Curitiba) não estão em lista nenhuma.
  expect(screen.getByText(/Clientes de PR sem sub-região \(2\)/)).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Sub-região de Loja Capital PR"), S2);
  await waitFor(() =>
    expect(api.zona).toHaveBeenCalledWith({ data: { unidade_id: U4, subregiao_id: S2 } }),
  );
});

it("Sub-regiões: cria com cidades e bloqueia cidade de outra sub-região", async () => {
  const user = userEvent.setup();
  montar(baseSub);
  api.salvarSub.mockResolvedValue({});
  await user.click(await screen.findByRole("tab", { name: "Sub-regiões" }));
  await user.selectOptions(screen.getByLabelText("UF das sub-regiões"), "PR");
  await user.click(screen.getByRole("button", { name: "Nova sub-região" }));
  const dialog = await screen.findByRole("dialog");
  await user.type(within(dialog).getByLabelText("Nome"), "Oeste do PR");
  await user.selectOptions(within(dialog).getByLabelText("Representante"), R1);
  const cidades = within(dialog).getByLabelText(/Cidades/);
  await user.type(cidades, "Cascavel{enter}maringa");
  expect(within(dialog).getByRole("alert").textContent).toMatch(/maringa \(Norte do PR\)/);
  expect(
    (within(dialog).getByRole("button", { name: "Salvar" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  await user.clear(cidades);
  await user.type(cidades, "Cascavel{enter}Foz do Iguaçu");
  await user.click(within(dialog).getByRole("button", { name: "Salvar" }));
  await waitFor(() =>
    expect(api.salvarSub).toHaveBeenCalledWith({
      data: {
        id: null,
        versao: null,
        uf: "PR",
        nome: "Oeste do PR",
        cidades: ["Cascavel", "Foz do Iguaçu"],
        representante_id: R1,
      },
    }),
  );
});

it("Sub-regiões: sem a migração, avisa e não mostra o cadastro", async () => {
  const user = userEvent.setup();
  montar({ ...base, subregioesDisponivel: false });
  await user.click(await screen.findByRole("tab", { name: "Sub-regiões" }));
  expect((await screen.findByText(/mimo-representantes-subregioes.sql/)).textContent).toMatch(
    /principal da UF|representante da UF/,
  );
  expect(screen.queryByRole("button", { name: "Nova sub-região" })).toBeNull();
});
