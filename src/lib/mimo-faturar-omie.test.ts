import { describe, expect, it } from "vitest";
import {
  cruzarNotasPedidos,
  erroEscolhas,
  periodoFaturarOmieSchema,
  periodoFaturarPadrao,
  toleranciaCentavos,
  valorConfere,
  type NotaParaFaturar,
  type PedidoParaFaturar,
} from "./mimo-faturar-omie";

const CNPJ_A = "11222333000181";
const CNPJ_B = "44555666000172";

const pedido = (p: Partial<PedidoParaFaturar> & { id: string }): PedidoParaFaturar => ({
  numero: 1,
  versao: 1,
  cliente: "Cliente sintético",
  documento: CNPJ_A,
  total: 100_000,
  produtos: 90_000,
  bloqueio: null,
  ...p,
});
const nota = (n: Partial<NotaParaFaturar> & { id: number }): NotaParaFaturar => ({
  numero: `1-${n.id}`,
  emissao: "2026-11-10",
  documento: CNPJ_A,
  valor: 100_000,
  ...n,
});

describe("valor", () => {
  it("tolerância é R$ 1,00 ou 0,5%, o que for maior", () => {
    expect(toleranciaCentavos(10_000)).toBe(100);
    expect(toleranciaCentavos(1_000_000)).toBe(5_000);
  });
  it("confere com o total ou com os produtos (NF sem frete)", () => {
    expect(valorConfere(100_050, { total: 100_000, produtos: 90_000 })).toBe(true);
    expect(valorConfere(90_000, { total: 100_000, produtos: 90_000 })).toBe(true);
    expect(valorConfere(95_000, { total: 100_000, produtos: 90_000 })).toBe(false);
    expect(valorConfere(0, { total: 0, produtos: 0 })).toBe(false);
  });
});

describe("cruzarNotasPedidos", () => {
  it("sugere a única NF do mesmo CNPJ com valor que confere", () => {
    const [l] = cruzarNotasPedidos({
      pedidos: [pedido({ id: "p1", documento: "11.222.333/0001-81" })],
      notas: [nota({ id: 1 }), nota({ id: 2, documento: CNPJ_B })],
      faturados: [],
    });
    expect(l.situacao).toBe("pronto");
    expect(l.sugerida).toBe(1);
    expect(l.candidatas.map((c) => c.id)).toEqual([1]);
  });

  it("NF com valor diferente aparece para escolher, sem sugestão", () => {
    const [l] = cruzarNotasPedidos({
      pedidos: [pedido({ id: "p1" })],
      notas: [nota({ id: 1, valor: 70_000 })],
      faturados: [],
    });
    expect(l.situacao).toBe("escolher");
    expect(l.sugerida).toBeNull();
    expect(l.candidatas[0]).toMatchObject({ diferenca: -30_000, confere: false });
  });

  it("dois pedidos iguais do mesmo cliente nunca recebem sugestão", () => {
    const linhas = cruzarNotasPedidos({
      pedidos: [pedido({ id: "p1", numero: 1 }), pedido({ id: "p2", numero: 2 })],
      notas: [nota({ id: 1 })],
      faturados: [],
    });
    expect(linhas.map((l) => [l.situacao, l.sugerida])).toEqual([
      ["escolher", null],
      ["escolher", null],
    ]);
  });

  it("pedidos de valores diferentes do mesmo cliente recebem cada um a sua NF", () => {
    const linhas = cruzarNotasPedidos({
      pedidos: [
        pedido({ id: "p1", numero: 1, total: 50_000, produtos: 50_000 }),
        pedido({ id: "p2", numero: 2, total: 80_000, produtos: 80_000 }),
      ],
      notas: [nota({ id: 1, valor: 80_000 }), nota({ id: 2, valor: 50_000 })],
      faturados: [],
    });
    expect(linhas.map((l) => [l.pedido.id, l.sugerida])).toEqual([
      ["p1", 2],
      ["p2", 1],
    ]);
  });

  it("duas NFs que conferem com o mesmo pedido pedem escolha", () => {
    const [l] = cruzarNotasPedidos({
      pedidos: [pedido({ id: "p1" })],
      notas: [nota({ id: 1 }), nota({ id: 2, emissao: "2026-11-20" })],
      faturados: [],
    });
    expect(l.situacao).toBe("escolher");
  });

  it("NF já usada por pedido faturado não é oferecida de novo", () => {
    const [l] = cruzarNotasPedidos({
      pedidos: [pedido({ id: "p1" })],
      notas: [nota({ id: 1 })],
      faturados: [
        { documento: CNPJ_A, faturadoEm: "2026-11-10", total: 100_000, produtos: 90_000 },
      ],
    });
    expect(l.situacao).toBe("sem_nota");
    expect(l.candidatas).toEqual([]);
  });

  it("pedido sem CNPJ, sem NF ou bloqueado nunca é sugerido", () => {
    const linhas = cruzarNotasPedidos({
      pedidos: [
        pedido({ id: "sem-doc", numero: 1, documento: "" }),
        pedido({ id: "sem-nf", numero: 2, documento: CNPJ_B }),
        pedido({
          id: "pix",
          numero: 3,
          bloqueio: "Confirme o recebimento PIX antes de faturar ou enviar.",
        }),
      ],
      notas: [nota({ id: 1 })],
      faturados: [],
    });
    const porId = Object.fromEntries(linhas.map((l) => [l.pedido.id, l]));
    expect(porId["sem-doc"]).toMatchObject({ situacao: "sem_documento", sugerida: null });
    expect(porId["sem-nf"]).toMatchObject({ situacao: "sem_nota", sugerida: null });
    expect(porId.pix).toMatchObject({ situacao: "bloqueado", sugerida: null });
    expect(porId.pix.candidatas).toHaveLength(1);
  });

  it("pedido bloqueado não impede a sugestão do outro pedido do cliente", () => {
    const linhas = cruzarNotasPedidos({
      pedidos: [
        pedido({ id: "p1", numero: 1 }),
        pedido({ id: "p2", numero: 2, bloqueio: "Pendência" }),
      ],
      notas: [nota({ id: 1 })],
      faturados: [],
    });
    expect(linhas.find((l) => l.pedido.id === "p1")?.sugerida).toBe(1);
  });

  it("ordena prontos primeiro, depois por número", () => {
    const linhas = cruzarNotasPedidos({
      pedidos: [
        pedido({ id: "a", numero: 5, documento: "" }),
        pedido({ id: "b", numero: 9 }),
        pedido({ id: "c", numero: 3, documento: CNPJ_B }),
      ],
      notas: [nota({ id: 1 })],
      faturados: [],
    });
    expect(linhas.map((l) => l.pedido.numero)).toEqual([9, 3, 5]);
  });
});

describe("escolhas e período", () => {
  it("recusa a mesma NF em dois pedidos", () => {
    expect(
      erroEscolhas(
        new Map([
          ["p1", 1],
          ["p2", 1],
        ]),
      ),
    ).toMatch(/mesma NF/);
    expect(
      erroEscolhas(
        new Map([
          ["p1", 1],
          ["p2", 2],
        ]),
      ),
    ).toBeNull();
  });
  it("período de até 92 dias", () => {
    expect(
      periodoFaturarOmieSchema.safeParse({ de: "2026-09-01", ate: "2026-11-30" }).success,
    ).toBe(true);
    expect(
      periodoFaturarOmieSchema.safeParse({ de: "2026-08-01", ate: "2026-11-30" }).success,
    ).toBe(false);
    expect(
      periodoFaturarOmieSchema.safeParse({ de: "2026-11-30", ate: "2026-11-01" }).success,
    ).toBe(false);
  });
  it("padrão são os últimos 60 dias em São Paulo", () => {
    expect(periodoFaturarPadrao(new Date("2026-11-30T15:00:00Z"))).toEqual({
      de: "2026-10-02",
      ate: "2026-11-30",
    });
  });
});
