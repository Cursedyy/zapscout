import { z } from "zod";
import { gerarCsv } from "./mimo-relatorio";
import { limitesMes } from "./mimo-periodo";
import {
  rotuloEmbalagem,
  tabelaVendaDireta,
  valoresDaEmbalagem,
  type LinhaEstoque,
  type ReferenciaVendaDireta,
} from "./mimo-estoque";

/**
 * Demanda por produto (aba Estoque e demanda). Módulo puro (tela e servidor).
 * Demanda = quantidade faturada nas NF-e de saída válidas do Omie, pela data de emissão, por
 * mês-calendário de São Paulo. O servidor devolve um mês por vez (só código e quantidade); as
 * janelas M0, M-1, L3, L6 e L12, a conversão para unidades e os valores em reais são calculados
 * aqui, no navegador, com o custo e o preço atuais. Nada é estimado: janela sem todos os meses
 * lidos fica em branco, e item sem custo ou sem preço fica sem valor.
 */

export const MESES_FECHADOS_DEMANDA = 12;

/** Mês da demanda (AAAA-MM). Sem refine: o Zod 4 recusa .omit()/.pick() em esquema refinado. */
export const mesDemandaSchema = z
  .object({ mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) })
  .strict();

/** [M0, M-1, ..., M-12] a partir do dia de hoje em São Paulo (AAAA-MM-DD). */
export function mesesDemanda(hoje: string): string[] {
  const [ano, mes] = hoje.slice(0, 7).split("-").map(Number);
  return Array.from({ length: MESES_FECHADOS_DEMANDA + 1 }, (_, i) =>
    new Date(Date.UTC(ano, mes - 1 - i, 1)).toISOString().slice(0, 7),
  );
}

/** Período lido de um mês: o vigente vai até hoje; fora da janela (futuro ou antigo) é nulo. */
export function periodoDoMesDemanda(mes: string, hoje: string) {
  const indice = mesesDemanda(hoje).indexOf(mes);
  if (indice < 0) return null;
  const inicio = `${mes}-01`;
  return { inicio, fim: indice === 0 ? hoje : limitesMes(inicio).fim, fechado: indice > 0 };
}

const NOMES_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-11" → "nov/2026". */
export const rotuloMes = (mes: string) => `${NOMES_MES[Number(mes.slice(5, 7)) - 1]}/${mes.slice(0, 4)}`;

export type ItemDemandaMes = { codigo: string; produto: string; quantidade: number };
export type DemandaMes = {
  mes: string;
  inicio: string;
  fim: string;
  /** Mês fechado não muda mais; o vigente é parcial e pode ser relido. */
  fechado: boolean;
  /** NF-e válidas que entraram na conta. */
  notas: number;
  itens: ItemDemandaMes[];
  invalidas: number;
  /** NF-e com devolução parcial sem detalhe por item: ficam fora, nunca presumidas. */
  parciaisSemDetalhe: number;
  /** Itens de NF sem código ou sem quantidade: ficam fora. */
  itensSemBase: number;
  geradoEm: string;
};

/** Soma os itens faturados do mês por código do Omie (sem cliente, NF ou valor). */
export function agregarItensVendidos(
  itens: { sku: string; produto: string; quantidade: number }[],
): ItemDemandaMes[] {
  const mapa = new Map<string, ItemDemandaMes>();
  for (const i of itens) {
    const codigo = i.sku.trim().toUpperCase();
    const atual = mapa.get(codigo);
    if (atual) atual.quantidade += i.quantidade;
    else mapa.set(codigo, { codigo, produto: i.produto, quantidade: i.quantidade });
  }
  return [...mapa.values()].sort((a, b) => a.codigo.localeCompare(b.codigo, "pt-BR"));
}

export type JanelaDemanda = "m0" | "m1" | "l3" | "l6" | "l12";
const faixa = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
/** Índices em mesesDemanda(): 0 = mês vigente, 1 = mês passado. As médias só usam meses fechados. */
export const JANELAS_DEMANDA: { id: JanelaDemanda; rotulo: string; indices: number[] }[] = [
  { id: "m0", rotulo: "M0", indices: [0] },
  { id: "m1", rotulo: "M-1", indices: [1] },
  { id: "l3", rotulo: "L3", indices: faixa(3) },
  { id: "l6", rotulo: "L6", indices: faixa(6) },
  { id: "l12", rotulo: "L12", indices: faixa(12) },
];

/** Quantidade em unidades (ou na unidade do Omie, sem conversão) e valores em centavos. */
export type Medidas = { unidades: number; custo: number | null; venda: number | null };
export type MedidaDemanda = keyof Medidas;

export type LinhaDemanda = {
  chave: string;
  codigo: string;
  produto: string;
  detalhe: string;
  grupo: "venda" | "outros";
  /** Falso: embalagem não identificada, a quantidade fica na unidade do item no Omie. */
  emUnidades: boolean;
  abaixoMinimo: boolean;
  /** Nulo: o item não veio na posição de estoque. */
  estoque: Medidas | null;
  /** Nulo: a janela ainda não tem todos os meses lidos. */
  demanda: Record<JanelaDemanda, Medidas | null>;
  /** Estoque atual ÷ demanda L3, em meses. Nulo sem estoque, sem L3 ou com L3 zero. */
  coberturaMeses: number | null;
  semDemandaL3: boolean;
  avisos: string[];
};

type Item = {
  codigo: string;
  produto: string;
  grupo: "venda" | "outros";
  referencia: string | null;
  nomeReferencia: string | null;
  rotulo: string;
  unidades: number | null;
  custo: number | null;
  preco: number | null;
  saldo: number | null;
  abaixoMinimo: boolean;
  avisos: string[];
  porMes: number[];
};

const medidas = (i: Item, q: number): Medidas => ({
  unidades: q * (i.unidades ?? 1),
  // Quantidade zero vale zero de verdade; com quantidade e sem custo/preço, o valor fica nulo.
  custo: q === 0 ? 0 : i.custo === null ? null : Math.round(q * i.custo),
  venda: q === 0 ? 0 : i.preco === null ? null : Math.round(q * i.preco),
});
const somar = (a: Medidas | null, b: Medidas | null): Medidas | null =>
  a === null || b === null
    ? (a ?? b)
    : {
        unidades: a.unidades + b.unidades,
        custo: a.custo === null || b.custo === null ? null : a.custo + b.custo,
        venda: a.venda === null || b.venda === null ? null : a.venda + b.venda,
      };

export type EntradaDemanda = {
  /** Hoje em São Paulo (AAAA-MM-DD). */
  hoje: string;
  /** Meses já lidos, por AAAA-MM. */
  meses: Record<string, DemandaMes | undefined>;
  /** Posição de estoque já carregada pela aba; nula quando indisponível. */
  estoque: LinhaEstoque[] | null;
  referencia: ReferenciaVendaDireta[];
  base: "omie" | "arvore";
  /** produto: UN/DP/M do mesmo produto somados em unidades; item: cada item do Omie. */
  agrupar: "produto" | "item";
};

export function montarDemanda(e: EntradaDemanda) {
  const lista = mesesDemanda(e.hoje);
  // Um mês fechado só vale se foi lido já fechado (leitura parcial antiga não entra em média).
  const lidos = lista.map((m, i) => {
    const d = e.meses[m];
    return d && (i === 0 || d.fechado) ? d : undefined;
  });
  const tabela = tabelaVendaDireta(e.referencia);
  const itens = new Map<string, Item>();
  for (const l of e.estoque ?? []) {
    const chave = l.codigo.trim().toUpperCase() || `#${l.id}`;
    const atual = itens.get(chave);
    if (atual) {
      atual.saldo = (atual.saldo ?? 0) + l.saldo;
      atual.abaixoMinimo ||= l.abaixoMinimo;
      continue;
    }
    itens.set(chave, {
      codigo: l.codigo || chave,
      produto: l.produto,
      grupo: l.grupo,
      referencia: l.referencia,
      nomeReferencia: l.referencia
        ? (tabela.get(l.referencia.trim().toUpperCase())?.produto ?? null)
        : null,
      rotulo: rotuloEmbalagem(l),
      unidades: l.unidades,
      custo: e.base === "omie" ? l.custoOmie : l.custoArvore,
      preco: l.precoVenda,
      saldo: l.saldo,
      abaixoMinimo: l.abaixoMinimo,
      avisos: [],
      porMes: lista.map(() => 0),
    });
  }
  lidos.forEach((mes, indice) => {
    for (const v of mes?.itens ?? []) {
      const chave = v.codigo.trim().toUpperCase();
      let item = itens.get(chave);
      if (!item) {
        // Vendido, mas fora da posição de estoque: preço e custo da Árvore pela mesma regra.
        const { emb, ref, custoArvore, precoVenda } = valoresDaEmbalagem(chave, v.produto, tabela);
        item = {
          codigo: chave,
          produto: v.produto || chave,
          grupo: ref ? "venda" : "outros",
          referencia: ref ? ref.codigo : null,
          nomeReferencia: ref?.produto ?? null,
          rotulo: rotuloEmbalagem({ embalagem: emb.tipo, unidades: emb.unidades }),
          unidades: emb.unidades,
          custo: e.base === "arvore" ? custoArvore : null,
          preco: precoVenda,
          saldo: null,
          abaixoMinimo: false,
          avisos: ["Sem posição de estoque no Omie"],
          porMes: lista.map(() => 0),
        };
        itens.set(chave, item);
      }
      item.porMes[indice] += v.quantidade;
    }
  });

  const janelas = Object.fromEntries(
    JANELAS_DEMANDA.map((j) => [
      j.id,
      {
        total: j.indices.length,
        lidos: j.indices.filter((i) => lidos[i]).length,
        meses: j.indices.map((i) => lista[i]),
      },
    ]),
  ) as Record<JanelaDemanda, { total: number; lidos: number; meses: string[] }>;

  const grupos = new Map<string, Item[]>();
  for (const item of itens.values()) {
    const temMovimento = (item.saldo ?? 0) !== 0 || item.porMes.some((q) => q > 0);
    if (!temMovimento) continue;
    const junta = e.agrupar === "produto" && item.referencia !== null && item.unidades !== null;
    const chave = junta ? `ref:${item.referencia}` : `item:${item.codigo}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), item]);
  }
  const linhas: LinhaDemanda[] = [...grupos].map(([chave, membros]) => {
    const junta = chave.startsWith("ref:");
    const primeiro = membros[0];
    const comEstoque = membros.filter((m) => m.saldo !== null);
    const estoque = comEstoque.reduce<Medidas | null>(
      (t, m) => somar(t, medidas(m, Math.max(m.saldo ?? 0, 0))),
      null,
    );
    const demanda = Object.fromEntries(
      JANELAS_DEMANDA.map((j) => {
        if (janelas[j.id].lidos < j.indices.length) return [j.id, null];
        return [
          j.id,
          membros.reduce<Medidas | null>(
            (t, m) =>
              somar(t, medidas(m, j.indices.reduce((s, i) => s + m.porMes[i], 0) / j.indices.length)),
            null,
          ),
        ];
      }),
    ) as LinhaDemanda["demanda"];
    const l3 = demanda.l3;
    const codigos = membros.map((m) => m.codigo).sort((a, b) => a.localeCompare(b, "pt-BR"));
    const avisos = [...new Set(membros.flatMap((m) => m.avisos))];
    if (junta && comEstoque.length > 0 && comEstoque.length < membros.length)
      avisos.push("Parte das embalagens sem posição de estoque no Omie");
    return {
      chave,
      codigo: junta ? (primeiro.referencia as string) : primeiro.codigo,
      produto: junta ? (primeiro.nomeReferencia ?? primeiro.produto) : primeiro.produto,
      detalhe: junta
        ? `Itens do Omie: ${codigos.join(", ")}`
        : [primeiro.codigo, primeiro.rotulo].filter(Boolean).join(" · "),
      grupo: primeiro.grupo,
      emUnidades: primeiro.unidades !== null,
      abaixoMinimo: membros.some((m) => m.abaixoMinimo),
      estoque,
      demanda,
      coberturaMeses: estoque && l3 && l3.unidades > 0 ? estoque.unidades / l3.unidades : null,
      semDemandaL3: l3 !== null && l3.unidades === 0,
      avisos,
    };
  });
  linhas.sort(
    (a, b) =>
      (a.grupo === b.grupo ? 0 : a.grupo === "venda" ? -1 : 1) ||
      a.produto.localeCompare(b.produto, "pt-BR") ||
      a.chave.localeCompare(b.chave),
  );
  const fechadosLidos = lidos.slice(1).filter(Boolean) as DemandaMes[];
  const todos = lidos.filter(Boolean) as DemandaMes[];
  return {
    linhas,
    janelas,
    mesesLidos: todos.length,
    totalMeses: lista.length,
    /** Meses fechados lidos sem nenhuma NF: contam como zero nas médias e são avisados na tela. */
    mesesSemNotas: fechadosLidos.filter((m) => m.notas === 0).map((m) => m.mes),
    pendencias: {
      invalidas: todos.reduce((s, m) => s + m.invalidas, 0),
      parciaisSemDetalhe: todos.reduce((s, m) => s + m.parciaisSemDetalhe, 0),
      itensSemBase: todos.reduce((s, m) => s + m.itensSemBase, 0),
    },
  };
}
export type ResultadoDemanda = ReturnType<typeof montarDemanda>;

export type TotalDemanda = {
  /** Soma só das linhas em unidades; as demais ficam em `foraUnidades`. */
  unidades: number;
  foraUnidades: number;
  custo: number;
  semCusto: number;
  venda: number;
  semPreco: number;
};
function totalizar(valores: { m: Medidas; l: LinhaDemanda }[]): TotalDemanda {
  const t: TotalDemanda = { unidades: 0, foraUnidades: 0, custo: 0, semCusto: 0, venda: 0, semPreco: 0 };
  for (const { m, l } of valores) {
    if (l.emUnidades) t.unidades += m.unidades;
    else if (m.unidades !== 0) t.foraUnidades++;
    if (m.custo === null) t.semCusto++;
    else t.custo += m.custo;
    // Insumos não têm preço de venda: só produto de venda conta como "sem preço".
    if (m.venda === null) t.semPreco += l.grupo === "venda" ? 1 : 0;
    else t.venda += m.venda;
  }
  return t;
}
/** Totais do rodapé. Janela incompleta (nenhuma linha com valor) fica nula. */
export function totaisDemanda(linhas: LinhaDemanda[]) {
  const de = (pega: (l: LinhaDemanda) => Medidas | null) => {
    const valores = linhas.flatMap((l) => {
      const m = pega(l);
      return m ? [{ m, l }] : [];
    });
    return valores.length ? totalizar(valores) : null;
  };
  return {
    estoque: de((l) => l.estoque),
    demanda: Object.fromEntries(
      JANELAS_DEMANDA.map((j) => [j.id, de((l) => l.demanda[j.id])]),
    ) as Record<JanelaDemanda, TotalDemanda | null>,
  };
}

const reais = (c: number | null | undefined) => (c == null ? "" : c / 100);
const numero = (n: number | null | undefined) => (n == null ? "" : Math.round(n * 100) / 100);
export const csvDemanda = (linhas: LinhaDemanda[], baseCusto: string) =>
  gerarCsv(
    [
      "Produto",
      "Código",
      "Tipo",
      "Quantidade em",
      "Estoque (qtd)",
      `Estoque a custo ${baseCusto} (R$)`,
      "Estoque a preço de venda (R$)",
      ...JANELAS_DEMANDA.flatMap((j) => [
        `Demanda ${j.rotulo} (qtd)`,
        `Demanda ${j.rotulo} a custo ${baseCusto} (R$)`,
        `Demanda ${j.rotulo} a preço de venda (R$)`,
      ]),
      "Cobertura (meses, estoque ÷ L3)",
      "Observações",
    ],
    linhas.map((l) => [
      l.produto,
      l.codigo,
      l.grupo === "venda" ? "Produto de venda" : "Insumo/outros",
      l.emUnidades ? "Unidades" : "Unidade do item no Omie",
      numero(l.estoque?.unidades),
      reais(l.estoque?.custo),
      reais(l.estoque?.venda),
      ...JANELAS_DEMANDA.flatMap((j) => {
        const m = l.demanda[j.id];
        return [numero(m?.unidades), reais(m?.custo), reais(m?.venda)];
      }),
      numero(l.coberturaMeses),
      [l.detalhe, ...l.avisos].filter(Boolean).join("; "),
    ]),
  );
