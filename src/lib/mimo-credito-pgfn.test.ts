import { describe, expect, it, vi } from "vitest";
import {
  acumularPgfn,
  cabecalhoPgfn,
  caminhoDoFragmento,
  dividaNoFragmento,
  linhaDoFragmento,
  manifestoPgfn,
  referenciaLegivel,
  registroPgfn,
  type AcumuladoPgfn,
} from "./mimo-pgfn-dados";
import { parecerCredito, raizFormatada, type EntradaParecer } from "./mimo-credito-fontes";
import { URL_DADOS_PGFN, consultarDividaAtiva } from "./mimo-credito-fontes.server";

// Linhas no formato dos dados abertos da PGFN, com CNPJs e nomes sintéticos.
const CABECALHO =
  "CPF_CNPJ;TIPO_PESSOA;TIPO_DEVEDOR;NOME_DEVEDOR;UF_DEVEDOR;UNIDADE_RESPONSAVEL;ENTIDADE_RESPONSAVEL;UNIDADE_INSCRICAO;NUMERO_INSCRICAO;TIPO_SITUACAO_INSCRICAO;SITUACAO_INSCRICAO;RECEITA_PRINCIPAL;DATA_INSCRICAO;INDICADOR_AJUIZADO;VALOR_CONSOLIDADO";
const linha = (
  doc: string,
  nome: string,
  tipo: string,
  data: string,
  ajuiz: string,
  valor: string,
) =>
  `${doc};Pessoa jurídica;Principal;${nome};RS;RS;PGFN;4ª REGIÃO;FGRS1;${tipo};X;Contribuições FGTS;${data};${ajuiz};${valor}`;
const CNPJ = "11222333000181";

describe("formato da base da PGFN", () => {
  const cab = cabecalhoPgfn(CABECALHO);

  it("lê a linha da PGFN, inclusive nome com ponto e vírgula", () => {
    expect(
      registroPgfn(
        linha(
          "11.222.333/0002-62",
          "EMPRESA; SINTETICA LTDA",
          "Em cobrança",
          "21/12/2022",
          "SIM",
          "52689.29",
        ),
        cab,
      ),
    ).toEqual({
      raiz: "11222333",
      emCobranca: true,
      valor: 5_268_929,
      ajuizada: true,
      data: 20221221,
    });
    expect(
      registroPgfn(linha("11.222.333/0001-81", "X", "Benefício Fiscal", "", "NAO", "10"), cab),
    ).toMatchObject({ emCobranca: false, valor: 1000, ajuizada: false, data: 0 });
  });

  it("ignora CPF mascarado e linhas quebradas", () => {
    expect(
      registroPgfn(
        "XXX123.456XX;Pessoa física;Principal;FULANO;RS;RS;PGFN;X;X;Em cobrança;X;X;01/01/2020;NAO;10.00",
        cab,
      ),
    ).toBeNull();
    expect(registroPgfn("11.222.333/0001-81;curta", cab)).toBeNull();
    expect(() => cabecalhoPgfn("CPF_CNPJ;NOME")).toThrow(/sem a coluna/);
  });

  it("agrega por raiz e lê de volta do fragmento", () => {
    const mapa = new Map<string, AcumuladoPgfn>();
    const add = (l: string, s: "SIDA" | "PREV" | "FGTS") =>
      acumularPgfn(mapa, registroPgfn(l, cab)!, s);
    add(linha("11.222.333/0001-81", "A", "Em cobrança", "10/05/2021", "NAO", "100.00"), "SIDA");
    add(linha("11.222.333/0002-62", "A", "Em cobrança", "01/02/2019", "SIM", "50.50"), "FGTS");
    add(
      linha("11.222.333/0001-81", "A", "Benefício Fiscal", "01/01/2015", "NAO", "999.99"),
      "SIDA",
    );
    add(linha("99.888.777/0001-00", "B", "Garantia", "03/03/2023", "NAO", "1.00"), "PREV");
    const texto = [...mapa.keys()]
      .sort()
      .map((r) => linhaDoFragmento(r, mapa.get(r)!))
      .join("\n");
    expect(texto).toBe("11222333;2;15050;1;99999;1;20190201;SF\n99888777;0;0;1;100;0;20230303;P");
    expect(dividaNoFragmento(texto, "11222333")).toEqual({
      raiz: "11222333",
      cobranca: { inscricoes: 2, valor: 15_050 },
      negociada: { inscricoes: 1, valor: 99_999 },
      ajuizadas: 1,
      desde: "2019-02-01",
      sistemas: ["SIDA", "FGTS"],
    });
    expect(dividaNoFragmento(texto, "99888777")?.cobranca.inscricoes).toBe(0);
    expect(dividaNoFragmento(texto, "11222334")).toBeNull();
    expect(() => dividaNoFragmento(texto + "\n12345678;x", "12345678")).toThrow(/ilegível/);
  });

  it("fragmento, manifesto e referência", () => {
    expect(caminhoDoFragmento("11222333")).toBe("pj/1122.csv");
    expect(() => dividaNoFragmento("", "123")).toThrow(/inválida/);
    expect(() => manifestoPgfn({ versao: 2 })).toThrow(/inesperado/);
    expect(
      manifestoPgfn({
        versao: 1,
        trimestre: "2026_trimestre_03",
        referencia: "202609",
        geradoEm: "2026-12-03T00:00:00Z",
        empresas: 2,
      }).referencia,
    ).toBe("202609");
    expect(referenciaLegivel("202609")).toBe("09/2026");
    expect(raizFormatada("11222333")).toBe("11.222.333");
  });
});

describe("consulta da dívida ativa no servidor", () => {
  const manifesto = {
    versao: 1,
    trimestre: "2026_trimestre_03",
    referencia: "202609",
    geradoEm: "2026-12-03T00:00:00Z",
    empresas: 2,
  };
  const servidor = (fragmento: { status: number; corpo?: string }, statusManifesto = 200) =>
    vi.fn(async (url: string) =>
      url.endsWith("manifesto.json")
        ? new Response(JSON.stringify(manifesto), { status: statusManifesto })
        : new Response(fragmento.corpo ?? "", { status: fragmento.status }),
    );

  it("lê só o fragmento da raiz, sem mandar o CNPJ na URL", async () => {
    const f = servidor({ status: 200, corpo: "11222333;3;123456;0;0;2;20200101;S\n" });
    const r = await consultarDividaAtiva(CNPJ, { fetcher: f as unknown as typeof fetch });
    expect(r).toMatchObject({
      estado: "ok",
      dados: { referencia: "202609", raiz: "11222333", divida: { ajuizadas: 2 } },
    });
    const urls = f.mock.calls.map((c) => (c as unknown as [string])[0]);
    expect(urls).toEqual([`${URL_DADOS_PGFN}manifesto.json`, `${URL_DADOS_PGFN}pj/1122.csv`]);
    expect(urls.join(" ")).not.toContain("11222333");
    const init = (f.mock.calls[1] as unknown as [string, RequestInit])[1];
    expect(init.redirect).toBe("manual");
  });

  it("raiz ausente ou fragmento inexistente = nada inscrito; sem base = indisponível", async () => {
    const vazio = await consultarDividaAtiva(CNPJ, {
      fetcher: servidor({
        status: 200,
        corpo: "11222334;1;1;0;0;0;;S\n",
      }) as unknown as typeof fetch,
    });
    expect(vazio).toMatchObject({ estado: "ok", dados: { divida: null } });
    const semFragmento = await consultarDividaAtiva(CNPJ, {
      fetcher: servidor({ status: 404 }) as unknown as typeof fetch,
    });
    expect(semFragmento).toMatchObject({ estado: "ok", dados: { divida: null } });
    const semBase = await consultarDividaAtiva(CNPJ, {
      fetcher: servidor({ status: 200 }, 404) as unknown as typeof fetch,
    });
    expect(semBase).toMatchObject({ estado: "indisponivel" });
    const fora = await consultarDividaAtiva(CNPJ, {
      fetcher: servidor({ status: 500 }) as unknown as typeof fetch,
    });
    expect(fora).toMatchObject({ estado: "erro", motivo: /base da PGFN/ });
  });
});

describe("dívida ativa no parecer", () => {
  const entrada = (pgfn: EntradaParecer["pgfn"]): EntradaParecer => ({
    documento: CNPJ,
    valor: null,
    cepEntrega: null,
    hoje: "2026-12-03",
    receita: null,
    pgfn,
    omie: null,
    painel: { estado: "erro", motivo: "sintético" },
    biro: null,
  });
  const divida = (cob: number, neg: number) => ({
    estado: "ok" as const,
    dados: {
      referencia: "202609",
      raiz: "11222333",
      divida: {
        raiz: "11222333",
        cobranca: { inscricoes: cob, valor: cob * 100_000 },
        negociada: { inscricoes: neg, valor: neg * 50_000 },
        ajuizadas: cob ? 1 : 0,
        desde: "2020-01-01",
        sistemas: ["SIDA" as const],
      },
    },
  });

  it("em cobrança é risco alto; só parcelada é atenção; nada inscrito é ok", () => {
    const cobranca = parecerCredito(entrada(divida(2, 1)));
    expect(cobranca.nivel).toBe("alto");
    expect(cobranca.sinais.find((s) => s.nivel === "alto")?.texto).toMatch(
      /2 inscrição\(ões\) em cobrança.*1 ajuizada.*tributos federais.*09\/2026/,
    );
    expect(parecerCredito(entrada(divida(0, 3))).nivel).toBe("atencao");
    const limpo = parecerCredito(
      entrada({ estado: "ok", dados: { referencia: "202609", raiz: "11222333", divida: null } }),
    );
    expect(limpo.nivel).toBe("baixo");
    expect(limpo.sinais.some((s) => s.nivel === "ok" && /Nada inscrito/.test(s.texto))).toBe(true);
    const fora = parecerCredito(entrada({ estado: "indisponivel", motivo: "sem base" }));
    expect(fora.nivel).toBe("baixo");
    expect(fora.sinais.some((s) => s.nivel === "info" && /sem base/.test(s.texto))).toBe(true);
  });
});
