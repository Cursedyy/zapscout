// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { montarEstoque } from "@/lib/mimo-estoque";
import { mesesDemanda, type DemandaMes } from "@/lib/mimo-demanda";
import { hojeMimo } from "@/lib/mimo-periodo";
import { MimoDemandaPainel } from "./mimo-demanda-painel";

const api = vi.hoisted(() => ({ mes: vi.fn(), referencia: vi.fn(), categorias: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/mimo-relatorios-omie.functions", () => ({
  relatorioDemandaMesOmie: api.mes,
  referenciaDemandaOmie: api.referencia,
  categoriasDemandaOmie: api.categorias,
}));

// Dados sintéticos.
const referencia = [{ codigo: "M001", produto: "Barra sintética", custo: "1.00", preco: "3.00" }];
/** Catálogo do Tira-pedido: a categoria fica no código M; display e unidade herdam. */
const categorias = [{ codigo: "M001", categoria: "Barras sintéticas" }];
const estoque = montarEstoque(
  [
    { nCodProd: 1, cCodigo: "UN001", cDescricao: "BARRA SINTÉTICA - UNIDADE", nSaldo: 30, nCMC: 1.2 },
    { nCodProd: 2, cCodigo: "DP001", cDescricao: "BARRA SINTÉTICA - DISPLAY", nSaldo: 2, nCMC: 18 },
    { nCodProd: 3, cCodigo: "PRD1", cDescricao: "FARINHA SINTÉTICA 20KG", nSaldo: 5, nCMC: 50 },
  ],
  referencia,
).linhas;
const meses = mesesDemanda(hojeMimo());
/** Todo mês fechado vende 4 displays (60 un); o vigente vende 10 unidades. */
function responder(mes: string) {
  const indice = meses.indexOf(mes);
  const resultado: DemandaMes = {
    mes,
    inicio: `${mes}-01`,
    fim: `${mes}-28`,
    fechado: indice > 0,
    notas: 1,
    itens:
      indice === 0
        ? [{ codigo: "UN001", produto: "BARRA SINTÉTICA - UNIDADE", quantidade: 10 }]
        : [{ codigo: "DP001", produto: "BARRA SINTÉTICA - DISPLAY", quantidade: 4 }],
    invalidas: 0,
    parciaisSemDetalhe: 0,
    itensSemBase: 0,
    geradoEm: new Date().toISOString(),
  };
  return { disponivel: true as const, resultado };
}

function montar(cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={cliente}>
      <MimoDemandaPainel estoque={estoque} base="arvore" grupo="todos" busca="" pausaMs={0} />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  api.categorias.mockResolvedValue(categorias);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const celulasDe = (texto: string) =>
  within(within(screen.getByRole("table")).getByText(texto).closest("tr")!)
    .getAllByRole("cell")
    .map((c) => c.textContent?.replace(/\s/g, " "));

it("não consulta o Omie ao abrir: só depois do clique em Calcular demanda", async () => {
  api.referencia.mockResolvedValue(referencia);
  api.mes.mockImplementation(async ({ data }: { data: { mes: string } }) => responder(data.mes));
  const user = userEvent.setup();
  montar();
  expect(screen.getByRole("button", { name: "Calcular demanda" })).toBeTruthy();
  await new Promise((ok) => setTimeout(ok, 30));
  expect(api.mes).not.toHaveBeenCalled();
  expect(api.referencia).not.toHaveBeenCalled();
  expect(api.categorias).not.toHaveBeenCalled();
  expect(screen.queryByRole("table")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Calcular demanda" }));
  const tabela = await screen.findByRole("table", { name: "Estoque e demanda" });
  await waitFor(() => expect(api.mes).toHaveBeenCalledTimes(13));
  // Um mês por chamada, em sequência, do vigente para o mais antigo, sem repetir.
  expect(api.mes.mock.calls.map((c) => c[0].data.mes)).toEqual(meses);
  expect(api.referencia).toHaveBeenCalledTimes(1);
  expect(api.categorias).toHaveBeenCalledTimes(1);
  await screen.findByRole("button", { name: "Atualizar mês vigente" });
  // Modelo da planilha: Código, Categoria, Produto, Estoque e as cinco demandas.
  expect(
    within(tabela)
      .getAllByRole("columnheader")
      .map((c) => c.textContent?.replace(/\).*/, ")")),
  ).toEqual([
    "Código", "Categoria", "Produto", "Estoque",
    "Demanda (M0)", "Demanda (M-1)", "Demanda (L3)", "Demanda (L6)", "Demanda (L12)", "Coberturaestoque ÷ L3, em unidades",
  ]);
  // Uma linha por item do Omie, na ordem do código: display antes da unidade, insumo no fim.
  const linhas = within(tabela).getAllByRole("row").slice(1, -1);
  expect(linhas.map((l) => within(l).getAllByRole("cell")[0].textContent)).toEqual(["DP001", "UN001", "PRD1"]);
  // Display: estoque 2×15; M-1, L3, L6 e L12 = 4×15; cobertura 30 ÷ 60. Herda a categoria do M001.
  expect(celulasDe("BARRA SINTÉTICA - DISPLAY")).toEqual([
    "DP001", "Barras sintéticas", "BARRA SINTÉTICA - DISPLAYDisplay com 15",
    "30", "0", "60", "60", "60", "60", "0,5 meses",
  ]);
  expect(celulasDe("BARRA SINTÉTICA - UNIDADE").slice(3)).toEqual(["30", "10", "0", "0", "0", "0", "sem demanda"]);
  // Fora do catálogo: sem categoria.
  expect(celulasDe("FARINHA SINTÉTICA 20KG").slice(0, 2)).toEqual(["PRD1", "—"]);

  // Agrupado por produto: estoque 30 + 2×15; M0 10; M-1, L3, L6 e L12 = 60; cobertura 60 ÷ 60.
  await user.selectOptions(screen.getByLabelText("Agrupar"), "produto");
  expect(celulasDe("Barra sintética")).toEqual([
    "M001", "Barras sintéticas", "Barra sintéticaItens do Omie: DP001, UN001",
    "60", "10", "60", "60", "60", "60", "1 mês",
  ]);
});

it("falha ao ler as categorias não derruba a tabela: a coluna fica em branco e a tela avisa", async () => {
  api.referencia.mockResolvedValue(referencia);
  api.categorias.mockRejectedValue(new Error("falha sintética"));
  api.mes.mockImplementation(async ({ data }: { data: { mes: string } }) => responder(data.mes));
  const user = userEvent.setup();
  montar();
  await user.click(screen.getByRole("button", { name: "Calcular demanda" }));
  await screen.findByRole("button", { name: "Atualizar mês vigente" });
  expect(api.mes).toHaveBeenCalledTimes(13);
  expect(celulasDe("BARRA SINTÉTICA - DISPLAY").slice(0, 2)).toEqual(["DP001", "—"]);
  expect(screen.getByText(/Não foi possível ler as categorias/)).toBeTruthy();
  expect(screen.queryByLabelText("Categoria")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("estoque e demanda têm medidas separadas; trocar medida, categoria, agrupamento e ordem não relê o Omie", async () => {
  api.referencia.mockResolvedValue(referencia);
  api.mes.mockImplementation(async ({ data }: { data: { mes: string } }) => responder(data.mes));
  const user = userEvent.setup();
  montar();
  await user.click(screen.getByRole("button", { name: "Calcular demanda" }));
  await screen.findByRole("button", { name: "Atualizar mês vigente" });
  expect(api.mes).toHaveBeenCalledTimes(13);
  await user.selectOptions(screen.getByLabelText("Agrupar"), "produto");
  const linha = () => celulasDe("Barra sintética").slice(3);

  // Demanda em R$ com o estoque ainda em unidades; a cobertura não muda.
  await user.selectOptions(screen.getByLabelText("Demanda em"), "venda");
  expect(linha()).toEqual(["60", "R$ 30,00", "R$ 180,00", "R$ 180,00", "R$ 180,00", "R$ 180,00", "1 mês"]);
  expect(screen.getByText(/Estoque: Unidades · Demanda: R\$ a preço de venda/)).toBeTruthy();
  // Estoque a custo e demanda a preço de venda, ao mesmo tempo.
  await user.selectOptions(screen.getByLabelText("Estoque em"), "custo");
  expect(linha().slice(0, 3)).toEqual(["R$ 60,00", "R$ 30,00", "R$ 180,00"]);
  expect(linha()[6]).toBe("1 mês");
  await user.selectOptions(screen.getByLabelText("Demanda em"), "custo");
  expect(linha().slice(0, 3)).toEqual(["R$ 60,00", "R$ 10,00", "R$ 60,00"]);
  // O insumo não tem custo na Árvore: "sem custo", nunca zero.
  expect(celulasDe("FARINHA SINTÉTICA 20KG")[3]).toBe("sem custo");
  expect(screen.getByText(/1 linha\(s\) sem custo na base Árvore/)).toBeTruthy();

  // Filtro por categoria: só as linhas da categoria e o total do filtro.
  await user.selectOptions(screen.getByLabelText("Categoria"), "Barras sintéticas");
  expect(within(screen.getByRole("table")).queryByText("FARINHA SINTÉTICA 20KG")).toBeNull();
  expect(screen.getByText(/Totais do filtro \(1 linhas\)/)).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Categoria"), "(sem categoria)");
  expect(within(screen.getByRole("table")).queryByText("Barra sintética")).toBeNull();
  expect(within(screen.getByRole("table")).getByText("FARINHA SINTÉTICA 20KG")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Categoria"), "");

  await user.selectOptions(screen.getByLabelText("Agrupar"), "item");
  expect(within(screen.getByRole("table")).getByText("BARRA SINTÉTICA - DISPLAY")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Ordenar por"), "l3");
  await user.selectOptions(screen.getByLabelText("Ordenar por"), "cobertura");
  await user.selectOptions(screen.getByLabelText("Ordenar por"), "produto");
  expect(api.mes).toHaveBeenCalledTimes(13);
  expect(api.referencia).toHaveBeenCalledTimes(1);
  expect(api.categorias).toHaveBeenCalledTimes(1);

  // Tudo fresco: clicar de novo não repete a consulta do mês vigente.
  await user.click(screen.getByRole("button", { name: "Atualizar mês vigente" }));
  expect(await screen.findByText(/Tudo já está lido/)).toBeTruthy();
  expect(api.mes).toHaveBeenCalledTimes(13);
});

it("para no bloqueio do Omie, mostra o que faltou e continua de onde parou sem reler", async () => {
  api.referencia.mockResolvedValue(referencia);
  let falhar = true;
  api.mes.mockImplementation(async ({ data }: { data: { mes: string } }) => {
    if (falhar && data.mes === meses[2])
      return { disponivel: false as const, mensagem: "O Omie limitou as consultas (teste)." };
    return responder(data.mes);
  });
  const user = userEvent.setup();
  montar();
  await user.click(screen.getByRole("button", { name: "Calcular demanda" }));
  const alerta = await screen.findByRole("alert");
  expect(alerta.textContent).toMatch(/O Omie limitou as consultas \(teste\)\. 2 de 13 meses lidos/);
  expect(api.mes).toHaveBeenCalledTimes(3);
  // M0 e M-1 lidos; L3 em branco, sem média parcial.
  expect(celulasDe("BARRA SINTÉTICA - DISPLAY").slice(4)).toEqual(["0", "60", "—", "—", "—", "—"]);
  expect(screen.getByText(/Histórico incompleto: 2 de 13 meses lidos/)).toBeTruthy();
  expect(screen.getByText("1 de 3 meses lidos")).toBeTruthy();

  falhar = false;
  await user.click(screen.getByRole("button", { name: "Continuar de onde parou" }));
  await screen.findByRole("button", { name: "Atualizar mês vigente" });
  // 3 da primeira rodada + os 11 que faltavam: os dois já lidos não são relidos.
  expect(api.mes).toHaveBeenCalledTimes(14);
  expect(api.mes.mock.calls.slice(3).map((c) => c[0].data.mes)).toEqual(meses.slice(2));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("reaproveita os meses fechados guardados ao reabrir a aba", async () => {
  api.referencia.mockResolvedValue(referencia);
  api.mes.mockImplementation(async ({ data }: { data: { mes: string } }) => responder(data.mes));
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  const primeira = montar(cliente);
  await user.click(screen.getByRole("button", { name: "Calcular demanda" }));
  await screen.findByRole("button", { name: "Atualizar mês vigente" });
  primeira.unmount();
  montar(cliente);
  // A tabela volta do cache, sem nova consulta.
  expect(await screen.findByRole("table", { name: "Estoque e demanda" })).toBeTruthy();
  expect(api.mes).toHaveBeenCalledTimes(13);
});
