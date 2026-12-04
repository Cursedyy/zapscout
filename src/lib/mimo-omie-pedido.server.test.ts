import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  chamarOmie,
  clientesPorDocumento,
  etapaFaturarOmie,
  incluirPedidoOmie,
  limparCacheOmie,
  pedidosDoClienteOmie,
  produtosOmie,
} from "@/lib/mimo-omie-pedido.server";

const cfg = {
  appKey: "KEY123",
  secret: "SEC456",
  empresaId: "00000000-0000-4000-8000-000000000003",
  modo: "simulacao" as const,
};
const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
const falha = (faultstring: string, faultcode = "SOAP-ENV:Client-103") =>
  resposta({ faultstring, faultcode }, 500);
const chamadas = (f: ReturnType<typeof vi.fn>) =>
  f.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string).call);

beforeEach(() => limparCacheOmie());

describe("chamadas ao Omie", () => {
  it("mostra a validação do Omie sem as credenciais", async () => {
    const f = vi
      .fn()
      .mockResolvedValue(falha("ERROR: Campo inválido KEY123 SEC456", "SOAP-ENV:Client-8"));
    await expect(chamarOmie(cfg, "x/", "IncluirPedido", {}, f)).rejects.toMatchObject({
      tipo: "recusa",
      message: "Campo inválido *** ***",
    });
  });
  it("cliente inexistente é lista vazia", async () => {
    const f = vi
      .fn()
      .mockResolvedValue(
        falha("ERROR: Não existem registros para a página [1]!", "SOAP-ENV:Client-5113"),
      );
    await expect(clientesPorDocumento(cfg, "11222333000181", f)).resolves.toEqual([]);
  });
  it("lista só os produtos pedidos", async () => {
    const f = vi.fn().mockResolvedValue(
      resposta({
        produto_servico_cadastro: [
          { codigo_produto: 1, codigo: "DP001", descricao: "BARRA", inativo: "N" },
        ],
      }),
    );
    const mapa = await produtosOmie(cfg, ["DP001", "UN004", "DP001"], f);
    expect(
      JSON.parse((f.mock.calls[0]![1] as RequestInit).body as string).param[0].produtosPorCodigo,
    ).toEqual([{ codigo: "DP001" }, { codigo: "UN004" }]);
    expect([...mapa.keys()]).toEqual(["DP001"]);
  });
  it("acha a etapa Faturar da venda de produto e guarda na memória", async () => {
    const f = vi.fn().mockResolvedValue(
      resposta({
        cadastros: [
          { cCodOperacao: "01", etapas: [{ cCodigo: "50", cDescricao: "Faturar", cInativo: "N" }] },
          {
            cCodOperacao: "11",
            etapas: [
              { cCodigo: "20", cDescricao: "Separar Estoque" },
              { cCodigo: "50", cDescricao: "Faturar", cInativo: "N" },
            ],
          },
        ],
      }),
    );
    expect(await etapaFaturarOmie(cfg, f)).toBe("50");
    expect(await etapaFaturarOmie(cfg, f)).toBe("50");
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("criação do pedido sem duplicar", () => {
  const pedido = { cabecalho: { codigo_pedido_integracao: "MIMO-52" } };
  it("cria e devolve o número do Omie", async () => {
    const f = vi
      .fn()
      .mockResolvedValue(resposta({ codigo_pedido: 9, numero_pedido: "790", codigo_status: "0" }));
    await expect(incluirPedidoOmie(cfg, pedido, f)).resolves.toMatchObject({
      numero_pedido: "790",
    });
    expect(chamadas(f)).toEqual(["IncluirPedido"]);
  });
  it("se o Omie diz que já existe, devolve o que está lá", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(
        falha("ERROR: Pedido já cadastrado para o Código de Integração [MIMO-52]"),
      )
      .mockResolvedValueOnce(
        resposta({
          pedido_venda_produto: { cabecalho: { codigo_pedido: 9, numero_pedido: "790" } },
        }),
      );
    await expect(incluirPedidoOmie(cfg, pedido, f)).resolves.toMatchObject({
      numero_pedido: "790",
    });
    expect(chamadas(f)).toEqual(["IncluirPedido", "ConsultarPedido"]);
  });
  it("falha de rede sem pedido no Omie avisa para conferir, sem tentar de novo", async () => {
    const f = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("network"))
      .mockResolvedValueOnce(
        falha("ERROR: Pedido não cadastrado para o Código de Integração [MIMO-52] !"),
      );
    await expect(incluirPedidoOmie(cfg, pedido, f)).rejects.toMatchObject({ tipo: "incerta" });
    expect(chamadas(f)).toEqual(["IncluirPedido", "ConsultarPedido"]);
  });
  it("validação recusada não consulta nem repete", async () => {
    const f = vi.fn().mockResolvedValue(falha("ERROR: Produto inválido", "SOAP-ENV:Client-8"));
    await expect(incluirPedidoOmie(cfg, pedido, f)).rejects.toThrow("Produto inválido");
    expect(chamadas(f)).toEqual(["IncluirPedido"]);
  });
});

describe("pedidos do cliente no Omie", () => {
  it("lista os não cancelados com o nome da etapa", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(
        resposta({
          cadastros: [
            { cCodOperacao: "11", etapas: [{ cCodigo: "20", cDescricao: "Separar Estoque" }] },
          ],
        }),
      )
      .mockResolvedValueOnce(
        resposta({
          pedido_venda_produto: [
            {
              cabecalho: { numero_pedido: "784", etapa: "20", codigo_pedido_integracao: "" },
              total_pedido: { valor_total_pedido: 1621.81 },
              infoCadastro: { dInc: "30/11/2026", cancelado: "N", faturado: "N" },
            },
            {
              cabecalho: { numero_pedido: "785", etapa: "20" },
              total_pedido: { valor_total_pedido: 10 },
              infoCadastro: { dInc: "30/11/2026", cancelado: "S", faturado: "N" },
            },
          ],
        }),
      );
    const lista = await pedidosDoClienteOmie(cfg, 42, "2026-10-05", f);
    expect(lista).toEqual([
      {
        numero: "784",
        etapa: "Separar Estoque",
        incluidoEm: "2026-11-30",
        total: 162181,
        faturado: false,
        integracao: "",
      },
    ]);
    const param = JSON.parse((f.mock.calls[1]![1] as RequestInit).body as string).param[0];
    expect(param).toMatchObject({ filtrar_por_cliente: 42, filtrar_por_data_de: "05/10/2026" });
  });
});
