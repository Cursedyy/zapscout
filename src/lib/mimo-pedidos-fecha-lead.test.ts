import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { fechamentoDoLead, primeiroPedidoVendido } from "./mimo-pedidos-confirmados.server";

const pedido = { status: "confirmado", total: 123_456, frete: 0, fretePagador: "mimo", amostra: null };
const lead = { etapa: "em_negociacao", entrada_em: "2026-12-10T12:00:00.000Z" };
const agora = new Date("2026-12-21T18:00:00.000Z");

describe("pedido fecha o lead no CRM", () => {
  it("confirmado leva o lead a pedido_fechado com o valor em reais e a primeira confirmação", () => {
    expect(fechamentoDoLead(pedido, lead, "2026-12-20T15:00:00.000Z", agora)).toEqual({
      etapa: "pedido_fechado", valor_pedido: 1234.56, conversao_em: "2026-12-20T15:00:00.000Z",
    });
  });
  it("faturado, enviado e entregue também fecham; o frete cobrado do cliente fica fora do valor", () => {
    for (const status of ["faturado", "enviado", "entregue"])
      expect(fechamentoDoLead({ ...pedido, status, frete: 3_456, fretePagador: "cliente" }, lead, null, agora))
        .toMatchObject({ etapa: "pedido_fechado", valor_pedido: 1200, conversao_em: agora.toISOString() });
  });
  it("rascunho, aguardando pagamento, cancelado e amostra não mexem no lead", () => {
    for (const status of ["rascunho", "aguardando_pagamento", "cancelado"])
      expect(fechamentoDoLead({ ...pedido, status }, lead, null, agora)).toBeNull();
    expect(fechamentoDoLead({ ...pedido, amostra: "true" }, lead, null, agora)).toBeNull();
  });
  it("lead que já está em pedido_fechado fica como está (recompra)", () => {
    expect(fechamentoDoLead(pedido, { ...lead, etapa: "pedido_fechado" }, null, agora)).toBeNull();
  });
  it("lead perdido que comprou também fecha", () => {
    expect(fechamentoDoLead(pedido, { ...lead, etapa: "perdido" }, null, agora)?.etapa).toBe("pedido_fechado");
  });
  it("a data nunca fica antes da entrada do lead (regra do banco)", () => {
    expect(fechamentoDoLead(pedido, { ...lead, entrada_em: "2026-12-21T10:00:00.000Z" }, "2026-12-20T15:00:00.000Z", agora)?.conversao_em)
      .toBe("2026-12-21T10:00:00.000Z");
  });
});

describe("o lead fecha com o primeiro pedido vendido", () => {
  const base = { total: 100_000, frete: 0, fretePagador: "mimo", amostra: null, updated_at: "2026-12-21T12:00:00.000Z" };
  it("recompra ou 2º pedido salvo depois nunca troca o valor nem a data", () => {
    const pedidos = [
      { ...base, id: "p2", status: "confirmado", total: 120_000 },
      { ...base, id: "p1", status: "faturado", total: 500_000 },
    ];
    const versoes = [
      { pedido_id: "p2", created_at: "2026-12-22T10:00:00.000Z" },
      { pedido_id: "p1", created_at: "2026-12-06T10:00:00.000Z" },
      { pedido_id: "p1", created_at: "2026-12-01T10:00:00.000Z" },
    ];
    expect(primeiroPedidoVendido(pedidos, versoes)).toMatchObject({ pedido: { id: "p1" }, em: "2026-12-01T10:00:00.000Z" });
  });
  it("amostra e cancelado não contam; pedido sem versão usa a última gravação, como o SQL", () => {
    const pedidos = [
      { ...base, id: "a", status: "confirmado", amostra: "true" },
      { ...base, id: "c", status: "cancelado" },
      { ...base, id: "s", status: "confirmado", updated_at: "2026-12-15T09:00:00.000Z" },
    ];
    const versoes = [{ pedido_id: "a", created_at: "2026-12-02T10:00:00.000Z" }, { pedido_id: "c", created_at: "2026-12-03T10:00:00.000Z" }];
    expect(primeiroPedidoVendido(pedidos, versoes)).toMatchObject({ pedido: { id: "s" }, em: "2026-12-15T09:00:00.000Z" });
    expect(primeiroPedidoVendido([pedidos[0], pedidos[1]], versoes)).toBeNull();
  });
});

describe("SQL dos pedidos que já existem", () => {
  it("fecha com o primeiro pedido vendido, ignora amostra e cancelado e pode rodar de novo", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE TABLE public.mimo_leads(id text PRIMARY KEY, empresa_id text, etapa text, valor_pedido numeric(14,2), conversao_em timestamptz, entrada_em timestamptz);
        CREATE TABLE public.mimo_tira_pedidos(id text PRIMARY KEY, empresa_id text, lead_id text, status text, total bigint, frete bigint, documento jsonb, updated_at timestamptz);
        CREATE TABLE public.mimo_tira_versoes(empresa_id text, pedido_id text, snapshot jsonb, created_at timestamptz);
        INSERT INTO public.mimo_leads VALUES
          ('a','e','em_negociacao',NULL,NULL,'2026-12-01'), ('b','e','novo',NULL,NULL,'2026-12-01'),
          ('c','e','novo',NULL,NULL,'2026-12-01'), ('d','e','pedido_fechado',99,'2026-12-02','2026-12-01'),
          ('r','e','em_negociacao',99,'2026-12-02','2026-12-01');
        INSERT INTO public.mimo_tira_pedidos VALUES
          ('p1','e','a','faturado',150000,5000,'{"fretePagador":"cliente"}','2026-12-20'),
          ('p2','e','a','confirmado',80000,0,'{}','2026-12-20'),
          ('p3','e','b','cancelado',50000,0,'{}','2026-12-20'),
          ('p4','e','c','confirmado',30000,0,'{"amostra":true}','2026-12-20'),
          ('p5','e','d','entregue',70000,0,'{}','2026-12-20'),
          ('p6','e','r','confirmado',70000,0,'{}','2026-12-20');
        INSERT INTO public.mimo_tira_versoes VALUES
          ('e','p1','{"status":"rascunho"}','2026-12-03'), ('e','p1','{"status":"confirmado"}','2026-12-05'),
          ('e','p1','{"status":"faturado"}','2026-12-06'), ('e','p2','{"status":"confirmado"}','2026-12-10'),
          ('e','p3','{"status":"confirmado"}','2026-12-04'), ('e','p4','{"status":"confirmado"}','2026-12-04');
      `);
      const sql = readFileSync("docs/migracoes-preparadas/mimo-leads-pedido-fechado.sql", "utf8");
      await db.exec(sql);
      await db.exec(sql);
      const linhas = (await db.query<{ id: string; etapa: string; valor_pedido: string | null; conversao_em: Date | null }>(
        "SELECT id, etapa, valor_pedido, conversao_em FROM public.mimo_leads ORDER BY id")).rows;
      expect(linhas.map((l) => [l.id, l.etapa, l.valor_pedido])).toEqual([
        ["a", "pedido_fechado", "1450.00"], ["b", "novo", null], ["c", "novo", null], ["d", "pedido_fechado", "99.00"],
        ["r", "em_negociacao", "99.00"], // reaberto pela equipe: fica como está
      ]);
      expect(linhas[0].conversao_em?.toISOString().slice(0, 10)).toBe("2026-12-05");
    } finally { await db.close(); }
  });
});
