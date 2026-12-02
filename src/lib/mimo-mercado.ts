import { z } from "zod";

/** Estimativa de mercado com dados públicos do IBGE: consumo domiciliar per capita da POF
 * 2017-2018 (por UF) multiplicado pela população estimada de cada município. Não é venda
 * auditada: cidades da mesma UF recebem o mesmo consumo por pessoa. */
export const CATEGORIAS_MERCADO = [
  {
    id: "mistura_bolo",
    nome: "Misturas de bolo",
    codigoPof: "104485",
    referenciaPof: "16.2.1 Mistura para bolo",
    confianca: "alta",
  },
  {
    id: "geleias",
    nome: "Geleias de fruta",
    codigoPof: "4586",
    referenciaPof: "12.2.6 Doce de fruta em pasta",
    confianca: "media",
  },
  {
    id: "temperos",
    nome: "Temperinhos",
    codigoPof: "4672",
    referenciaPof: "13.2.10 Tempero misto",
    confianca: "media",
  },
  {
    id: "mistura_panqueca",
    nome: "Misturas de panqueca",
    codigoPof: "104486",
    referenciaPof: "16.2.2 Outras misturas industriais",
    confianca: "baixa",
  },
  {
    id: "barrinhas",
    nome: "Barrinhas e lanches doces",
    codigoPof: "4154",
    referenciaPof: "6.3.1 Biscoito doce (aproximação)",
    confianca: "baixa",
  },
  {
    id: "macarrao",
    nome: "Macarrões",
    codigoPof: "4104",
    referenciaPof: "5.3 Massas (inclui lasanha, pastel e pizza)",
    confianca: "media",
  },
  {
    id: "snacks",
    nome: "Snacks",
    codigoPof: "104481",
    referenciaPof: "16.1.8 Salgadinho (aproximação)",
    confianca: "baixa",
  },
] as const;
/** Mercados muito maiores que a linha MiMo (aproximações amplas): ficam fora da seleção inicial. */
export const CATEGORIAS_OPCIONAIS: readonly string[] = ["barrinhas", "macarrao", "snacks"];

export type CategoriaMercado = (typeof CATEGORIAS_MERCADO)[number]["id"];
const IDS_CATEGORIA = CATEGORIAS_MERCADO.map((c) => c.id) as [
  CategoriaMercado,
  ...CategoriaMercado[],
];

export const REGIOES = {
  "1": "Norte",
  "2": "Nordeste",
  "3": "Sudeste",
  "4": "Sul",
  "5": "Centro-Oeste",
} as const;
export const UFS: Record<string, string> = {
  "11": "RO",
  "12": "AC",
  "13": "AM",
  "14": "RR",
  "15": "PA",
  "16": "AP",
  "17": "TO",
  "21": "MA",
  "22": "PI",
  "23": "CE",
  "24": "RN",
  "25": "PB",
  "26": "PE",
  "27": "AL",
  "28": "SE",
  "29": "BA",
  "31": "MG",
  "32": "ES",
  "33": "RJ",
  "35": "SP",
  "41": "PR",
  "42": "SC",
  "43": "RS",
  "50": "MS",
  "51": "MT",
  "52": "GO",
  "53": "DF",
};
const CODIGO_UF = Object.fromEntries(Object.entries(UFS).map(([codigo, sigla]) => [sigla, codigo]));

export const filtroMercadoSchema = z
  .object({
    categorias: z.array(z.enum(IDS_CATEGORIA)).min(1).max(IDS_CATEGORIA.length),
    nivel: z.enum(["regiao", "uf", "cidade"]),
    regiao: z.enum(["1", "2", "3", "4", "5"]).nullable(),
    uf: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .refine((uf) => uf in CODIGO_UF, "UF inválida")
      .nullable(),
    busca: z.string().trim().max(60),
    precoKg: z.number().positive().max(100_000).nullable(),
  })
  .strict();
export type FiltroMercado = z.infer<typeof filtroMercadoSchema>;

export type DadosMercado = {
  anoPof: number;
  anoPopulacao: number;
  kgPerCapita: Record<string, Record<string, number>>;
  municipios: [number, string, number][];
};

export type LinhaMercado = {
  chave: string;
  nome: string;
  regiao: string;
  populacao: number;
  toneladas: number;
  valor: number | null;
};

export const LIMITE_LINHAS = 100;
const semAcento = (texto: string) => texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function calcularMercado(dados: DadosMercado, filtro: FiltroMercado) {
  const categorias = CATEGORIAS_MERCADO.filter((c) => filtro.categorias.includes(c.id));
  const busca = semAcento(filtro.busca);
  const grupos = new Map<string, LinhaMercado>();
  const porCategoria = new Map<string, number>(categorias.map((c) => [c.id, 0]));
  let populacao = 0;

  for (const [codigo, nome, habitantes] of dados.municipios) {
    const codigoUf = String(codigo).slice(0, 2);
    const regiao = codigoUf[0] as keyof typeof REGIOES;
    const uf = UFS[codigoUf];
    if (filtro.regiao && regiao !== filtro.regiao) continue;
    if (filtro.uf && uf !== filtro.uf) continue;
    if (busca && !semAcento(nome).includes(busca)) continue;

    let kg = 0;
    for (const categoria of categorias) {
      const kgCategoria = habitantes * (dados.kgPerCapita[categoria.codigoPof]?.[codigoUf] ?? 0);
      porCategoria.set(categoria.id, (porCategoria.get(categoria.id) ?? 0) + kgCategoria);
      kg += kgCategoria;
    }
    populacao += habitantes;

    const [chave, rotulo] =
      filtro.nivel === "regiao"
        ? [regiao, REGIOES[regiao]]
        : filtro.nivel === "uf"
          ? [uf, uf]
          : [String(codigo), `${nome} - ${uf}`];
    const linha = grupos.get(chave) ?? {
      chave,
      nome: rotulo,
      regiao: REGIOES[regiao],
      populacao: 0,
      toneladas: 0,
      valor: null,
    };
    grupos.set(chave, {
      ...linha,
      populacao: linha.populacao + habitantes,
      toneladas: linha.toneladas + kg / 1000,
    });
  }

  const valorDe = (toneladas: number) =>
    filtro.precoKg === null ? null : toneladas * 1000 * filtro.precoKg;
  const ordenadas = [...grupos.values()].sort((a, b) => b.toneladas - a.toneladas);
  const toneladas = ordenadas.reduce((soma, linha) => soma + linha.toneladas, 0);

  return {
    anoPof: dados.anoPof,
    anoPopulacao: dados.anoPopulacao,
    total: { populacao, toneladas, valor: valorDe(toneladas), linhas: ordenadas.length },
    linhas: ordenadas
      .slice(0, LIMITE_LINHAS)
      .map((linha) => ({ ...linha, valor: valorDe(linha.toneladas) })),
    porCategoria: categorias.map((c) => {
      const t = (porCategoria.get(c.id) ?? 0) / 1000;
      return {
        id: c.id,
        nome: c.nome,
        referenciaPof: c.referenciaPof,
        confianca: c.confianca,
        toneladas: t,
        valor: valorDe(t),
      };
    }),
  };
}
export type ResultadoMercado = ReturnType<typeof calcularMercado>;

// ---------------------------------------------------------------- produtos do catálogo
/** A primeira regra que casa vence; a linha (categoria do cadastro) é lida antes do nome. */
const REGRAS_PRODUTO: [RegExp, CategoriaMercado][] = [
  [/geleia/, "geleias"],
  [/temper/, "temperos"],
  [/panqueca/, "mistura_panqueca"],
  [/macarr|massa/, "macarrao"],
  [/snack|salgadinho|chips/, "snacks"],
  [/barrinha|barra/, "barrinhas"],
  [/bol(o|inho)/, "mistura_bolo"],
];
/** Categoria de mercado de um produto pelo que está no cadastro; sem correspondência, null (nunca chutada). */
export function categoriaMercadoDoProduto(p: { nome: string; categoria: string }) {
  for (const texto of [p.categoria, p.nome].map(semAcento))
    for (const [regra, id] of REGRAS_PRODUTO) if (regra.test(texto)) return id;
  return null;
}
export type ProdutoMercado = {
  codigo: string;
  nome: string;
  linha: string;
  categoria: CategoriaMercado | null;
  /** Preço de tabela em R$ por kg; null sem preço ou peso confirmados. */
  precoKg: number | null;
};
/** Produtos ativos do catálogo com a categoria de mercado de cada um, na ordem do cadastro. */
export function produtosMercado(
  catalogo: {
    codigo: string;
    nome: string;
    categoria: string;
    ativo: boolean;
    preco: number | null;
    pesoG: number | null;
  }[],
): ProdutoMercado[] {
  return catalogo
    .filter((p) => p.ativo)
    .map((p) => ({
      codigo: p.codigo,
      nome: p.nome,
      linha: p.categoria.trim(),
      categoria: categoriaMercadoDoProduto(p),
      precoKg:
        p.preco !== null && p.pesoG ? Math.round((p.preco / p.pesoG) * 1000) / 100 : null,
    }));
}
