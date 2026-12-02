import { describe, expect, it, vi } from "vitest";
import { calcularCredito, clienteCreditoOmieSchema, documentoCreditoSchema } from "./mimo-credito";
import { normalizarTitulos } from "./mimo-inadimplencia";
import { consultarCreditoOmie } from "./mimo-credito.server";

// Dados sintéticos; o fetch é sempre simulado e a API real nunca é chamada.
const HOJE = "2026-12-02";
const DOC = "11222333000181";
const cliente = (extra: Record<string, unknown> = {}) => ({
  codigo_cliente_omie: 501,
  razao_social: "Cliente Sintético LTDA",
  cnpj_cpf: "11.222.333/0001-81",
  valor_limite_credito: 1000,
  bloquear_faturamento: "N",
  inativo: "N",
  ...extra,
});
const titulo = (id: number, vencimento: string, valor: number, status = "A VENCER", codigo = 501) => ({
  codigo_lancamento_omie: id,
  codigo_cliente_fornecedor: codigo,
  data_vencimento: vencimento,
  valor_documento: valor,
  status_titulo: status,
  numero_documento: `NF${id}`,
});
const calcular = (c: Record<string, unknown>, brutos: unknown[]) => {
  const { titulos, invalidos } = normalizarTitulos(brutos);
  return calcularCredito(clienteCreditoOmieSchema.parse(c), titulos, invalidos, HOJE, "agora");
};

describe("consulta de crédito (cálculo)", () => {
  it("aceita CNPJ ou CPF com ou sem máscara e recusa o resto", () => {
    expect(documentoCreditoSchema.parse({ documento: " 11.222.333/0001-81 " }).documento).toBe(DOC);
    expect(documentoCreditoSchema.parse({ documento: "123.456.789-09" }).documento).toBe("12345678909");
    expect(documentoCreditoSchema.safeParse({ documento: "1234" }).success).toBe(false);
  });

  it("separa vencido de a vencer e desconta o aberto do limite", () => {
    const r = calcular(cliente(), [
      titulo(1, "20/11/2026", 300.5, "ATRASADO"),
      titulo(2, "10/12/2026", 200),
      titulo(3, "01/11/2026", 999, "RECEBIDO"),
      titulo(4, "05/11/2026", 50, "ATRASADO", 999),
    ]);
    expect(r).toMatchObject({
      situacao: "em_atraso",
      limite: 100_000,
      emAberto: 50_050,
      vencido: 30_050,
      aVencer: 20_000,
      disponivel: 49_950,
      titulosEmAberto: 2,
      titulosVencidos: 1,
      maiorAtrasoDias: 12,
    });
    expect(r.titulos.map((t) => t.documento)).toEqual(["NF1", "NF2"]);
  });

  it("título que vence hoje não conta como vencido", () => {
    const r = calcular(cliente(), [titulo(1, "02/12/2026", 100, "VENCE HOJE")]);
    expect(r.vencido).toBe(0);
    expect(r.situacao).toBe("liberado");
  });

  it("limite zero no Omie significa sem controle de limite", () => {
    const r = calcular(cliente({ valor_limite_credito: 0 }), [titulo(1, "10/12/2026", 5000)]);
    expect(r.limite).toBeNull();
    expect(r.disponivel).toBeNull();
    expect(r.situacao).toBe("liberado");
  });

  it("aponta limite excedido, bloqueio e inatividade nesta ordem de gravidade", () => {
    expect(calcular(cliente(), [titulo(1, "10/12/2026", 1500)])).toMatchObject({
      situacao: "limite_excedido",
      disponivel: -50_000,
    });
    expect(calcular(cliente({ inativo: "S" }), []).situacao).toBe("inativo");
    expect(calcular(cliente({ bloquear_faturamento: "S", inativo: "S" }), []).situacao).toBe("bloqueado");
  });

  it("status não reconhecido fica fora dos totais e é contado como ignorado", () => {
    const r = calcular(cliente(), [titulo(1, "10/12/2026", 100, "STATUS NOVO"), { lixo: true }]);
    expect(r.emAberto).toBe(0);
    expect(r.ignorados).toBe(2);
  });
});

describe("consulta de crédito (Omie simulado)", () => {
  const cfg = {
    appKey: "chave-sintetica",
    secret: "segredo-sintetico",
    empresaId: "10000000-0000-4000-8000-000000000001",
    modo: "simulacao" as const,
  };
  const esperar = vi.fn(async () => {});
  const json = (corpo: unknown, status = 200) =>
    new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
  const semRegistros = () => json({ faultstring: "ERROR: Não existem registros para a página [1]!", faultcode: "SOAP-ENV:Client-5113" }, 500);
  function omie(
    clientes: (filtro: string) => Response,
    contas: (param: Record<string, unknown>) => Response,
    cadastro: (codigo: number) => Response = semRegistros,
  ) {
    const chamadas: Array<{ call: string; param: Record<string, unknown> }> = [];
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const corpo = JSON.parse(String(init?.body)) as { call: string; param: [Record<string, unknown>] };
      chamadas.push({ call: corpo.call, param: corpo.param[0] });
      if (corpo.call === "ListarClientes")
        return clientes((corpo.param[0].clientesFiltro as { cnpj_cpf: string }).cnpj_cpf);
      if (corpo.call === "ConsultarCliente") return cadastro(Number(corpo.param[0].codigo_cliente_omie));
      return contas(corpo.param[0]);
    }) as unknown as typeof fetch;
    return { fetcher, chamadas };
  }

  it("busca o cliente pelo documento e lê só os títulos em aberto dele", async () => {
    const { fetcher, chamadas } = omie(
      () => json({ clientes_cadastro: [cliente({ codigo_cliente_omie: 9, cnpj_cpf: "11.222.333/0001-99" }), cliente()] }),
      () => json({ total_de_paginas: 1, conta_receber_cadastro: [titulo(1, "20/11/2026", 100, "ATRASADO")] }),
    );
    const r = await consultarCreditoOmie(cfg, DOC, { fetcher, esperar, agora: new Date("2026-12-02T15:00:00Z") });
    expect(r).toMatchObject({ encontrado: true, resultado: { nome: "Cliente Sintético LTDA", vencido: 10_000 } });
    expect(chamadas.map((c) => c.call)).toEqual(["ListarClientes", "ListarContasReceber"]);
    expect(chamadas[1].param).toMatchObject({ filtrar_cliente: 501, filtrar_apenas_titulos_em_aberto: "S" });
  });

  it("tenta o documento sem máscara quando o formato com máscara não acha ninguém", async () => {
    const { fetcher, chamadas } = omie(
      (filtro) => (filtro === DOC ? json({ clientes_cadastro: [cliente()] }) : semRegistros()),
      semRegistros,
    );
    const r = await consultarCreditoOmie(cfg, DOC, { fetcher, esperar });
    expect(r).toMatchObject({ encontrado: true, resultado: { emAberto: 0, situacao: "liberado" } });
    expect(chamadas.filter((c) => c.call === "ListarClientes")).toHaveLength(2);
  });

  it("sem cadastro pelo filtro, acha o cliente pelos títulos do documento e confere o cadastro", async () => {
    const { fetcher, chamadas } = omie(
      semRegistros,
      (param) =>
        param.filtrar_por_cpf_cnpj === DOC
          ? json({ total_de_paginas: 1, conta_receber_cadastro: [titulo(1, "20/11/2026", 250, "ATRASADO")] })
          : semRegistros(),
      (codigo) => json(cliente({ codigo_cliente_omie: codigo, valor_limite_credito: "0" })),
    );
    const r = await consultarCreditoOmie(cfg, DOC, { fetcher, esperar, agora: new Date("2026-12-02T15:00:00Z") });
    expect(r).toMatchObject({ encontrado: true, resultado: { vencido: 25_000, limite: null, situacao: "em_atraso" } });
    expect(chamadas.at(-1)).toMatchObject({ call: "ConsultarCliente", param: { codigo_cliente_omie: 501 } });
  });

  it("não aceita títulos de outro documento no segundo caminho", async () => {
    const { fetcher } = omie(
      semRegistros,
      () => json({ total_de_paginas: 1, conta_receber_cadastro: [titulo(1, "20/11/2026", 250, "ATRASADO")] }),
      (codigo) => json(cliente({ codigo_cliente_omie: codigo, cnpj_cpf: "11.222.333/0001-99" })),
    );
    expect(await consultarCreditoOmie(cfg, DOC, { fetcher, esperar })).toEqual({ encontrado: false });
  });

  it("trata a recusa do Omie por documento sem cadastro como não encontrado", async () => {
    const recusa = () =>
      json({ faultstring: "ERROR: Nenhum Cliente cadastrado para o CPF/CNPJ [11.222.333/0001-81] ! - tag: [filtrar_por_cpf_cnpj].", faultcode: "SOAP-ENV:Client-102" }, 500);
    const { fetcher } = omie(semRegistros, recusa);
    expect(await consultarCreditoOmie(cfg, DOC, { fetcher, esperar })).toEqual({ encontrado: false });
  });

  it("devolve não encontrado quando nem cadastro nem títulos existem", async () => {
    const { fetcher, chamadas } = omie(semRegistros, semRegistros);
    expect(await consultarCreditoOmie(cfg, DOC, { fetcher, esperar })).toEqual({ encontrado: false });
    expect(chamadas.some((c) => c.call === "ConsultarCliente")).toBe(false);
  });
});
