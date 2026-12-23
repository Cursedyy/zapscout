import { z } from "zod";
import {
  CENAS_CRIATIVO,
  CORES_CRIATIVO,
  IDS_PRODUTOS_CRIATIVO,
  LINHAS_CRIATIVO,
  PRODUTOS_CRIATIVO,
  type CenaCriativo,
  type CorCriativo,
  type Criativo,
} from "./mimo-criativos-catalogo";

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

/** Artes que já existem: servem de inspiração, nunca de cópia (regra do dono, 23/12/2026). Arte nova publicada entra aqui. */
export const TITULOS_JA_USADOS = [
  "Volta às aulas",
  "Do seu balcão para a lancheira",
  "24% OFF",
  "A lancheira é de brinde!",
  "O display que falta no seu balcão",
  "Volta às aulas: programe seu pedido",
  "Volta às aulas na sua prateleira",
  "4 linhas para vender com 1 fornecedor",
  "Mesma rota, mais uma marca",
  "Uma linha nova na sua rota",
  "Já em 5 redes. Falta a sua rota.",
];
/** Só letras e números: mudar acento, pontuação ou a quebra da linha não faz um título novo. */
const semEnfeite = (t: string) =>
  t
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const USADOS = new Set(TITULOS_JA_USADOS.map(semEnfeite));

/**
 * O que o esquema não pega. Preço, desconto e percentual nunca saem para revenda (regra do dono,
 * 02/12/2026); para o consumidor, só com os números que a pessoa escreveu no pedido.
 */
export function problemasDoCriativo(c: Criativo, pedido: string): string[] {
  const problemas: string[] = [];
  const escrito = textos(c);
  for (const [regra, motivo] of PROIBIDO) if (regra.test(escrito)) problemas.push(motivo);
  if (USADOS.has(semEnfeite(c.titulo.join(""))))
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
  } else if (c.produtos.length > 6) problemas.push("use até 6 produtos nesta cena");
  if (c.cena === "balcao" && c.produtos.length > 3) problemas.push("o balcão leva até 3 produtos");
  return problemas;
}
