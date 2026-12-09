import { expect, it, vi } from "vitest";
import { CHAMADAS_PERMITIDAS } from "./mimo-inadimplencia.server";
import { consultarComissoesNfOmie } from "./mimo-representantes-comissoes-nf.server";

// Credenciais fictícias; o fetch é sempre simulado e a API real do Omie nunca é chamada.
const cfg = {
  appKey: "chave-sintetica",
  secret: "segredo-sintetico",
  empresaId: "10000000-0000-4000-8000-000000000001",
  modo: "simulacao" as const,
};
const json = (corpo: unknown) =>
  new Response(JSON.stringify(corpo), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
const PERIODO = { de: "2026-11-01", ate: "2026-11-30" };

const nf = (id: number, pedido: number, chave: string) => ({
  compl: { nIdNF: id, nIdPedido: pedido, cChaveNFe: chave },
  ide: {
    nNF: `0000${id}`,
    serie: "001",
    dEmi: "05/11/2026",
    dSaiEnt: "06/11/2026",
    tpNF: "1",
    finNFe: "1",
    tpAmb: "1",
    dCan: "",
    dInut: "",
    cDeneg: "N",
  },
  nfDestInt: { nCodCli: 500 + id, cnpj_cpf: "11222333000181", cRazao: `Cliente ${id}` },
  total: { ICMSTot: { vProd: 1000, vDesc: 0, vNF: 1000 } },
});

function omieSimulado() {
  const chamadas: Array<{ url: string; call: string; param: Record<string, unknown> }> = [];
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const corpo = JSON.parse(String(init?.body)) as {
      call: string;
      param: [Record<string, unknown>];
    };
    const u = String(url);
    chamadas.push({ url: u, call: corpo.call, param: corpo.param[0] });
    if (u.endsWith("produtos/nfconsultar/"))
      return json({
        pagina: 1,
        total_de_paginas: 1,
        nfCadastro: [nf(1, 9001, "CH1"), nf(2, 9002, "")],
      });
    if (u.endsWith("produtos/pedido/"))
      return json({
        pagina: 1,
        total_de_paginas: 1,
        pedido_venda_produto: [
          {
            cabecalho: { codigo_pedido: 9001, etapa: "60" },
            informacoes_adicionais: { codVend: 77 },
            infoCadastro: { devolvido: "N", devolvido_parcial: "N" },
          },
          {
            cabecalho: { codigo_pedido: 9002, etapa: "70" },
            informacoes_adicionais: { codVend: 77 },
            infoCadastro: { devolvido: "S", devolvido_parcial: "S" },
          },
          // Pedido de outra NF fora do período: descartado.
          {
            cabecalho: { codigo_pedido: 5555, etapa: "60" },
            informacoes_adicionais: { codVend: 77 },
          },
        ],
      });
    if (u.endsWith("financas/contareceber/"))
      return json({
        pagina: 1,
        total_de_paginas: 1,
        conta_receber_cadastro: [
          {
            codigo_lancamento_omie: 1,
            codigo_cliente_fornecedor: 501,
            data_vencimento: "05/12/2026",
            valor_documento: 1000,
            status_titulo: "A VENCER",
            chave_nfe: "CH1",
            nCodPedido: 9001,
            numero_documento_fiscal: "00001",
          },
          {
            codigo_lancamento_omie: 2,
            codigo_cliente_fornecedor: 502,
            data_vencimento: "05/12/2026",
            valor_documento: 1000,
            status_titulo: "RECEBIDO",
            chave_nfe: "",
            nCodPedido: 9002,
            numero_documento_fiscal: "00002",
          },
          // Título de outra NF: fica fora.
          {
            codigo_lancamento_omie: 3,
            codigo_cliente_fornecedor: 9,
            data_vencimento: "05/12/2026",
            valor_documento: 5,
            status_titulo: "ATRASADO",
            chave_nfe: "OUTRA",
            nCodPedido: 1,
            numero_documento_fiscal: "9",
          },
        ],
      });
    if (u.endsWith("geral/vendedores/"))
      return json({
        pagina: 1,
        total_de_paginas: 1,
        cadastro: [{ codigo: 77, nome: "VENDEDOR TESTE" }],
      });
    throw Error(`chamada inesperada ${u}`);
  });
  return { fetcher, chamadas };
}

it("lê NF, pedidos, contas a receber e vendedores só com chamadas permitidas", async () => {
  const { fetcher, chamadas } = omieSimulado();
  const d = await consultarComissoesNfOmie(cfg, PERIODO, {
    fetcher: fetcher as unknown as typeof fetch,
    esperar: async () => {},
    agora: new Date("2026-12-09T12:00:00Z"),
  });
  for (const c of chamadas) {
    const ep = c.url.split("/api/v1/")[1] as keyof typeof CHAMADAS_PERMITIDAS;
    expect(CHAMADAS_PERMITIDAS[ep] as readonly string[]).toContain(c.call);
  }
  expect(chamadas.map((c) => c.call)).toEqual([
    "ListarNF",
    "ListarPedidos",
    "ListarContasReceber",
    "ListarVendedores",
  ]);
  expect(chamadas[0].param).toMatchObject({
    dEmiInicial: "01/11/2026",
    dEmiFinal: "30/11/2026",
    tpNF: "1",
    cApenasResumo: "S",
  });
  expect(chamadas[1].param).toMatchObject({
    data_faturamento_de: "01/11/2026",
    data_faturamento_ate: "30/11/2026",
    apenas_resumo: "S",
  });
  expect(d.notas.map((n) => [n.id, n.numero, n.saida, n.produtos])).toEqual([
    [1, "1", "2026-11-06", 100_000],
    [2, "2", "2026-11-06", 100_000],
  ]);
  expect(d.pedidos.map((p) => p.id)).toEqual([9001, 9002]);
  expect(d.titulos.map((t) => t.id)).toEqual([1, 2]);
  expect(d.vendedores).toEqual([{ codigo: 77, nome: "VENDEDOR TESTE" }]);
  expect(d.geradoEm).toBe("2026-12-09T12:00:00.000Z");
});

it("recusa período inválido antes de chamar o Omie", async () => {
  const { fetcher } = omieSimulado();
  await expect(
    consultarComissoesNfOmie(
      cfg,
      { de: "2026-12-01", ate: "2026-11-01" },
      { fetcher: fetcher as unknown as typeof fetch },
    ),
  ).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
