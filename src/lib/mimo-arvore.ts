import { z } from "zod";

/**
 * Árvore Comercial MiMo (modelo da planilha "Arvore_Comercial_MiMo"). Módulo puro, compartilhado por
 * UI e servidor. Aritmética decimal fixa (12 casas, BigInt): nada é arredondado entre etapas.
 * Custo, preço ou percentual ausente fica pendente; nunca é inferido.
 */
export const MODELO_ARVORE = 2 as const;
export const CANAIS_ARVORE = [
  "Venda Direta",
  "Distribuidor",
  "Televendas",
  "E-commerce",
  "Marketplace",
  "TikTok Shop",
] as const;
export type CanalArvore = (typeof CANAIS_ARVORE)[number];
export const PERCENTUAIS_CANAL = [
  { campo: "impostos", rotulo: "Impostos" },
  { campo: "fidc", rotulo: "FIDC" },
  { campo: "logistica", rotulo: "Logística" },
  { campo: "comissao", rotulo: "Comissão rep." },
  { campo: "rsnf", rotulo: "RSNF" },
  { campo: "outros", rotulo: "Outros" },
] as const;
export type CampoPercentual = (typeof PERCENTUAIS_CANAL)[number]["campo"];

const ESCALA = 10n ** 12n;
export function dec(v: string): bigint {
  const negativo = v.startsWith("-");
  const [a, b = ""] = (negativo ? v.slice(1) : v).split(".");
  const n = BigInt(a || "0") * ESCALA + BigInt((b + "000000000000").slice(0, 12));
  return negativo ? -n : n;
}
export function str(v: bigint): string {
  const n = v < 0n ? -v : v;
  const frac = (n % ESCALA).toString().padStart(12, "0").replace(/0+$/, "");
  return `${v < 0n ? "-" : ""}${n / ESCALA}${frac ? "." + frac : ""}`;
}
const mul = (a: bigint, b: bigint) => (a * b) / ESCALA;
const div = (a: bigint, b: bigint) => (a * ESCALA) / b;

const decimal = z.string().regex(/^\d{1,9}(\.\d{1,12})?$/, "Número inválido");
const fracao = decimal.refine((v) => dec(v) <= ESCALA, "Informe um percentual entre 0% e 100%");
export const etapaSchema = z
  .object({ modo: z.enum(["margem", "markup"]), taxa: decimal })
  .refine((e) => e.modo !== "margem" || dec(e.taxa) < ESCALA, "Margem deve ser menor que 100%");
export type Etapa = z.infer<typeof etapaSchema>;

export const canalSchema = z.object({
  canal: z.enum(CANAIS_ARVORE),
  impostos: fracao,
  fidc: fracao,
  logistica: fracao,
  comissao: fracao,
  rsnf: fracao,
  outros: fracao,
});
export type ParametrosCanal = z.infer<typeof canalSchema>;

export const linhaArvoreSchema = z.object({
  codigo: z.string().trim().min(1).max(50),
  produto: z.string().trim().min(1).max(300),
  canal: z.enum(CANAIS_ARVORE),
  custo: decimal.nullable(),
  preco: decimal.nullable(),
  /** Preço ao consumidor informado para canais sem formação (Televendas, E-commerce...). */
  sugerido: decimal.nullable(),
  observacao: z.string().max(500),
});
export type LinhaArvore = z.infer<typeof linhaArvoreSchema>;

const UF =
  /^$|^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/;
export const formacaoSchema = z.object({
  uf: z.string().regex(UF),
  cliente: z.string().trim().max(200),
  varejoDireto: etapaSchema.nullable(),
  distribuidor: etapaSchema.nullable(),
  varejoIndireto: etapaSchema.nullable(),
});
export type Formacao = z.infer<typeof formacaoSchema>;

export const arvoreSchema = z
  .object({
    modelo: z.literal(MODELO_ARVORE),
    nome: z.string().trim().min(1).max(120),
    canais: z.array(canalSchema).length(CANAIS_ARVORE.length),
    linhas: z.array(linhaArvoreSchema).min(1).max(1000),
    formacao: formacaoSchema,
  })
  .superRefine((d, c) => {
    if (new Set(d.canais.map((p) => p.canal)).size !== d.canais.length)
      c.addIssue({ code: "custom", message: "Canal repetido nos parâmetros" });
    const chaves = d.linhas.map((l) => `${l.codigo}|${l.canal}`);
    if (new Set(chaves).size !== chaves.length)
      c.addIssue({ code: "custom", message: "Produto/canal repetido" });
  });
export type Arvore = z.infer<typeof arvoreSchema>;

export function ehArvore(dados: unknown): dados is Arvore {
  return (
    typeof dados === "object" &&
    dados !== null &&
    (dados as { modelo?: unknown }).modelo === MODELO_ARVORE
  );
}

export function totalVariaveis(p: ParametrosCanal) {
  return str(PERCENTUAIS_CANAL.reduce((t, { campo }) => t + dec(p[campo]), 0n));
}

/** Uma linha da aba ARVORE COMERCIAL: custos variáveis e margem da MiMo. */
export function calcularLinha(l: LinhaArvore, p: ParametrosCanal | undefined) {
  if (!p || l.custo === null || l.preco === null || dec(l.preco) === 0n)
    return {
      variaveisPct: p ? totalVariaveis(p) : null,
      variaveis: null,
      margem: null,
      margemPct: null,
      pendente:
        l.custo === null && l.preco === null
          ? "Sem custo e preço"
          : l.custo === null
            ? "Sem custo"
            : "Sem preço",
    };
  const preco = dec(l.preco);
  const pct = dec(totalVariaveis(p));
  const variaveis = mul(preco, pct);
  const margem = preco - dec(l.custo) - variaveis;
  return {
    variaveisPct: str(pct),
    variaveis: str(variaveis),
    margem: str(margem),
    margemPct: str(div(margem, preco)),
    pendente: null,
  };
}

/** Margem: entrada ÷ (1 − taxa). Markup: entrada × (1 + taxa). */
export function aplicarEtapa(entrada: string | null, e: Etapa | null) {
  if (entrada === null || !e) return null;
  const v = dec(entrada);
  if (e.modo === "markup") return str(mul(v, ESCALA + dec(e.taxa)));
  const resto = ESCALA - dec(e.taxa);
  return resto > 0n ? str(div(v, resto)) : null;
}

export const ajustar = (v: string | null, ajuste: string) =>
  v === null ? null : str(mul(dec(v), ESCALA + dec(ajuste)));

const linhaDe = (a: Arvore, codigo: string, canal: CanalArvore) =>
  a.linhas.find((l) => l.codigo === codigo && l.canal === canal);
const parametrosDe = (a: Arvore, canal: CanalArvore) => a.canais.find((p) => p.canal === canal);

export function produtos(a: Arvore) {
  const vistos = new Map<string, string>();
  for (const l of a.linhas) if (!vistos.has(l.codigo)) vistos.set(l.codigo, l.produto);
  return [...vistos].map(([codigo, produto]) => ({ codigo, produto }));
}

/**
 * Preço ao consumidor por canal: Venda Direta passa pelo varejo direto; Distribuidor passa pelo
 * distribuidor e pelo varejo indireto; os demais usam o preço final informado na linha.
 */
export function precoConsumidor(a: Arvore, l: LinhaArvore, precoMimo: string | null) {
  if (l.canal === "Venda Direta") return aplicarEtapa(precoMimo, a.formacao.varejoDireto);
  if (l.canal === "Distribuidor")
    return aplicarEtapa(
      aplicarEtapa(precoMimo, a.formacao.distribuidor),
      a.formacao.varejoIndireto,
    );
  return l.sugerido;
}

/** Comparativo Direto × Indireto (aba COMPARATIVO D x I). */
export function comparativoDiretoIndireto(a: Arvore) {
  const linhas = produtos(a).map(({ codigo, produto }) => {
    const d = linhaDe(a, codigo, "Venda Direta");
    const i = linhaDe(a, codigo, "Distribuidor");
    const md = d ? calcularLinha(d, parametrosDe(a, "Venda Direta")) : null;
    const mi = i ? calcularLinha(i, parametrosDe(a, "Distribuidor")) : null;
    const precoD = d?.preco ?? null,
      precoI = i?.preco ?? null;
    const consumidorD = d && precoD !== null ? precoConsumidor(a, d, precoD) : null;
    const distVarejo = aplicarEtapa(precoI, a.formacao.distribuidor);
    const consumidorI = aplicarEtapa(distVarejo, a.formacao.varejoIndireto);
    const margemD = md?.margemPct ?? null,
      margemI = mi?.margemPct ?? null;
    const melhorMargem =
      margemD === null || margemI === null
        ? null
        : dec(margemD) === dec(margemI)
          ? "igual"
          : dec(margemD) > dec(margemI)
            ? "direto"
            : "indireto";
    const menorConsumidor =
      consumidorD === null || consumidorI === null
        ? null
        : dec(consumidorD) === dec(consumidorI)
          ? "igual"
          : dec(consumidorD) < dec(consumidorI)
            ? "direto"
            : "indireto";
    return {
      codigo,
      produto,
      direto: { preco: precoD, margemPct: margemD, consumidor: consumidorD },
      indireto: { preco: precoI, margemPct: margemI, distVarejo, consumidor: consumidorI },
      difMargem: margemD !== null && margemI !== null ? str(dec(margemD) - dec(margemI)) : null,
      difConsumidor:
        consumidorD !== null && consumidorI !== null
          ? str(dec(consumidorI) - dec(consumidorD))
          : null,
      difConsumidorPct:
        consumidorD !== null && consumidorI !== null && dec(consumidorD) > 0n
          ? str(div(dec(consumidorI), dec(consumidorD)) - ESCALA)
          : null,
      melhorMargem,
      menorConsumidor,
    };
  });
  const contar = (campo: "melhorMargem" | "menorConsumidor", v: string) =>
    linhas.filter((l) => l[campo] === v).length;
  return {
    linhas,
    resumo: {
      margemDireto: contar("melhorMargem", "direto"),
      margemIndireto: contar("melhorMargem", "indireto"),
      consumidorDireto: contar("menorConsumidor", "direto"),
      consumidorIndireto: contar("menorConsumidor", "indireto"),
    },
  };
}

export type CenarioCanal = { canal: CanalArvore; ajustePreco: string; ajusteConsumidor: string };

function media(valores: (string | null)[]) {
  const v = valores.filter((x): x is string => x !== null);
  return v.length ? str(v.reduce((t, x) => t + dec(x), 0n) / BigInt(v.length)) : null;
}

/** Ajustes de cenário podem ser negativos (ex.: −10%): valor decimal com sinal. */
export const ajusteSchema = z.string().regex(/^-?\d{1,3}(\.\d{1,12})?$/);

/** Cenário de um canal com ajustes de preço MiMo e de preço ao consumidor (COMPARATIVO CANAIS). */
export function simularCanal(a: Arvore, c: CenarioCanal) {
  const p = parametrosDe(a, c.canal);
  return produtos(a).map(({ codigo, produto }) => {
    const l = linhaDe(a, codigo, c.canal);
    if (!l || l.preco === null || l.custo === null || !p)
      return { codigo, produto, preco: null, margem: null, margemPct: null, consumidor: null };
    const preco = ajustar(l.preco, c.ajustePreco)!;
    const r = calcularLinha({ ...l, preco }, p);
    return {
      codigo,
      produto,
      preco,
      margem: r.margem,
      margemPct: r.margemPct,
      consumidor: ajustar(precoConsumidor(a, l, preco), c.ajusteConsumidor),
    };
  });
}

export function compararCanais(a: Arvore, x: CenarioCanal, y: CenarioCanal) {
  const A = simularCanal(a, x),
    B = simularCanal(a, y);
  const linhas = A.map((ra, i) => {
    const rb = B[i];
    const dif = (u: string | null, v: string | null) =>
      u !== null && v !== null ? str(dec(v) - dec(u)) : null;
    const pct = (u: string | null, v: string | null) =>
      u !== null && v !== null && dec(u) > 0n ? str(div(dec(v), dec(u)) - ESCALA) : null;
    const melhor = (u: string | null, v: string | null, menor: boolean) =>
      u === null || v === null
        ? null
        : dec(u) === dec(v)
          ? "igual"
          : dec(u) < dec(v) === menor
            ? "a"
            : "b";
    return {
      codigo: ra.codigo,
      produto: ra.produto,
      a: ra,
      b: rb,
      difConsumidor: dif(ra.consumidor, rb.consumidor),
      difConsumidorPct: pct(ra.consumidor, rb.consumidor),
      difMargem: dif(ra.margem, rb.margem),
      difMargemPct: dif(ra.margemPct, rb.margemPct),
      difPrecoPct: pct(ra.preco, rb.preco),
      menorConsumidor: melhor(ra.consumidor, rb.consumidor, true),
      maiorMargem: melhor(ra.margemPct, rb.margemPct, false),
    };
  });
  return {
    linhas,
    resumo: {
      a: {
        preco: media(A.map((r) => r.preco)),
        margemPct: media(A.map((r) => r.margemPct)),
        consumidor: media(A.map((r) => r.consumidor)),
      },
      b: {
        preco: media(B.map((r) => r.preco)),
        margemPct: media(B.map((r) => r.margemPct)),
        consumidor: media(B.map((r) => r.consumidor)),
      },
    },
  };
}

/** Matriz de preços MiMo por canal e comparação de dois canais (MATRIZ PREÇOS CANAIS). */
export function matrizPrecos(a: Arvore, base: CanalArvore, comparado: CanalArvore) {
  const linhas = produtos(a).map(({ codigo, produto }) => {
    const precos = Object.fromEntries(
      CANAIS_ARVORE.map((c) => [c, linhaDe(a, codigo, c)?.preco ?? null]),
    ) as Record<CanalArvore, string | null>;
    const pb = precos[base],
      pc = precos[comparado];
    return {
      codigo,
      produto,
      precos,
      dif: pb !== null && pc !== null ? str(dec(pc) - dec(pb)) : null,
      difPct:
        pb !== null && pc !== null && dec(pb) > 0n ? str(div(dec(pc), dec(pb)) - ESCALA) : null,
    };
  });
  const mb = media(linhas.map((l) => l.precos[base])),
    mc = media(linhas.map((l) => l.precos[comparado]));
  return {
    linhas,
    resumo: {
      base: mb,
      comparado: mc,
      dif: media(linhas.map((l) => l.dif)),
      difPct:
        mb !== null && mc !== null && dec(mb) > 0n ? str(div(dec(mc), dec(mb)) - ESCALA) : null,
    },
  };
}

/** Margem média da MiMo por canal, só com linhas completas. */
export function resumoPorCanal(a: Arvore) {
  return CANAIS_ARVORE.map((canal) => {
    const p = parametrosDe(a, canal);
    const rs = a.linhas.filter((l) => l.canal === canal).map((l) => calcularLinha(l, p));
    return {
      canal,
      margemPct: media(rs.map((r) => r.margemPct)),
      completas: rs.filter((r) => r.pendente === null).length,
      total: rs.length,
    };
  });
}

/** Diferenças entre a planilha importada e a base atual, para revisão antes de gravar. */
export function revisarImportacao(nova: Arvore, atual: Arvore | null) {
  const avisos: string[] = [];
  const pendentes = new Map<string, string>();
  for (const l of nova.linhas)
    if (l.custo === null || l.preco === null) pendentes.set(l.codigo, l.produto);
  if (pendentes.size)
    avisos.push(
      `Sem custo ou preço (ficam pendentes, sem cálculo): ${[...pendentes.keys()].join(", ")}`,
    );
  for (const { codigo } of produtos(nova)) {
    const custos = new Set(
      nova.linhas.filter((l) => l.codigo === codigo && l.custo !== null).map((l) => dec(l.custo!)),
    );
    if (custos.size > 1) avisos.push(`${codigo}: custo diferente entre canais`);
  }
  let novas = 0,
    alteradas = 0;
  for (const l of nova.linhas) {
    const antes = atual?.linhas.find((x) => x.codigo === l.codigo && x.canal === l.canal);
    if (!antes) novas++;
    else if (JSON.stringify(antes) !== JSON.stringify(l)) alteradas++;
  }
  const removidas = atual
    ? atual.linhas.filter(
        (x) => !nova.linhas.some((l) => l.codigo === x.codigo && l.canal === x.canal),
      ).length
    : 0;
  const canaisAlterados = atual
    ? nova.canais.filter(
        (p) => JSON.stringify(p) !== JSON.stringify(atual.canais.find((x) => x.canal === p.canal)),
      ).length
    : nova.canais.length;
  return {
    produtos: produtos(nova).length,
    linhas: nova.linhas.length,
    novas,
    alteradas,
    removidas,
    canaisAlterados,
    avisos,
  };
}
