import { describe, expect, it, vi } from "vitest";
import {
  capitalEmCentavos,
  consultasManuais,
  empresaDaBrasilApi,
  empresaDaReceitaWs,
  formatoCnae,
  historicoPedidosDoDocumento,
  parecerCredito,
  sancoesDaTransparencia,
  type EmpresaReceita,
  type EntradaParecer,
} from "./mimo-credito-fontes";
import {
  MENSAGEM_TRANSPARENCIA_SEM_CHAVE,
  URL_BRASILAPI,
  URL_RECEITAWS,
  consultarReceita,
  consultarSancoes,
} from "./mimo-credito-fontes.server";
import type { ResultadoCredito } from "./mimo-credito";

// Dados sintéticos (CNPJ de exemplo com dígitos válidos), nunca de clientes reais.
const CNPJ = "11222333000181";
const brasilApi = {
  cnpj: CNPJ,
  razao_social: "EMPORIO EXEMPLO LTDA",
  nome_fantasia: "EMPORIO EXEMPLO",
  descricao_situacao_cadastral: "ATIVA",
  data_inicio_atividade: "2020-03-10",
  capital_social: 50000,
  cnae_fiscal: 4729699,
  cnae_fiscal_descricao: "Comércio varejista de produtos alimentícios",
  cnaes_secundarios: [{ codigo: 0, descricao: "" }],
  porte: "MICRO EMPRESA",
  natureza_juridica: "Sociedade Empresária Limitada",
  identificador_matriz_filial: 1,
  opcao_pelo_simples: true,
  opcao_pelo_mei: false,
  descricao_tipo_de_logradouro: "RUA",
  logradouro: "DAS FLORES",
  numero: "10",
  complemento: "",
  bairro: "CENTRO",
  municipio: "PELOTAS",
  uf: "rs",
  cep: "96010000",
  ddd_telefone_1: "5332220000",
  email: "CONTATO@EXEMPLO.COM",
  qsa: [
    {
      nome_socio: "FULANA DE TAL",
      qualificacao_socio: "Sócio-Administrador",
      data_entrada_sociedade: "2020-03-10",
    },
  ],
};
const receitaWs = {
  status: "OK",
  cnpj: "11.222.333/0001-81",
  nome: "EMPORIO EXEMPLO LTDA",
  fantasia: "",
  situacao: "BAIXADA",
  abertura: "10/03/2020",
  capital_social: "50000.00",
  atividade_principal: [{ code: "47.29-6-99", text: "Comércio varejista" }],
  atividades_secundarias: [{ code: "00.00-0-00", text: "Não informada" }],
  porte: "ME",
  natureza_juridica: "206-2 - Sociedade Empresária Limitada",
  tipo: "MATRIZ",
  simples: { optante: true },
  simei: { optante: false },
  logradouro: "RUA DAS FLORES",
  numero: "10",
  bairro: "CENTRO",
  municipio: "PELOTAS",
  uf: "RS",
  cep: "96.010-000",
  qsa: [{ nome: "FULANA DE TAL", qual: "49-Sócio-Administrador" }],
};

const empresa = (mudar: Partial<EmpresaReceita> = {}): EmpresaReceita => ({
  ...(empresaDaBrasilApi(brasilApi) as EmpresaReceita),
  ...mudar,
});
const omieResultado = (mudar: Partial<ResultadoCredito> = {}): ResultadoCredito => ({
  documento: "11.222.333/0001-81",
  nome: "EMPORIO EXEMPLO LTDA",
  situacao: "liberado",
  bloqueado: false,
  inativo: false,
  limite: null,
  emAberto: 0,
  vencido: 0,
  aVencer: 0,
  disponivel: null,
  titulosEmAberto: 0,
  titulosVencidos: 0,
  maiorAtrasoDias: 0,
  titulos: [],
  titulosOmitidos: 0,
  ignorados: 0,
  consultadoEm: "2026-12-03T12:00:00.000Z",
  ...mudar,
});
const painelVazio = {
  estado: "ok" as const,
  dados: { pedidos: 0, comprados: 0, valorComprado: 0, cancelados: 0, emAndamento: 0, ultimos: [] },
};
const entrada = (mudar: Partial<EntradaParecer> = {}): EntradaParecer => ({
  documento: CNPJ,
  valor: null,
  cepEntrega: null,
  hoje: "2026-12-03",
  receita: { estado: "ok", dados: empresa() },
  sancoes: { estado: "ok", dados: [] },
  omie: { estado: "ok", dados: { encontrado: false } },
  painel: painelVazio,
  ...mudar,
});

describe("leitura da Receita", () => {
  it("lê a BrasilAPI", () => {
    const e = empresaDaBrasilApi(brasilApi)!;
    expect(e).toMatchObject({
      cnpj: CNPJ,
      ativa: true,
      abertura: "2020-03-10",
      capitalSocial: 5_000_000,
      atividadePrincipal: { codigo: "4729-6/99" },
      atividadesSecundarias: [],
      matriz: true,
      simples: true,
      mei: false,
      email: "contato@exemplo.com",
      fonte: "BrasilAPI",
    });
    expect(e.endereco).toMatchObject({ logradouro: "RUA DAS FLORES", uf: "RS", cep: "96010000" });
    expect(e.socios).toEqual([
      { nome: "FULANA DE TAL", qualificacao: "Sócio-Administrador", desde: "2020-03-10" },
    ]);
  });

  it("recusa resposta sem razão social ou CNPJ", () => {
    expect(empresaDaBrasilApi({ cnpj: CNPJ })).toBeNull();
    expect(empresaDaBrasilApi({ message: "CNPJ não encontrado" })).toBeNull();
    expect(empresaDaBrasilApi("x")).toBeNull();
  });

  it("lê a ReceitaWS e ignora atividade zerada", () => {
    const e = empresaDaReceitaWs(receitaWs)!;
    expect(e).toMatchObject({
      cnpj: CNPJ,
      situacao: "BAIXADA",
      ativa: false,
      abertura: "2020-03-10",
      capitalSocial: 5_000_000,
      atividadesSecundarias: [],
      naturezaJuridica: "Sociedade Empresária Limitada",
      fonte: "ReceitaWS",
    });
    expect(e.socios[0]).toEqual({
      nome: "FULANA DE TAL",
      qualificacao: "Sócio-Administrador",
      desde: null,
    });
    expect(empresaDaReceitaWs({ status: "ERROR", message: "CNPJ inválido" })).toBeNull();
  });

  it("converte capital e CNAE", () => {
    expect(capitalEmCentavos("1.234,56")).toBe(123456);
    expect(capitalEmCentavos("1234.5")).toBe(123450);
    expect(capitalEmCentavos(10)).toBe(1000);
    expect(capitalEmCentavos("abc")).toBeNull();
    expect(capitalEmCentavos(-1)).toBeNull();
    expect(formatoCnae("47.29-6-99")).toBe("4729-6/99");
    expect(formatoCnae("111301")).toBe("0111-3/01");
  });
});

describe("sanções", () => {
  const registro = (codigo: string, fim = "") => ({
    tipoSancao: { descricaoResumida: "Impedimento de licitar" },
    orgaoSancionador: { nome: "Prefeitura X" },
    dataInicioSancao: "01/02/2025",
    dataFimSancao: fim,
    sancionado: { codigoFormatado: codigo },
  });
  it("só aceita o CNPJ idêntico quando ele vem completo", () => {
    const lista = sancoesDaTransparencia(
      "CEIS",
      [registro("11.222.333/0001-81", "01/02/2026"), registro("11.222.333/0002-62")],
      CNPJ,
    );
    expect(lista).toEqual([
      {
        cadastro: "CEIS",
        tipo: "Impedimento de licitar",
        orgao: "Prefeitura X",
        inicio: "2025-02-01",
        fim: "2026-02-01",
      },
    ]);
  });
  it("aceita documento mascarado (CPF) e recusa formato inesperado", () => {
    expect(
      sancoesDaTransparencia("CNEP", [registro("***.456.789-**")], "12345678909"),
    ).toHaveLength(1);
    expect(() => sancoesDaTransparencia("CEIS", { erro: 1 }, CNPJ)).toThrow(/formato inesperado/);
  });
});

describe("pedidos do painel", () => {
  it("conta só o mesmo documento e ignora rascunhos", () => {
    const linha = (numero: number, status: string, cnpj: string, total = 100_000) => ({
      numero,
      status,
      total,
      created_at: `2026-11-${10 + numero}T12:00:00Z`,
      documento: { faturamento: { cnpj } },
    });
    const h = historicoPedidosDoDocumento(
      [
        linha(1, "faturado", "11.222.333/0001-81"),
        linha(2, "entregue", CNPJ, 50_000),
        linha(3, "cancelado", CNPJ),
        linha(4, "confirmado", CNPJ),
        linha(5, "rascunho", CNPJ),
        linha(6, "faturado", "99888777000100"),
        { numero: "x" },
      ],
      CNPJ,
    );
    expect(h).toMatchObject({
      pedidos: 4,
      comprados: 2,
      valorComprado: 150_000,
      cancelados: 1,
      emAndamento: 1,
    });
    expect(h.ultimos.map((p) => p.numero)).toEqual([4, 3, 2, 1]);
  });
});

describe("parecer", () => {
  it("risco baixo na primeira compra pede aprovação do Financeiro", () => {
    const p = parecerCredito(entrada());
    expect(p.nivel).toBe("baixo");
    expect(p.primeiraCompra).toBe(true);
    expect(p.recomendacao.titulo).toMatch(/aprovação do Financeiro/);
  });

  it("cliente recorrente sem pendência tem boleto liberado pela política", () => {
    const p = parecerCredito(
      entrada({
        omie: { estado: "ok", dados: { encontrado: true, resultado: omieResultado() } },
        painel: {
          estado: "ok",
          dados: { ...painelVazio.dados, pedidos: 2, comprados: 2, valorComprado: 300_000 },
        },
      }),
    );
    expect(p).toMatchObject({ nivel: "baixo", primeiraCompra: false });
    expect(p.recomendacao.titulo).toBe("Boleto liberado pela política");
  });

  it("empresa inativa, nova, com sanção vigente ou atraso no Omie é risco alto", () => {
    expect(
      parecerCredito(
        entrada({
          receita: { estado: "ok", dados: empresa({ ativa: false, situacao: "BAIXADA" }) },
        }),
      ).nivel,
    ).toBe("alto");
    expect(
      parecerCredito(
        entrada({ receita: { estado: "ok", dados: empresa({ abertura: "2026-10-01" }) } }),
      ).nivel,
    ).toBe("alto");
    const sancao = {
      cadastro: "CEIS" as const,
      tipo: "x",
      orgao: "y",
      inicio: "2025-01-01",
      fim: null,
    };
    expect(parecerCredito(entrada({ sancoes: { estado: "ok", dados: [sancao] } })).nivel).toBe(
      "alto",
    );
    const atraso = omieResultado({
      vencido: 10_000,
      titulosVencidos: 1,
      maiorAtrasoDias: 12,
      emAberto: 10_000,
    });
    const p = parecerCredito(
      entrada({ omie: { estado: "ok", dados: { encontrado: true, resultado: atraso } } }),
    );
    expect(p.nivel).toBe("alto");
    expect(p.recomendacao.titulo).toBe("Vender só com Pix ou cartão");
  });

  it("sinais de atenção: empresa de menos de 1 ano, capital baixo, MEI, atividade, CEP e cancelamentos", () => {
    const p = parecerCredito(
      entrada({
        valor: 800_000,
        cepEntrega: "01001000",
        receita: {
          estado: "ok",
          dados: empresa({
            abertura: "2026-05-01",
            capitalSocial: 100_000,
            mei: true,
            atividadePrincipal: { codigo: "6201-5/01", descricao: "Desenvolvimento de software" },
            atividadesSecundarias: [],
          }),
        },
        painel: { estado: "ok", dados: { ...painelVazio.dados, pedidos: 1, cancelados: 1 } },
      }),
    );
    expect(p.nivel).toBe("atencao");
    const textos = p.sinais
      .filter((s) => s.nivel === "atencao")
      .map((s) => s.texto)
      .join(" | ");
    expect(textos).toMatch(/menos de 1 ano/);
    expect(textos).toMatch(/Capital social/);
    expect(textos).toMatch(/MEI/);
    expect(textos).toMatch(/comércio ou alimentação/);
    expect(textos).toMatch(/CEP de entrega diferente/);
    expect(textos).toMatch(/cancelado/);
    expect(p.recomendacao.titulo).toBe("Preferir Pix ou cartão");
  });

  it("atividade secundária de alimentos basta; pedido acima do disponível no Omie é atenção", () => {
    const p = parecerCredito(
      entrada({
        valor: 200_000,
        receita: {
          estado: "ok",
          dados: empresa({
            atividadePrincipal: { codigo: "6201-5/01", descricao: "Software" },
            atividadesSecundarias: [{ codigo: "4721-1/04", descricao: "Doces" }],
          }),
        },
        omie: {
          estado: "ok",
          dados: {
            encontrado: true,
            resultado: omieResultado({ limite: 300_000, emAberto: 150_000, disponivel: 150_000 }),
          },
        },
      }),
    );
    expect(p.sinais.some((s) => /comércio ou alimentação/.test(s.texto))).toBe(false);
    expect(p.sinais.some((s) => s.nivel === "atencao" && /crédito disponível/.test(s.texto))).toBe(
      true,
    );
  });

  it("CPF e fontes fora do ar viram informação, sem inventar risco", () => {
    const p = parecerCredito(
      entrada({
        documento: "12345678909",
        receita: null,
        sancoes: { estado: "indisponivel", motivo: "sem chave" },
        omie: null,
        painel: { estado: "erro", motivo: "falhou" },
      }),
    );
    expect(p.nivel).toBe("baixo");
    expect(p.primeiraCompra).toBeNull();
    expect(p.sinais.every((s) => s.nivel === "info")).toBe(true);
    expect(p.sinais[0].texto).toMatch(/Pessoa física/);
  });

  it("consultas manuais trazem o documento formatado", () => {
    const c = consultasManuais(CNPJ);
    expect(c.map((x) => x.titulo)).toContain("Dívida ativa da União (PGFN)");
    expect(
      c.every((x) => x.documento === "11.222.333/0001-81" && x.url.startsWith("https://")),
    ).toBe(true);
    expect(consultasManuais("12345678909")[1].url).toMatch(/\/PF\//);
  });
});

describe("consultas no servidor", () => {
  const resposta = (status: number, corpo: unknown) =>
    new Response(JSON.stringify(corpo), {
      status,
      headers: { "content-type": "application/json" },
    });

  it("usa a BrasilAPI com redirect manual", async () => {
    const fetcher = vi.fn(async () => resposta(200, brasilApi));
    const r = await consultarReceita(CNPJ, { fetcher: fetcher as unknown as typeof fetch });
    expect(r.estado).toBe("ok");
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(URL_BRASILAPI + CNPJ);
    expect(init.redirect).toBe("manual");
  });

  it("cai na ReceitaWS quando a BrasilAPI falha, mas não quando ela diz 404", async () => {
    const reserva = vi.fn(async (url: string) =>
      url.startsWith(URL_BRASILAPI) ? resposta(502, {}) : resposta(200, receitaWs),
    );
    const r = await consultarReceita(CNPJ, { fetcher: reserva as unknown as typeof fetch });
    expect(r).toMatchObject({ estado: "ok", dados: { fonte: "ReceitaWS" } });
    expect((reserva.mock.calls[1] as unknown as [string])[0]).toBe(URL_RECEITAWS + CNPJ);

    const naoExiste = vi.fn(async () => resposta(404, { message: "não encontrado" }));
    const r2 = await consultarReceita(CNPJ, { fetcher: naoExiste as unknown as typeof fetch });
    expect(r2).toEqual({ estado: "erro", motivo: "CNPJ não encontrado na Receita Federal." });
    expect(naoExiste).toHaveBeenCalledTimes(1);
  });

  it("explica quando as duas fontes falham", async () => {
    const fora = vi.fn(async (url: string) => {
      if (url.startsWith(URL_BRASILAPI)) throw Error("rede");
      return resposta(429, {});
    });
    const r = await consultarReceita(CNPJ, { fetcher: fora as unknown as typeof fetch });
    expect(r.estado).toBe("erro");
    if (r.estado === "erro")
      expect(r.motivo).toMatch(/BrasilAPI: sem resposta.*ReceitaWS: limite de consultas/);
  });

  it("sanções sem chave não chamam a rede; com chave enviam o cabeçalho", async () => {
    const fetcher = vi.fn(async () => resposta(200, []));
    expect(
      await consultarSancoes(CNPJ, { fetcher: fetcher as unknown as typeof fetch, env: {} }),
    ).toEqual({
      estado: "indisponivel",
      motivo: MENSAGEM_TRANSPARENCIA_SEM_CHAVE,
    });
    expect(fetcher).not.toHaveBeenCalled();

    const r = await consultarSancoes(CNPJ, {
      fetcher: fetcher as unknown as typeof fetch,
      env: { MIMO_TRANSPARENCIA_TOKEN: " chave " },
    });
    expect(r).toEqual({ estado: "ok", dados: [] });
    const urls = fetcher.mock.calls.map((c) => (c as unknown as [string])[0]);
    expect(urls).toEqual([
      `https://api.portaldatransparencia.gov.br/api-de-dados/ceis?codigoSancionado=${CNPJ}&pagina=1`,
      `https://api.portaldatransparencia.gov.br/api-de-dados/cnep?codigoSancionado=${CNPJ}&pagina=1`,
    ]);
    const init = (fetcher.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)["chave-api-dados"]).toBe("chave");
  });

  it("chave recusada vira indisponível", async () => {
    const fetcher = vi.fn(async () => resposta(401, {}));
    const r = await consultarSancoes(CNPJ, {
      fetcher: fetcher as unknown as typeof fetch,
      env: { MIMO_TRANSPARENCIA_TOKEN: "x" },
    });
    expect(r).toMatchObject({ estado: "indisponivel" });
  });
});

describe("PDF da consulta", () => {
  it("gera um PDF com todas as seções", async () => {
    const { pdfConsultaPreVenda } = await import("./mimo-credito-fontes-pdf");
    const e = entrada({
      valor: 350_000,
      cepEntrega: "96010000",
      omie: {
        estado: "ok",
        dados: { encontrado: true, resultado: omieResultado({ limite: 500_000 }) },
      },
    });
    const blob = await pdfConsultaPreVenda(
      {
        documento: CNPJ,
        consultadoEm: "2026-12-03T15:00:00.000Z",
        receita: e.receita,
        sancoes: { estado: "ok", dados: [] },
        omie: e.omie,
        painel: e.painel,
        parecer: parecerCredito(e),
      },
      { valor: 350_000, cepEntrega: "96010000" },
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1000);
  });
});
