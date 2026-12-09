import { z } from "zod";
import { textoOmie } from "./mimo-omie-texto";
import { dataOmieParaIso } from "./mimo-inadimplencia";
import {
  UFS_BR,
  calcularComissaoCentavos,
  calcularDesempenho,
  formatarBps,
  mapaManuais,
  principaisPorUf,
  type ClienteRepresentante,
  type LinhaDesempenho,
  type MotivoClienteSemRep,
  type PeriodoRepresentantes,
  type RepresentanteComercial,
  type TerritorioRepresentante,
  type UnidadeCarteiraRep,
} from "./mimo-representantes-comerciais";
import {
  contextoSubregioes,
  representanteDaSubregiao,
  type ContextoSubregioes,
  type SubregiaoRep,
  type UnidadeSubregiao,
} from "./mimo-representantes-subregioes";

/**
 * Faturamento por representante comercial a partir das notas fiscais de saída do Omie
 * (ListarNF). Módulo puro e seguro para o navegador: dinheiro em centavos inteiros.
 * Regras completas em docs/mimo-representantes-comerciais.md ("Faturamento pelo Omie").
 */

// ---------------------------------------------------------------- documentos e valores

/**
 * CNPJ/CPF só com dígitos. CNPJ com 12–13 dígitos (zeros à esquerda perdidos em planilhas)
 * é completado para 14. Qualquer outro tamanho é inválido ("").
 */
export function documentoNormalizado(valor: unknown) {
  const d = String(valor ?? "").replace(/\D/g, "");
  if (d.length === 11 || d.length === 14) return d;
  if (d.length === 12 || d.length === 13) return d.padStart(14, "0");
  return "";
}

/** Valor do Omie (reais, até 2 casas) para centavos inteiros; null se inválido. */
export function reaisOmieParaCentavos(valor: unknown): number | null {
  const n =
    typeof valor === "number"
      ? valor
      : typeof valor === "string" && /^\s*\d+(\.\d+)?\s*$/.test(valor)
        ? Number(valor)
        : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  const c = Math.round(n * 100);
  return Number.isSafeInteger(c) ? c : null;
}

// ---------------------------------------------------------------- notas fiscais

const codigoSchema = z
  .union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)])
  .pipe(z.number().int().positive().safe());
const textoOpcional = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => (v === null || v === undefined ? "" : String(v).trim()));

/** Campos lidos de cada `nfCadastro` (ListarNF com cApenasResumo = "S"). Extras são ignorados. */
export const notaOmieSchema = z.object({
  compl: z.object({ nIdNF: codigoSchema }),
  ide: z.object({
    nNF: textoOpcional,
    serie: textoOpcional,
    dEmi: z.string(),
    tpNF: textoOpcional,
    finNFe: textoOpcional,
    tpAmb: textoOpcional,
    dCan: textoOpcional,
    dInut: textoOpcional,
    cDeneg: textoOpcional,
  }),
  nfDestInt: z.object({
    nCodCli: codigoSchema,
    cnpj_cpf: textoOpcional,
    cRazao: textoOpcional.transform(textoOmie),
  }),
  total: z.object({ ICMSTot: z.object({ vNF: z.union([z.number(), z.string()]) }) }),
});

export type NotaOmie = {
  id: number;
  numero: string;
  emissao: string;
  cliente: number;
  documento: string;
  valor: number;
  /** Razão social do destinatário na nota; vazia quando o Omie não informa. */
  razao?: string;
};

export const MOTIVOS_EXCLUSAO = [
  "cancelada",
  "denegada",
  "inutilizada",
  "entrada",
  "devolucao",
  "complementar_ajuste",
  "homologacao",
  "fora_periodo",
] as const;
export type MotivoExclusaoNota = (typeof MOTIVOS_EXCLUSAO)[number];
export const ROTULO_EXCLUSAO: Record<MotivoExclusaoNota, string> = {
  cancelada: "Canceladas",
  denegada: "Denegadas",
  inutilizada: "Inutilizadas",
  entrada: "Notas de entrada",
  devolucao: "Devolução (finalidade 4)",
  complementar_ajuste: "Complementares ou de ajuste (finalidade 2 ou 3)",
  homologacao: "Ambiente de homologação",
  fora_periodo: "Emissão fora do período",
};

type Soma = { quantidade: number; valor: number };
const somaSegura = (a: number, b: number) => {
  const r = a + b;
  if (!Number.isSafeInteger(r)) throw Error("Total acima do limite seguro.");
  return r;
};

/**
 * Entram somente NF-e de saída (tpNF 1), finalidade normal (finNFe 1), em produção,
 * não canceladas, não denegadas, não inutilizadas e emitidas dentro do período.
 * Notas sem os campos obrigatórios são contadas como inválidas e nunca completadas.
 */
export function normalizarNotasOmie(registros: unknown[], periodo: PeriodoRepresentantes) {
  const notas = new Map<number, NotaOmie>();
  const excluidas = Object.fromEntries(
    MOTIVOS_EXCLUSAO.map((m) => [m, { quantidade: 0, valor: 0 }]),
  ) as Record<MotivoExclusaoNota, Soma>;
  let invalidas = 0;
  let duplicadas = 0;
  const vistas = new Set<number>();
  for (const registro of registros) {
    const r = notaOmieSchema.safeParse(registro);
    const emissao = r.success ? dataOmieParaIso(r.data.ide.dEmi) : null;
    const valor = r.success ? reaisOmieParaCentavos(r.data.total.ICMSTot.vNF) : null;
    if (!r.success || !emissao || valor === null) {
      invalidas++;
      continue;
    }
    const n = r.data;
    if (vistas.has(n.compl.nIdNF)) {
      duplicadas++;
      continue;
    }
    vistas.add(n.compl.nIdNF);
    let motivo: MotivoExclusaoNota | null = null;
    if (n.ide.dCan) motivo = "cancelada";
    else if (n.ide.cDeneg.toUpperCase() === "S") motivo = "denegada";
    else if (n.ide.dInut) motivo = "inutilizada";
    else if (n.ide.tpNF !== "1") motivo = "entrada";
    else if (n.ide.finNFe === "4") motivo = "devolucao";
    else if (n.ide.finNFe !== "1") motivo = "complementar_ajuste";
    else if (n.ide.tpAmb === "2") motivo = "homologacao";
    else if (emissao < periodo.de || emissao > periodo.ate) motivo = "fora_periodo";
    if (motivo) {
      excluidas[motivo].quantidade++;
      excluidas[motivo].valor = somaSegura(excluidas[motivo].valor, valor);
      continue;
    }
    notas.set(n.compl.nIdNF, {
      id: n.compl.nIdNF,
      numero: [n.ide.serie, n.ide.nNF].filter(Boolean).join("-"),
      emissao,
      cliente: n.nfDestInt.nCodCli,
      documento: documentoNormalizado(n.nfDestInt.cnpj_cpf),
      valor,
      razao: n.nfDestInt.cRazao,
    });
  }
  return { notas: [...notas.values()], excluidas, invalidas, duplicadas };
}

// ---------------------------------------------------------------- clientes do Omie

/** Item de `clientes_cadastro` (ListarClientes) ou resposta de ConsultarCliente. */
export const clienteOmieSchema = z.object({
  codigo_cliente_omie: codigoSchema,
  cnpj_cpf: textoOpcional,
  estado: textoOpcional,
  cidade: textoOpcional,
});
export type ClienteOmieRep = {
  codigo: number;
  uf: string | null;
  documento: string;
  /** Cidade do cadastro do Omie (ex.: "CAMPINAS (SP)"), para a sub-região. */
  cidade?: string;
};

export function normalizarClienteOmie(bruto: unknown): ClienteOmieRep | null {
  const r = clienteOmieSchema.safeParse(bruto);
  if (!r.success) return null;
  const uf = r.data.estado.toUpperCase();
  return {
    codigo: r.data.codigo_cliente_omie,
    uf: UFS_BR.includes(uf) ? uf : null,
    documento: documentoNormalizado(r.data.cnpj_cpf),
    ...(r.data.cidade ? { cidade: r.data.cidade } : {}),
  };
}

// ---------------------------------------------------------------- atribuição e desempenho

export type MotivoNotaSemRep =
  "cliente_nao_consultado" | "cliente_sem_uf" | "uf_sem_principal" | "atribuicoes_divergentes";
export const ROTULO_MOTIVO_NOTA: Record<MotivoNotaSemRep, string> = {
  cliente_nao_consultado: "Cliente do Omie não consultado (UF desconhecida)",
  cliente_sem_uf: "Cliente do Omie sem UF válida (vazia ou exterior)",
  uf_sem_principal: "UF do cliente sem representante principal ativo",
  atribuicoes_divergentes:
    "CNPJ/CPF ligado a unidades da carteira com atribuições manuais diferentes",
};

export type AtribuicaoOmie =
  | { representanteId: string; origem: "manual" | "uf" }
  | { representanteId: string; origem: "subregiao"; subregiao: string }
  | { representanteId: null; origem: null; motivo: MotivoNotaSemRep };

/** Unidade da carteira com atribuição manual e seu CNPJ/CPF cadastrado. */
export type UnidadeManualOmie = { unidade_id: string; cnpj: string };

/**
 * Representante manual por CNPJ/CPF normalizado: só unidades com atribuição manual
 * e documento válido. Um documento ligado a representantes diferentes fica marcado (null).
 */
export function manuaisPorDocumento(
  clientes: Pick<ClienteRepresentante, "unidade_id" | "representante_id">[],
  unidades: UnidadeManualOmie[],
) {
  const manuais = mapaManuais(clientes);
  const m = new Map<string, string | null>();
  for (const u of unidades) {
    const rep = manuais.get(u.unidade_id);
    const doc = documentoNormalizado(u.cnpj);
    if (!rep || !doc) continue;
    const atual = m.get(doc);
    m.set(doc, atual === undefined || atual === rep ? rep : null);
  }
  return m;
}

/**
 * Sub-região escolhida à mão por CNPJ/CPF: unidades da carteira com zona e documento válido.
 * Documento ligado a zonas diferentes não decide (null).
 */
export function zonasPorDocumento(
  unidades: { id: string; cnpj?: string | null }[],
  sub: ContextoSubregioes,
) {
  const m = new Map<string, string | null>();
  for (const u of unidades) {
    const zona = sub.zonaUnidade.get(u.id);
    const doc = documentoNormalizado(u.cnpj ?? "");
    if (!zona || !doc) continue;
    const atual = m.get(doc);
    m.set(doc, atual === undefined || atual === zona ? zona : null);
  }
  return m;
}

/**
 * Regra: (1) CNPJ/CPF da nota (ou do cadastro do cliente) igual ao de uma unidade da carteira
 * com atribuição manual → representante manual; (2) senão, representante ativo da sub-região
 * (zona da unidade da carteira com o mesmo CNPJ/CPF, ou cidade do cadastro no Omie);
 * (3) senão, principal ativo da UF do cadastro do cliente no Omie; (4) senão, Sem representante.
 */
export function atribuirClienteOmie(
  documento: string,
  cliente: ClienteOmieRep | undefined,
  principais: Map<string, string>,
  manuaisDoc: Map<string, string | null>,
  representantesValidos: Set<string>,
  sub?: { ctx: ContextoSubregioes; zonasDoc: Map<string, string | null> },
): AtribuicaoOmie {
  for (const doc of [documento, cliente?.documento ?? ""]) {
    if (!doc || !manuaisDoc.has(doc)) continue;
    const rep = manuaisDoc.get(doc);
    if (rep === null)
      return { representanteId: null, origem: null, motivo: "atribuicoes_divergentes" };
    if (rep && representantesValidos.has(rep)) return { representanteId: rep, origem: "manual" };
  }
  if (!cliente) return { representanteId: null, origem: null, motivo: "cliente_nao_consultado" };
  if (!cliente.uf) return { representanteId: null, origem: null, motivo: "cliente_sem_uf" };
  if (sub) {
    const zona = sub.zonasDoc.get(documento) ?? sub.zonasDoc.get(cliente.documento) ?? null;
    const s = representanteDaSubregiao(sub.ctx, cliente.uf, cliente.cidade, zona);
    if (s.representanteId && s.subregiao && representantesValidos.has(s.representanteId))
      return {
        representanteId: s.representanteId,
        origem: "subregiao",
        subregiao: s.subregiao.nome,
      };
  }
  const rep = principais.get(cliente.uf);
  return rep
    ? { representanteId: rep, origem: "uf" }
    : { representanteId: null, origem: null, motivo: "uf_sem_principal" };
}

export type SemRepresentanteOmie = {
  /** Unidades da carteira sem representante (mesma contagem da fonte "pedidos"). */
  clientes: number;
  motivosClientes: Record<MotivoClienteSemRep, number>;
  /** Clientes do Omie (códigos distintos) com notas no período e sem representante. */
  clientesFaturados: number;
  notas: number;
  faturamento: number;
  motivosNotas: Record<MotivoNotaSemRep, { notas: number; faturamento: number }>;
};
/** Linha por representante; `pedidos` aqui é a quantidade de notas fiscais. */
export type LinhaDesempenhoOmie = LinhaDesempenho;
/**
 * Faturamento de um cliente do Omie no período, já amarrado ao representante. Serve para
 * conferir nota a nota: `regra` diz por que o cliente caiu naquele representante.
 */
export type ClienteFaturadoOmie = {
  representanteId: string | null;
  representante: string;
  cliente: number;
  razao: string;
  documento: string;
  uf: string | null;
  regra: "manual" | "uf" | "subregiao" | MotivoNotaSemRep;
  /** Nome da sub-região quando `regra` = "subregiao". */
  subregiao?: string;
  notas: number;
  /** Números das notas (série-número), em ordem de emissão. */
  numeros: string[];
  faturamento: number;
  comissaoBps: number | null;
  comissao: number;
};
export const ROTULO_REGRA_CLIENTE: Record<ClienteFaturadoOmie["regra"], string> = {
  manual: "Atribuição manual (CNPJ/CPF da carteira)",
  uf: "Representante principal da UF",
  subregiao: "Representante da sub-região",
  cliente_nao_consultado: "UF não consultada no Omie",
  cliente_sem_uf: "Cliente sem UF válida no Omie",
  uf_sem_principal: "UF sem representante principal ativo",
  atribuicoes_divergentes: "CNPJ/CPF com atribuições manuais diferentes",
};
export type DesempenhoOmie = {
  linhas: LinhaDesempenhoOmie[];
  /** Uma linha por cliente e representante; a soma fecha com `linhas` + Sem representante. */
  clientes: ClienteFaturadoOmie[];
  semRepresentante: SemRepresentanteOmie;
  total: { clientes: number; notas: number; faturamento: number; comissao: number };
};

export function calcularDesempenhoOmie(input: {
  representantes: RepresentanteComercial[];
  territorios: TerritorioRepresentante[];
  clientes: Pick<ClienteRepresentante, "unidade_id" | "representante_id">[];
  unidades: (Pick<UnidadeCarteiraRep, "id" | "uf"> & { cidade?: string; cnpj?: string | null })[];
  unidadesManuais: UnidadeManualOmie[];
  notas: NotaOmie[];
  clientesOmie: Map<number, ClienteOmieRep>;
  subregioes?: SubregiaoRep[];
  unidadesSubregiao?: Pick<UnidadeSubregiao, "unidade_id" | "subregiao_id">[];
}): DesempenhoOmie {
  // "Clientes na carteira" exatamente como hoje (unidades atribuídas, sem pedidos).
  const carteira = calcularDesempenho({ ...input, negociacoes: [], pedidos: [] });
  const linhas = new Map<string, LinhaDesempenhoOmie>(
    carteira.linhas.map((l) => [l.representanteId, { ...l }]),
  );
  const principais = principaisPorUf(input.representantes, input.territorios);
  const manuaisDoc = manuaisPorDocumento(input.clientes, input.unidadesManuais);
  const validos = new Set(linhas.keys());
  const ctxSub = contextoSubregioes(input);
  const sub = { ctx: ctxSub, zonasDoc: zonasPorDocumento(input.unidades, ctxSub) };
  const sem: SemRepresentanteOmie = {
    clientes: carteira.semRepresentante.clientes,
    motivosClientes: carteira.semRepresentante.motivosClientes,
    clientesFaturados: 0,
    notas: 0,
    faturamento: 0,
    motivosNotas: {
      cliente_nao_consultado: { notas: 0, faturamento: 0 },
      cliente_sem_uf: { notas: 0, faturamento: 0 },
      uf_sem_principal: { notas: 0, faturamento: 0 },
      atribuicoes_divergentes: { notas: 0, faturamento: 0 },
    },
  };
  const faturados = new Map<string | null, Set<number>>();
  const porCliente = new Map<string, ClienteFaturadoOmie>();
  const vistas = new Set<number>();
  for (const n of [...input.notas].sort(
    (a, b) => a.emissao.localeCompare(b.emissao) || a.id - b.id,
  )) {
    if (vistas.has(n.id)) continue;
    if (!Number.isSafeInteger(n.valor) || n.valor < 0) throw Error("Valor de nota inválido.");
    vistas.add(n.id);
    const a = atribuirClienteOmie(
      n.documento,
      input.clientesOmie.get(n.cliente),
      principais,
      manuaisDoc,
      validos,
      sub,
    );
    const destino = a.representanteId ? linhas.get(a.representanteId)! : null;
    if (destino) {
      destino.pedidos++;
      destino.faturamento = somaSegura(destino.faturamento, n.valor);
    } else {
      const motivo = a.representanteId === null ? a.motivo : "uf_sem_principal";
      sem.notas++;
      sem.faturamento = somaSegura(sem.faturamento, n.valor);
      sem.motivosNotas[motivo].notas++;
      sem.motivosNotas[motivo].faturamento = somaSegura(
        sem.motivosNotas[motivo].faturamento,
        n.valor,
      );
    }
    const chave = destino?.representanteId ?? null;
    const s = faturados.get(chave) ?? new Set<number>();
    s.add(n.cliente);
    faturados.set(chave, s);
    const regra: ClienteFaturadoOmie["regra"] = destino
      ? a.origem!
      : a.representanteId === null
        ? a.motivo
        : "uf_sem_principal";
    const id = `${chave ?? ""}|${n.cliente}|${regra}`;
    const c = porCliente.get(id) ?? {
      representanteId: chave,
      representante: destino?.nome ?? "Sem representante",
      cliente: n.cliente,
      razao: "",
      documento: "",
      uf: input.clientesOmie.get(n.cliente)?.uf ?? null,
      regra,
      subregiao: a.representanteId && a.origem === "subregiao" ? a.subregiao : undefined,
      notas: 0,
      numeros: [],
      faturamento: 0,
      comissaoBps: destino?.comissaoBps ?? null,
      comissao: 0,
    };
    c.razao ||= n.razao ?? "";
    c.documento ||= n.documento || (input.clientesOmie.get(n.cliente)?.documento ?? "");
    c.notas++;
    if (n.numero) c.numeros.push(n.numero);
    c.faturamento = somaSegura(c.faturamento, n.valor);
    porCliente.set(id, c);
  }
  const clientes = [...porCliente.values()];
  for (const c of clientes)
    c.comissao =
      c.comissaoBps === null ? 0 : calcularComissaoCentavos(c.faturamento, c.comissaoBps);
  const ordem = new Map([...linhas.values()].map((l, i) => [l.representanteId, i]));
  const posicao = (c: ClienteFaturadoOmie) =>
    c.representanteId === null ? Number.MAX_SAFE_INTEGER : (ordem.get(c.representanteId) ?? 0);
  clientes.sort(
    (x, y) =>
      posicao(x) - posicao(y) ||
      y.faturamento - x.faturamento ||
      x.razao.localeCompare(y.razao, "pt-BR") ||
      x.cliente - y.cliente,
  );
  const total = {
    clientes: sem.clientes,
    notas: sem.notas,
    faturamento: sem.faturamento,
    comissao: 0,
  };
  for (const l of linhas.values()) {
    l.clientesFaturados = faturados.get(l.representanteId)?.size ?? 0;
    // Comissão uma vez sobre o total do período (BigInt, meio centavo para cima).
    l.comissao = calcularComissaoCentavos(l.faturamento, l.comissaoBps);
    total.clientes += l.clientes;
    total.notas += l.pedidos;
    total.faturamento = somaSegura(total.faturamento, l.faturamento);
    total.comissao = somaSegura(total.comissao, l.comissao);
  }
  sem.clientesFaturados = faturados.get(null)?.size ?? 0;
  return { linhas: [...linhas.values()], clientes, semRepresentante: sem, total };
}

export type ResultadoFaturamentoOmie = DesempenhoOmie & {
  periodo: PeriodoRepresentantes;
  geradoEm: string;
  notasLidas: number;
  notasConsideradas: number;
  invalidas: number;
  duplicadas: number;
  excluidas: Record<MotivoExclusaoNota, Soma>;
  clientesOmie: { consultados: number; naoConsultados: number };
  avisos: string[];
};

export type RespostaFaturamentoOmie =
  | { disponivel: false; mensagem: string }
  | { disponivel: true; resultado: ResultadoFaturamentoOmie };

// ---------------------------------------------------------------- CSV

const celula = (v: unknown) =>
  '"' +
  String(v ?? "")
    .replace(/^[\s]*([=+@-])/, "'$1")
    .replace(/"/g, '""') +
  '"';
const decimal = (centavos: number) => {
  const s = String(centavos).padStart(3, "0");
  return `${s.slice(0, -2)},${s.slice(-2)}`;
};

/** CSV com ";" e proteção contra fórmulas (mesma regra da exportação por pedidos). */
export function csvDesempenhoOmie(r: ResultadoFaturamentoOmie) {
  const cab = [
    "Período",
    "Fonte",
    "Representante",
    "Situação",
    "UFs principais",
    "UFs secundárias",
    "Sub-regiões",
    "Comissão %",
    "Clientes na carteira",
    "Clientes atribuídos manualmente",
    "Clientes Omie faturados no período",
    "Notas fiscais",
    "Faturamento (R$)",
    "Comissão (R$)",
  ];
  const per = `${r.periodo.de} a ${r.periodo.ate}`;
  const fonte = "Omie (NF-e de saída)";
  const linhas = r.linhas.map((l) => [
    per,
    fonte,
    l.nome,
    l.ativo ? "Ativo" : "Inativo",
    l.ufsPrincipais.join(", "),
    l.ufsSecundarias.join(", "),
    l.subregioes.join(", "),
    formatarBps(l.comissaoBps),
    l.clientes,
    l.clientesManuais,
    l.clientesFaturados,
    l.pedidos,
    decimal(l.faturamento),
    decimal(l.comissao),
  ]);
  const s = r.semRepresentante;
  linhas.push([
    per,
    fonte,
    "Sem representante",
    "",
    "",
    "",
    "",
    "",
    s.clientes,
    "",
    s.clientesFaturados,
    s.notas,
    decimal(s.faturamento),
    "",
  ]);
  linhas.push([
    per,
    fonte,
    "Total",
    "",
    "",
    "",
    "",
    "",
    r.total.clientes,
    "",
    "",
    r.total.notas,
    decimal(r.total.faturamento),
    decimal(r.total.comissao),
  ]);
  return "﻿" + [cab, ...linhas].map((row) => row.map(celula).join(";")).join("\r\n");
}

const documentoFormatado = (d: string) =>
  d.length === 14
    ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")
    : d.length === 11
      ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4")
      : d;
export { documentoFormatado as formatarDocumentoOmie };

/** CSV "Faturamento x Cliente": uma linha por cliente, com o representante e as notas. */
export function csvClientesOmie(r: ResultadoFaturamentoOmie) {
  const cab = [
    "Período",
    "Representante",
    "Cliente (razão social)",
    "CNPJ/CPF",
    "UF",
    "Código do cliente no Omie",
    "Por que este representante",
    "Notas fiscais",
    "Números das notas",
    "Faturamento (R$)",
    "Comissão %",
    "Comissão (R$)",
  ];
  const per = `${r.periodo.de} a ${r.periodo.ate}`;
  const linhas = r.clientes.map((c) => [
    per,
    c.representante,
    c.razao || `Cliente ${c.cliente}`,
    documentoFormatado(c.documento),
    c.uf ?? "",
    c.cliente,
    ROTULO_REGRA_CLIENTE[c.regra] + (c.subregiao ? `: ${c.subregiao}` : ""),
    c.notas,
    c.numeros.join(", "),
    decimal(c.faturamento),
    c.comissaoBps === null ? "" : formatarBps(c.comissaoBps),
    c.comissaoBps === null ? "" : decimal(c.comissao),
  ]);
  return "﻿" + [cab, ...linhas].map((row) => row.map(celula).join(";")).join("\r\n");
}
