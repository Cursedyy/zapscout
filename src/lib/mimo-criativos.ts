import { z } from "zod";
import {
  CENAS_CRIATIVO,
  CORES_CRIATIVO,
  IDS_PRODUTOS_CRIATIVO,
  LINHAS_CRIATIVO,
  POSES_CRIATIVO,
  PRODUTOS_CRIATIVO,
  type CenaCriativo,
  type CorCriativo,
  type Criativo,
  type PoseCriativo,
} from "./mimo-criativos-catalogo";
import { ACERVO_CRIATIVOS } from "./mimo-criativos-acervo";

export const PEDIDO_CRIATIVO_MAX = 1000;
const chaves = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as [T, ...T[]];
const linha = (max: number) => z.string().trim().max(max);
const valor = z.string().regex(/^\d{1,3}(\.\d{3})*,\d{2}$/, "preço no formato 129,90");

/** Limites medidos na arte: acima deles o texto fica pequeno demais no celular. */
export const criativoSchema = z
  .object({
    publico: z.enum(["revenda", "consumidor"]),
    cena: z.enum(chaves<CenaCriativo>(CENAS_CRIATIVO)),
    cor: z.enum(chaves<CorCriativo>(CORES_CRIATIVO)),
    pose: z.enum(chaves<PoseCriativo>(POSES_CRIATIVO)).optional(),
    tag: linha(24),
    titulo: z.tuple([linha(22).min(1), linha(22).min(1)]),
    subtitulo: linha(48).min(1),
    cta: linha(20).min(1),
    produtos: z.array(z.enum(IDS_PRODUTOS_CRIATIVO)).min(1).max(12),
    rotulos: z.array(linha(26)).max(3),
    mes: z.union([z.literal(""), z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/)]),
    preco: z
      .object({ de: z.union([z.literal(""), valor]), por: valor })
      .strict()
      .nullable(),
    cenario: linha(400),
    anuncio: z
      .object({ titulo: linha(40).min(1), texto: linha(500).min(1), mensagem: linha(160) })
      .strict(),
  })
  .strict() satisfies z.ZodType<Criativo>;

export const pedidoCriativoSchema = z
  .object({
    pedido: z.string().trim().min(3).max(PEDIDO_CRIATIVO_MAX),
    /** Arte a ajustar; sem ela, a IA cria três opções. */
    base: criativoSchema.optional(),
  })
  .strict();
export const usarCriativoSchema = z.object({ id: z.string().uuid() }).strict();
export const cenarioCriativoSchema = z
  .object({ cenario: z.string().trim().min(5).max(400) })
  .strict();

/** Toda a escrita da arte e do anúncio, menos o cenário (que não aparece como texto). */
const textos = (c: Criativo) =>
  [
    c.tag,
    ...c.titulo,
    c.subtitulo,
    c.cta,
    ...c.rotulos,
    c.anuncio.titulo,
    c.anuncio.texto,
    c.anuncio.mensagem,
  ].join(" \n ");

const PROIBIDO: [RegExp, string][] = [
  [
    /sem\s+a[çc][úu]car|zero\s+a[çc][úu]car/i,
    "só vale 'sem adição de açúcares', nunca 'sem açúcar'",
  ],
  [/alerg[êeé]nic|al[ée]rgic|alergia/i, "não falar de alergia nem alergênicos"],
  [/emagrec|dieta|imunidade|previn|\bcura|nutritiv|saud[áa]ve/i, "não alegar saúde ou nutrição"],
  [
    /mais vendid|n[úu]mero\s*1\b|melhor do brasil|garantid|vende\s+sozinh/i,
    "não prometer venda nem superioridade",
  ],
  [/fr?ete gr[áa]tis|entrega em \d|exclusividade/i, "não prometer frete, prazo ou exclusividade"],
];
const VALOR = /R\$|\d\s*%|\breais\b|pedido m[íi]nimo|\bdesconto/i;
const numeros = (t: string) => t.match(/\d+(?:[.,]\d+)*/g) ?? [];

/** Artes que já existem: servem de inspiração, nunca de cópia (regra do dono, 23/12/2026). */
export const TITULOS_JA_USADOS = ACERVO_CRIATIVOS.map((a) => a.titulo);
const MIUDAS = new Set("mimo para pelo pela com sua seu suas seus nossa nosso mais uma".split(" "));
/**
 * Dois títulos com a mesma chave são o mesmo título: mudar acento, pontuação, ordem, quebra de linha
 * ou uma palavrinha ("na sua", "com a MiMo") não faz um novo.
 */
export function chaveTitulo(titulo: string) {
  const limpo = titulo
    .normalize("NFD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "");
  const fortes = (limpo.match(/[a-z0-9]+/g) ?? []).filter((p) => p.length > 3 && !MIUDAS.has(p));
  return fortes.length > 1
    ? [...new Set(fortes)].sort().join(" ")
    : limpo.replace(/[^a-z0-9]/g, "");
}
const USADOS = new Set(TITULOS_JA_USADOS.map(chaveTitulo));

/** O que o time já fez no gerador. Vazio enquanto a migração 0113 não estiver aplicada. */
export type AprendizadoCriativos = {
  /** Títulos de tudo o que já foi gerado: não voltam. */
  titulos: string[];
  /** Artes que alguém baixou: é o que o time aprova. */
  usadas: Criativo[];
  /** Pedidos de ajuste: o que o time precisou corrigir. */
  ajustes: string[];
};
export const SEM_APRENDIZADO: AprendizadoCriativos = { titulos: [], usadas: [], ajustes: [] };

/**
 * O que o esquema não pega. Preço, desconto e percentual nunca saem para revenda (regra do dono,
 * 02/12/2026); para o consumidor, só com os números que a pessoa escreveu no pedido.
 */
export function problemasDoCriativo(
  c: Criativo,
  pedido: string,
  titulosFeitos: readonly string[] = [],
): string[] {
  const problemas: string[] = [];
  const escrito = textos(c);
  for (const [regra, motivo] of PROIBIDO) if (regra.test(escrito)) problemas.push(motivo);
  const chave = chaveTitulo(c.titulo.join(" "));
  if (USADOS.has(chave) || titulosFeitos.some((t) => chaveTitulo(t) === chave))
    problemas.push("esse título já é de outra arte da MiMo; crie um novo");
  if (c.publico === "revenda") {
    if (c.preco || VALOR.test(escrito))
      problemas.push("arte de revenda não mostra preço, desconto nem percentual");
    if (c.cena === "kit") problemas.push("a cena kit é só para o consumidor");
    if (c.produtos.includes("lancheira")) problemas.push("a lancheira é brinde do consumidor");
  } else {
    const permitidos = new Set(numeros(pedido));
    const usados = [
      ...(c.preco ? [c.preco.de, c.preco.por].filter(Boolean) : []),
      ...[...escrito.matchAll(/R\$\s*(\d[\d.,]*\d|\d)|(\d+(?:,\d+)?)\s*%/g)].map(
        (m) => m[1] ?? m[2],
      ),
    ];
    const inventado = usados.find(
      (n) => !permitidos.has(n) && !permitidos.has(n.replace(/,00$/, "")),
    );
    if (inventado) problemas.push(`o valor ${inventado} não está no pedido`);
    if (!usados.length && VALOR.test(escrito))
      problemas.push("não falar de desconto sem o valor no pedido");
    if (c.preco && c.cena !== "kit") problemas.push("preço só na cena kit");
  }
  if (c.cena === "mascote" && c.titulo.some((t) => t.length > 15))
    problemas.push("na cena mascote cada linha do título vai até 12 letras");
  if (c.cena === "agenda" && !c.mes) problemas.push("a agenda precisa do mes");
  if (c.cena === "kit" && (c.rotulos[1] ?? "").length > 10)
    problemas.push("o selo vai até 10 letras");
  if (c.cena === "rota" && (c.rotulos.length !== 3 || c.rotulos.some((r) => !r || r.length > 18)))
    problemas.push("a rota precisa de 3 paradas de até 18 letras");
  if (c.cena === "linhas") {
    const linhas = new Set(c.produtos.map((p) => LINHAS_CRIATIVO[PRODUTOS_CRIATIVO[p].linha]));
    if (linhas.size < 2 || linhas.size > 4)
      problemas.push("linhas precisa de 2 a 4 linhas de produto");
  } else if (c.cena === "prateleira") {
    if (c.produtos.length < 4 || c.produtos.length > 8)
      problemas.push("a prateleira leva de 4 a 8 produtos");
  } else if (c.produtos.length > 6) problemas.push("use até 6 produtos nesta cena");
  if (c.cena === "vitrine") {
    if (c.produtos.length > 4) problemas.push("a vitrine leva até 4 produtos");
    if (c.rotulos.length > 2 || c.rotulos.some((r) => r.length > 18))
      problemas.push("a vitrine leva até 2 regiões de até 18 letras");
  }
  if (c.cena === "balcao" && c.produtos.length > 3) problemas.push("o balcão leva até 3 produtos");
  return problemas;
}
