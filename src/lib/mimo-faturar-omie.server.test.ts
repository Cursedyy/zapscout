import { describe, expect, it, vi } from "vitest";
import { listarNotasSaidaOmie } from "./mimo-representantes-omie.server";
import { notaSintetica } from "./mimo-representantes-omie.fixtures";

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

describe("listarNotasSaidaOmie", () => {
  it("só lê ListarNF e devolve as NFs válidas com CNPJ normalizado", async () => {
    const chamadas: string[] = [];
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const corpo = JSON.parse(String(init?.body)) as { call: string };
      chamadas.push(`${String(url).split("/api/v1/")[1]}${corpo.call}`);
      return json({
        pagina: 1,
        total_de_paginas: 1,
        total_de_registros: 3,
        nfCadastro: [
          notaSintetica({ id: 1, cliente: 7, valor: 688.39, doc: "11.222.333/0001-81" }),
          notaSintetica({ id: 2, cliente: 7, valor: 100, dCan: "11/11/2026" }),
          notaSintetica({ id: 3, cliente: 8, valor: 50 }),
        ],
      });
    });
    const r = await listarNotasSaidaOmie(
      cfg,
      { de: "2026-11-01", ate: "2026-11-30" },
      { fetcher, esperar: async () => {} },
    );
    expect(chamadas).toEqual(["produtos/nfconsultar/ListarNF"]);
    expect(r.notas).toEqual([
      {
        id: 1,
        numero: "1-1001",
        emissao: "2026-11-10",
        cliente: 7,
        documento: "11222333000181",
        razao: "Cliente Sintético",
        valor: 68839,
      },
      { id: 3, numero: "1-1003", emissao: "2026-11-10", cliente: 8, documento: "", razao: "Cliente Sintético", valor: 5000 },
    ]);
    expect(r.excluidas.cancelada.quantidade).toBe(1);
  });

  it("período sem notas devolve lista vazia", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            faultstring: "ERROR: Não existem registros para a página [1]!",
            faultcode: "SOAP-ENV:Client-5113",
          }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        ),
    );
    const r = await listarNotasSaidaOmie(
      cfg,
      { de: "2026-11-01", ate: "2026-11-30" },
      { fetcher, esperar: async () => {} },
    );
    expect(r.notas).toEqual([]);
  });
});

describe("server function", () => {
  it("o módulo carrega", async () => {
    const modulo = await import("./mimo-faturar-omie.functions");
    expect(modulo.conferirFaturamentoOmieMimo).toBeDefined();
  });
});
