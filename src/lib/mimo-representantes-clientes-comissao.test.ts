import { describe, expect, it } from "vitest";
import {
  OBS_FORA_CARTEIRA,
  SEM_REPRESENTANTE,
  csvClientesComissao,
  filtrarClientesComissao,
  montarClientesComissao,
  totaisClientesComissao,
  type LinhaClienteComissao,
} from "./mimo-representantes-clientes-comissao";
import { calcularDesempenhoOmie, normalizarNotasOmie } from "./mimo-representantes-omie";
import {
  PERIODO_OMIE,
  R_SEC,
  R_SP,
  R_SUL,
  U_MANUAL,
  U_PR,
  U_SEM_UF,
  baseSintetica,
  notaSintetica,
} from "./mimo-representantes-omie.fixtures";

// Dados 100% sintéticos.
const U_SEM_VENDA = "30000000-0000-4000-8000-000000000004";
const unidades = [
  { id: U_MANUAL, nome: "Loja Manual", cidade: "Curitiba", uf: "PR", cnpj: "11.222.333/0001-81" },
  { id: U_PR, nome: "Loja Paraná", cidade: "Londrina", uf: "PR", cnpj: "22333444000155" },
  { id: U_SEM_UF, nome: "Loja Sem UF", cidade: "", uf: "", cnpj: "" },
  { id: U_SEM_VENDA, nome: "Loja São Paulo", cidade: "Campinas", uf: "SP", cnpj: "55666777000199" },
];

function omie(unids = unidades) {
  const b = baseSintetica();
  const { notas } = normalizarNotasOmie(
    [
      notaSintetica({ id: 1, cliente: 10, valor: 1000, doc: "11.222.333/0001-81" }), // manual
      notaSintetica({ id: 2, cliente: 20, valor: "2000.10", doc: "22.333.444/0001-55" }), // UF PR
      notaSintetica({ id: 3, cliente: 30, valor: 500, doc: "99888777000166" }), // fora da carteira
      notaSintetica({ id: 4, cliente: 40, valor: 300 }), // sem documento, sem UF
    ],
    PERIODO_OMIE,
  );
  return calcularDesempenhoOmie({
    ...b,
    unidades: unids,
    notas,
    clientesOmie: new Map([
      [20, { codigo: 20, uf: "PR", documento: "22333444000155" }],
      [30, { codigo: 30, uf: "SP", documento: "99888777000166" }],
      [40, { codigo: 40, uf: null, documento: "" }],
    ]),
  });
}

const montar = (o: ReturnType<typeof omie> | null, unids = unidades) => {
  const b = baseSintetica();
  return montarClientesComissao({
    representantes: b.representantes,
    territorios: b.territorios,
    clientes: b.clientes,
    unidades: unids,
    omie: o ? o.clientes : null,
  });
};
const linha = (ls: LinhaClienteComissao[], nome: string) => {
  const l = ls.find((x) => x.nome === nome);
  if (!l) throw Error(`Linha ausente: ${nome}`);
  return l;
};

describe("montarClientesComissao", () => {
  it("sem consulta ao Omie mostra a carteira com representante e % e faturamento nulo", () => {
    const ls = montar(null);
    expect(ls.map((l) => l.nome)).toEqual([
      "Loja Manual",
      "Loja Paraná",
      "Loja São Paulo",
      "Loja Sem UF",
    ]);
    expect(linha(ls, "Loja Manual")).toMatchObject({
      representanteId: R_SEC,
      origem: "manual",
      comissaoBps: 350,
      faturamento: null,
      comissao: null,
    });
    expect(linha(ls, "Loja Paraná")).toMatchObject({ representanteId: R_SUL, origem: "uf" });
    expect(linha(ls, "Loja Sem UF")).toMatchObject({
      representanteId: null,
      representante: "Sem representante",
      motivo: "Cliente sem UF",
      comissaoBps: null,
    });
    expect(totaisClientesComissao(ls)).toMatchObject({ faturamento: 0, comissao: 0, faturados: 0 });
  });

  it("casa carteira x Omie por CNPJ normalizado e reusa a comissão do módulo Omie", () => {
    const o = omie();
    const ls = montar(o);
    const manual = linha(ls, "Loja Manual");
    expect(manual).toMatchObject({
      representanteId: R_SEC,
      origem: "manual",
      documento: "11222333000181",
      faturamento: 100_000,
      comissao: 3_500,
      notas: 1,
      cidade: "Curitiba",
      observacao: null,
    });
    expect(manual.unidade?.id).toBe(U_MANUAL);
    // 2.000,10 × 5% = 100,005 → 100,01 (mesmo valor do módulo Omie).
    const pr = linha(ls, "Loja Paraná");
    expect(pr).toMatchObject({ representanteId: R_SUL, origem: "uf", faturamento: 200_010 });
    expect(pr.comissao).toBe(o.clientes.find((c) => c.cliente === 20)!.comissao);
    expect(pr.comissao).toBe(10_001);
  });

  it("cliente faturado no Omie sem unidade na carteira também aparece", () => {
    const ls = montar(omie());
    const fora = ls.find((l) => l.documento === "99888777000166")!;
    expect(fora).toMatchObject({
      unidade: null,
      representanteId: R_SP,
      origem: "uf",
      uf: "SP",
      faturamento: 50_000,
      comissao: 2_125, // 500,00 × 4,25%
      observacao: OBS_FORA_CARTEIRA,
    });
    const semDoc = ls.find((l) => l.unidade === null && l.documento === "")!;
    expect(semDoc).toMatchObject({
      representanteId: null,
      motivo: "Cliente sem UF válida no Omie",
      faturamento: 30_000,
      comissao: 0,
    });
  });

  it("unidade sem faturamento fica com zero e sem representante mostra o motivo", () => {
    const ls = montar(omie());
    expect(linha(ls, "Loja São Paulo")).toMatchObject({
      representanteId: R_SP,
      origem: "uf",
      comissaoBps: 425,
      faturamento: 0,
      comissao: 0,
      notas: 0,
    });
    expect(linha(ls, "Loja Sem UF")).toMatchObject({
      representanteId: null,
      motivo: "Cliente sem UF",
      faturamento: 0,
    });
    expect(ls).toHaveLength(6);
    // Faturados primeiro, do maior para o menor.
    expect(ls[0].nome).toBe("Loja Paraná");
  });

  it("totais em centavos fecham com o Omie", () => {
    const o = omie();
    const t = totaisClientesComissao(montar(o));
    expect(t).toEqual({
      clientes: 6,
      faturados: 4,
      notas: 4,
      faturamento: 380_010,
      comissao: 3_500 + 10_001 + 2_125,
    });
    expect(t.faturamento).toBe(o.total.faturamento);
  });

  it("mesmo CNPJ em duas unidades não duplica o faturamento", () => {
    const U_FILIAL = "30000000-0000-4000-8000-000000000005";
    const unids = [
      ...unidades,
      {
        id: U_FILIAL,
        nome: "Loja Paraná Filial",
        cidade: "Maringá",
        uf: "PR",
        cnpj: "22333444000155",
      },
    ];
    const ls = montar(omie(unids), unids);
    expect(linha(ls, "Loja Paraná").faturamento).toBe(200_010);
    expect(linha(ls, "Loja Paraná Filial")).toMatchObject({
      faturamento: 0,
      observacao: "Mesmo CNPJ/CPF de Loja Paraná: o faturamento aparece lá.",
    });
    expect(totaisClientesComissao(ls).faturamento).toBe(380_010);
  });

  it("avisa quando o Omie amarrou a outro representante que a carteira", () => {
    // Na carteira a unidade é de SP; no cadastro do Omie o cliente 20 é do PR.
    const unids = unidades.map((u) => (u.id === U_PR ? { ...u, uf: "SP" } : u));
    const l = linha(montar(omie(unids), unids), "Loja Paraná");
    expect(l.representanteId).toBe(R_SUL);
    expect(l.observacao).toMatch(/Na carteira: Rep Sintético SP/);
  });
});

describe("filtros e CSV", () => {
  const ls = montar(omie());
  const filtro = { representante: "", busca: "", soFaturados: false };

  it("filtra por representante, sem representante, busca e só faturados", () => {
    expect(
      filtrarClientesComissao(ls, { ...filtro, representante: SEM_REPRESENTANTE }).map(
        (l) => l.faturamento,
      ),
    ).toEqual([30_000, 0]);
    expect(filtrarClientesComissao(ls, { ...filtro, representante: R_SP })).toHaveLength(2);
    expect(filtrarClientesComissao(ls, { ...filtro, busca: "sao paulo" })[0].nome).toBe(
      "Loja São Paulo",
    );
    expect(filtrarClientesComissao(ls, { ...filtro, busca: "11.222.333" })[0].nome).toBe(
      "Loja Manual",
    );
    expect(filtrarClientesComissao(ls, { ...filtro, busca: "campinas" })).toHaveLength(1);
    const faturados = filtrarClientesComissao(ls, { ...filtro, soFaturados: true });
    expect(faturados).toHaveLength(4);
    expect(totaisClientesComissao(faturados).comissao).toBe(15_626);
  });

  it("CSV neutraliza fórmulas e não leva IDs internos", () => {
    const perigosa = montar(null, [
      { id: U_PR, nome: "=HYPERLINK(1)", cidade: "+Cidade", uf: "PR", cnpj: "22333444000155" },
    ]);
    const csv = csvClientesComissao(perigosa, null);
    expect(csv).toContain(`"'=HYPERLINK(1)"`);
    expect(csv).toContain(`"'+Cidade"`);
    expect(csv).toContain("22.333.444/0001-55");
    expect(csv).not.toContain(U_PR);
    expect(csv).not.toContain(R_SUL);
    const completo = csvClientesComissao(ls, PERIODO_OMIE);
    expect(completo.split("\r\n")).toHaveLength(ls.length + 2);
    expect(completo).toContain('"Total"');
    expect(completo).toContain('"3800,10"');
    expect(completo).toContain('"156,26"');
  });
});
