/**
 * Dívida ativa da União (dados abertos da PGFN) num formato compacto por raiz de CNPJ.
 *
 * O script scripts/gerar-pgfn-divida-ativa.mjs (workflow "Dados PGFN") baixa os arquivos
 * trimestrais da PGFN, agrega por raiz (8 primeiros dígitos: matriz e filiais juntas) e publica
 * na branch `dados-pgfn` em fragmentos `pj/<4 primeiros dígitos>.csv`, com um `manifesto.json`.
 * A consulta antes da venda lê só o fragmento da raiz pedida.
 *
 * Só pessoa jurídica: nos dados abertos o CPF vem mascarado. Nada de nome do devedor: só a raiz
 * e totais. Sem dependências, para rodar igual no script (Node) e no servidor.
 */

export type SistemaPgfn = "SIDA" | "PREV" | "FGTS";
export const SISTEMAS_PGFN: SistemaPgfn[] = ["SIDA", "PREV", "FGTS"];
const LETRA: Record<SistemaPgfn, string> = { SIDA: "S", PREV: "P", FGTS: "F" };
export const ROTULO_SISTEMA_PGFN: Record<SistemaPgfn, string> = {
  SIDA: "tributos federais",
  PREV: "previdenciária",
  FGTS: "FGTS",
};

export type DividaAtivaRaiz = {
  raiz: string;
  /** Inscrições "Em cobrança". Valor em centavos. */
  cobranca: { inscricoes: number; valor: number };
  /** Parceladas (benefício fiscal), garantidas ou suspensas: não estão sendo cobradas agora. */
  negociada: { inscricoes: number; valor: number };
  /** Inscrições ajuizadas (execução fiscal). */
  ajuizadas: number;
  /** AAAA-MM-DD da inscrição mais antiga ainda em cobrança (ou de qualquer uma, se nenhuma). */
  desde: string | null;
  sistemas: SistemaPgfn[];
};

export type ManifestoPgfn = {
  versao: 1;
  /** Pasta da PGFN, ex.: 2026_trimestre_03. */
  trimestre: string;
  /** AAAAMM de referência dos arquivos, ex.: 202609. */
  referencia: string;
  geradoEm: string;
  empresas: number;
};

export const raizDoCnpj = (cnpj: string) => cnpj.replace(/\D/g, "").slice(0, 8);
export const fragmentoDaRaiz = (raiz: string) => raiz.slice(0, 4);
export const caminhoDoFragmento = (raiz: string) => `pj/${fragmentoDaRaiz(raiz)}.csv`;

// ---------------------------------------------------------------- leitura do CSV da PGFN

const COLUNAS = [
  "CPF_CNPJ",
  "TIPO_SITUACAO_INSCRICAO",
  "DATA_INSCRICAO",
  "INDICADOR_AJUIZADO",
  "VALOR_CONSOLIDADO",
] as const;
export type CabecalhoPgfn = { total: number; posicao: Record<(typeof COLUNAS)[number], number> };

/** Cabeçalho do arquivo da PGFN (separado por ponto e vírgula). */
export function cabecalhoPgfn(linha: string): CabecalhoPgfn {
  const nomes = linha.replace(/^﻿/, "").trim().split(";");
  const posicao = {} as CabecalhoPgfn["posicao"];
  for (const c of COLUNAS) {
    const i = nomes.indexOf(c);
    if (i < 0) throw Error(`Arquivo da PGFN sem a coluna ${c}.`);
    posicao[c] = i;
  }
  return { total: nomes.length, posicao };
}

export type RegistroPgfn = {
  raiz: string;
  emCobranca: boolean;
  valor: number;
  ajuizada: boolean;
  /** AAAAMMDD como número, 0 se ausente. */
  data: number;
};

/**
 * Uma linha do arquivo da PGFN. `null` para pessoa física (CPF mascarado), cabeçalho repetido
 * ou linha inválida. Colunas depois do nome do devedor são contadas do fim, porque um nome com
 * ponto e vírgula deslocaria a contagem do começo.
 */
export function registroPgfn(linha: string, cab: CabecalhoPgfn): RegistroPgfn | null {
  const c = linha.trimEnd().split(";");
  if (c.length < cab.total) return null;
  const campo = (nome: (typeof COLUNAS)[number]) => {
    const i = cab.posicao[nome];
    return i === 0 ? c[0] : c[c.length - (cab.total - i)];
  };
  const doc = campo("CPF_CNPJ").replace(/\D/g, "");
  if (doc.length !== 14) return null;
  const valor = Math.round(Number(campo("VALOR_CONSOLIDADO").replace(",", ".")) * 100);
  if (!Number.isFinite(valor) || valor < 0) return null;
  const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(campo("DATA_INSCRICAO").trim());
  return {
    raiz: doc.slice(0, 8),
    emCobranca: /^em cobran/i.test(campo("TIPO_SITUACAO_INSCRICAO").trim()),
    valor,
    ajuizada: campo("INDICADOR_AJUIZADO").trim().toUpperCase() === "SIM",
    data: d ? Number(d[3] + d[2] + d[1]) : 0,
  };
}

// ---------------------------------------------------------------- agregação

/** [qtdCobranca, valorCobranca, qtdNegociada, valorNegociado, ajuizadas, desdeCobranca, desdeQualquer, bitsSistemas] */
export type AcumuladoPgfn = [number, number, number, number, number, number, number, number];

export function acumularPgfn(
  mapa: Map<string, AcumuladoPgfn>,
  r: RegistroPgfn,
  sistema: SistemaPgfn,
) {
  let a = mapa.get(r.raiz);
  if (!a) {
    a = [0, 0, 0, 0, 0, 0, 0, 0];
    mapa.set(r.raiz, a);
  }
  if (r.emCobranca) {
    a[0] += 1;
    a[1] += r.valor;
    if (r.data && (!a[5] || r.data < a[5])) a[5] = r.data;
  } else {
    a[2] += 1;
    a[3] += r.valor;
  }
  if (r.ajuizada) a[4] += 1;
  if (r.data && (!a[6] || r.data < a[6])) a[6] = r.data;
  a[7] |= 1 << SISTEMAS_PGFN.indexOf(sistema);
}

/** Linha do fragmento: raiz;qtdCob;valorCob;qtdNeg;valorNeg;ajuizadas;desde(AAAAMMDD);sistemas */
export function linhaDoFragmento(raiz: string, a: AcumuladoPgfn): string {
  const sistemas = SISTEMAS_PGFN.filter((_, i) => a[7] & (1 << i))
    .map((s) => LETRA[s])
    .join("");
  const desde = a[5] || a[6];
  return [raiz, a[0], a[1], a[2], a[3], a[4], desde || "", sistemas].join(";");
}

// ---------------------------------------------------------------- leitura do fragmento

const inteiro = (t: string | undefined) => {
  const n = Number(t);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

export function lerLinhaDoFragmento(linha: string): DividaAtivaRaiz | null {
  const [raiz, cq, cv, nq, nv, aj, desde, sis = ""] = linha.trim().split(";");
  const nums = [cq, cv, nq, nv, aj].map(inteiro);
  if (!/^\d{8}$/.test(raiz ?? "") || nums.some((n) => n === null)) return null;
  const [cobQ, cobV, negQ, negV, ajuizadas] = nums as number[];
  return {
    raiz,
    cobranca: { inscricoes: cobQ, valor: cobV },
    negociada: { inscricoes: negQ, valor: negV },
    ajuizadas,
    desde: /^\d{8}$/.test(desde ?? "")
      ? `${desde.slice(0, 4)}-${desde.slice(4, 6)}-${desde.slice(6, 8)}`
      : null,
    sistemas: SISTEMAS_PGFN.filter((s) => sis.includes(LETRA[s])),
  };
}

/** Procura a raiz no texto do fragmento; `null` quando ela não deve nada à União (na data-base). */
export function dividaNoFragmento(texto: string, raiz: string): DividaAtivaRaiz | null {
  if (!/^\d{8}$/.test(raiz)) throw Error("Raiz de CNPJ inválida.");
  const corpo = "\n" + texto.replace(/\r\n/g, "\n");
  const i = corpo.indexOf(`\n${raiz};`);
  if (i < 0) return null;
  const fim = corpo.indexOf("\n", i + 1);
  const linha = lerLinhaDoFragmento(corpo.slice(i + 1, fim < 0 ? undefined : fim));
  if (!linha) throw Error("A base da PGFN tem uma linha ilegível para esta raiz.");
  return linha;
}

export function manifestoPgfn(json: unknown): ManifestoPgfn {
  const m = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  if (
    m.versao !== 1 ||
    typeof m.trimestre !== "string" ||
    !/^\d{6}$/.test(String(m.referencia)) ||
    typeof m.geradoEm !== "string" ||
    typeof m.empresas !== "number"
  )
    throw Error("manifesto da base da PGFN em formato inesperado.");
  return {
    versao: 1,
    trimestre: m.trimestre,
    referencia: String(m.referencia),
    geradoEm: m.geradoEm,
    empresas: m.empresas,
  };
}

/** "202609" → "09/2026" */
export const referenciaLegivel = (ref: string) => `${ref.slice(4, 6)}/${ref.slice(0, 4)}`;
