import {
  ROTULO_MOTIVO,
  atribuirUnidade,
  formatarBps,
  mapaManuais,
  principaisPorUf,
  type ClienteRepresentante,
  type PeriodoRepresentantes,
  type RepresentanteComercial,
  type TerritorioRepresentante,
  type UnidadeCarteiraRep,
} from "./mimo-representantes-comerciais";
import {
  ROTULO_REGRA_CLIENTE,
  documentoNormalizado,
  formatarDocumentoOmie,
  type ClienteFaturadoOmie,
} from "./mimo-representantes-omie";

/**
 * Aba "Clientes e comissões": amarra cliente × representante × comissão numa tabela só.
 * Linhas = unidades da carteira (com o representante atribuído) ∪ clientes faturados no Omie,
 * casados por CNPJ/CPF normalizado. Faturamento e comissão vêm prontos do módulo Omie
 * (`ClienteFaturadoOmie`), nunca recalculados aqui. Dinheiro em centavos inteiros.
 */

export type OrigemLinhaCliente = "manual" | "uf" | null;

export type LinhaClienteComissao = {
  /** Chave de tela (React); nunca exportada. */
  chave: string;
  /** Unidade da carteira; null = cliente faturado no Omie que não está na carteira. */
  unidade: UnidadeCarteiraRep | null;
  nome: string;
  /** CNPJ/CPF só com dígitos ("" quando ausente). */
  documento: string;
  cidade: string;
  uf: string;
  representanteId: string | null;
  representante: string;
  origem: OrigemLinhaCliente;
  /** Por que está sem representante (rótulo). */
  motivo: string | null;
  comissaoBps: number | null;
  notas: number;
  numeros: string[];
  /** null = Omie não consultado; 0 = consultado e sem nota no período. */
  faturamento: number | null;
  comissao: number | null;
  observacao: string | null;
};

export const SEM_REPRESENTANTE = "__sem__";

export const OBS_FORA_CARTEIRA =
  "Fora da carteira: segue a UF do cadastro no Omie. Para amarrar manualmente, cadastre o cliente na carteira.";

const somaSegura = (a: number, b: number) => {
  const r = a + b;
  if (!Number.isSafeInteger(r)) throw Error("Total acima do limite seguro.");
  return r;
};

const porNome = (a: { nome: string; id: string }, b: { nome: string; id: string }) =>
  a.nome.localeCompare(b.nome, "pt-BR") || a.id.localeCompare(b.id);

export function montarClientesComissao(input: {
  representantes: Pick<RepresentanteComercial, "id" | "nome" | "ativo" | "comissao_bps">[];
  territorios: Pick<TerritorioRepresentante, "uf" | "representante_id" | "principal">[];
  clientes: Pick<ClienteRepresentante, "unidade_id" | "representante_id">[];
  unidades: UnidadeCarteiraRep[];
  /** Clientes faturados no período (resultado do Omie); null = não consultado. */
  omie: ClienteFaturadoOmie[] | null;
}): LinhaClienteComissao[] {
  const reps = new Map(input.representantes.map((r) => [r.id, r]));
  const principais = principaisPorUf(input.representantes, input.territorios);
  const manuais = mapaManuais(input.clientes);
  const consultado = input.omie !== null;

  // Clientes do Omie por CNPJ/CPF; sem documento não casam com a carteira.
  const omiePorDoc = new Map<string, ClienteFaturadoOmie[]>();
  const omieSemDoc: ClienteFaturadoOmie[] = [];
  for (const c of input.omie ?? []) {
    const doc = documentoNormalizado(c.documento);
    if (!doc) omieSemDoc.push(c);
    else omiePorDoc.set(doc, [...(omiePorDoc.get(doc) ?? []), c]);
  }

  const linhas: LinhaClienteComissao[] = [];
  const unidadeDoDoc = new Map<string, string>();
  const vistas = new Set<string>();
  for (const u of [...input.unidades].sort(porNome)) {
    if (vistas.has(u.id)) continue;
    vistas.add(u.id);
    const doc = documentoNormalizado(u.cnpj);
    const a = atribuirUnidade(u, principais, manuais);
    const repCarteira = a.representanteId ? reps.get(a.representanteId) : undefined;
    const comum = {
      unidade: u,
      nome: u.nome,
      documento: doc,
      cidade: u.cidade ?? "",
      uf: (u.uf ?? "").trim().toUpperCase(),
    };
    const faturados = doc && !unidadeDoDoc.has(doc) ? omiePorDoc.get(doc) : undefined;
    if (faturados?.length) {
      unidadeDoDoc.set(doc, u.nome);
      // O faturamento segue a amarração calculada pelo Omie (é a que gera a comissão).
      for (const c of faturados) {
        const divergente = c.representanteId !== (repCarteira?.id ?? null);
        linhas.push({
          ...comum,
          chave: `${u.id}|${c.cliente}|${c.representanteId ?? ""}|${c.regra}`,
          ...amarracaoOmie(c),
          observacao: divergente
            ? `Na carteira: ${repCarteira?.nome ?? "sem representante"}. O faturamento do Omie seguiu: ${ROTULO_REGRA_CLIENTE[c.regra]}.`
            : null,
        });
      }
      continue;
    }
    const outra = doc ? unidadeDoDoc.get(doc) : undefined;
    if (doc && !outra) unidadeDoDoc.set(doc, u.nome);
    linhas.push({
      ...comum,
      chave: u.id,
      representanteId: repCarteira?.id ?? null,
      representante: repCarteira?.nome ?? "Sem representante",
      origem: repCarteira ? a.origem : null,
      motivo: repCarteira
        ? null
        : a.representanteId === null
          ? ROTULO_MOTIVO[a.motivo]
          : "Representante não encontrado",
      comissaoBps: repCarteira?.comissao_bps ?? null,
      notas: 0,
      numeros: [],
      faturamento: consultado ? 0 : null,
      comissao: consultado ? 0 : null,
      observacao: outra ? `Mesmo CNPJ/CPF de ${outra}: o faturamento aparece lá.` : null,
    });
  }

  // Clientes faturados no Omie sem unidade da carteira (ou sem CNPJ/CPF na nota).
  const foraCarteira = [
    ...[...omiePorDoc].filter(([doc]) => !unidadeDoDoc.has(doc)).flatMap(([, cs]) => cs),
    ...omieSemDoc,
  ];
  for (const c of foraCarteira)
    linhas.push({
      chave: `omie|${c.cliente}|${c.representanteId ?? ""}|${c.regra}`,
      unidade: null,
      nome: c.razao || `Cliente ${c.cliente} do Omie`,
      documento: documentoNormalizado(c.documento),
      cidade: "",
      uf: c.uf ?? "",
      ...amarracaoOmie(c),
      observacao: OBS_FORA_CARTEIRA,
    });

  return linhas.sort(
    (x, y) =>
      (y.faturamento ?? 0) - (x.faturamento ?? 0) ||
      x.nome.localeCompare(y.nome, "pt-BR") ||
      x.chave.localeCompare(y.chave),
  );
}

function amarracaoOmie(c: ClienteFaturadoOmie) {
  const comRep = c.representanteId !== null;
  return {
    representanteId: c.representanteId,
    representante: c.representante,
    origem: (comRep && (c.regra === "manual" || c.regra === "uf")
      ? c.regra
      : null) as OrigemLinhaCliente,
    motivo: comRep ? null : ROTULO_REGRA_CLIENTE[c.regra],
    comissaoBps: c.comissaoBps,
    notas: c.notas,
    numeros: c.numeros,
    faturamento: c.faturamento,
    // Valor já calculado pelo módulo Omie (sem representante não há comissão).
    comissao: c.comissaoBps === null ? 0 : c.comissao,
  };
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export type FiltroClientesComissao = {
  /** "" = todos; SEM_REPRESENTANTE = sem representante; senão id do representante. */
  representante: string;
  busca: string;
  soFaturados: boolean;
};

export function filtrarClientesComissao(linhas: LinhaClienteComissao[], f: FiltroClientesComissao) {
  const termo = semAcento(f.busca.trim());
  const digitos = f.busca.replace(/\D/g, "");
  return linhas.filter(
    (l) =>
      (!f.representante ||
        (f.representante === SEM_REPRESENTANTE
          ? l.representanteId === null
          : l.representanteId === f.representante)) &&
      (!f.soFaturados || (l.faturamento ?? 0) > 0) &&
      (!termo ||
        semAcento(`${l.nome} ${l.cidade} ${l.uf}`).includes(termo) ||
        (digitos.length >= 3 && l.documento.includes(digitos))),
  );
}

/** Totais do filtro em centavos inteiros. */
export function totaisClientesComissao(linhas: LinhaClienteComissao[]) {
  let faturamento = 0,
    comissao = 0,
    faturados = 0,
    notas = 0;
  for (const l of linhas) {
    faturamento = somaSegura(faturamento, l.faturamento ?? 0);
    comissao = somaSegura(comissao, l.comissao ?? 0);
    notas += l.notas;
    if ((l.faturamento ?? 0) > 0) faturados++;
  }
  return { clientes: linhas.length, faturados, notas, faturamento, comissao };
}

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

export const rotuloOrigem = (l: Pick<LinhaClienteComissao, "origem" | "motivo">) =>
  l.origem === "manual"
    ? "Manual"
    : l.origem === "uf"
      ? "Pela UF"
      : `Sem representante${l.motivo ? `: ${l.motivo}` : ""}`;

/** CSV com ";" e proteção contra fórmulas; sem IDs internos. */
export function csvClientesComissao(
  linhas: LinhaClienteComissao[],
  periodo: PeriodoRepresentantes | null,
) {
  const cab = [
    "Período do faturamento",
    "Cliente",
    "CNPJ/CPF",
    "Cidade",
    "UF",
    "Na carteira",
    "Representante",
    "Amarração",
    "Comissão %",
    "Notas fiscais",
    "Faturamento (R$)",
    "Comissão (R$)",
    "Observação",
  ];
  const per = periodo ? `${periodo.de} a ${periodo.ate}` : "Omie não consultado";
  const corpo = linhas.map((l) => [
    per,
    l.nome,
    formatarDocumentoOmie(l.documento),
    l.cidade,
    l.uf,
    l.unidade ? "Sim" : "Não",
    l.representante,
    rotuloOrigem(l),
    l.comissaoBps === null ? "" : formatarBps(l.comissaoBps),
    l.faturamento === null ? "" : l.notas,
    l.faturamento === null ? "" : decimal(l.faturamento),
    l.comissao === null ? "" : decimal(l.comissao),
    l.observacao ?? "",
  ]);
  const t = totaisClientesComissao(linhas);
  corpo.push([
    per,
    "Total",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    periodo ? t.notas : "",
    periodo ? decimal(t.faturamento) : "",
    periodo ? decimal(t.comissao) : "",
    "",
  ]);
  return "﻿" + [cab, ...corpo].map((r) => r.map(celula).join(";")).join("\r\n");
}
