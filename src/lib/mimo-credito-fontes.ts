import { z } from "zod";
import { apenasDigitos, mascararDocumento, type ResultadoCredito } from "./mimo-credito";
import { diasEntre } from "./mimo-inadimplencia";
import { ROTULO_SISTEMA_PGFN, referenciaLegivel, type DividaAtivaRaiz } from "./mimo-pgfn-dados";

/**
 * Consulta antes da venda (Análise de crédito): dados públicos do CNPJ (Receita Federal via
 * BrasilAPI, com ReceitaWS de reserva), dívida ativa da União (dados abertos trimestrais da
 * PGFN, por raiz do CNPJ), pedidos do próprio painel, a situação no Omie e, só
 * quando alguém pede (consulta paga), o birô de crédito (Direct Data · Dossiê QUOD Completo:
 * score, negativações, protestos, cheques sem fundo, ações e recuperação/falência), resumidos
 * num parecer automático. Módulo puro, sem rede. O parecer só informa: nunca bloqueia pedido.
 */

export type FonteConsulta<T> =
  | { estado: "ok"; dados: T }
  | { estado: "indisponivel"; motivo: string }
  | { estado: "erro"; motivo: string };

// ---------------------------------------------------------------- Receita Federal

export type Atividade = { codigo: string; descricao: string };
export type Socio = { nome: string; qualificacao: string; desde: string | null };
export type EmpresaReceita = {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  situacao: string;
  ativa: boolean;
  /** AAAA-MM-DD */
  abertura: string | null;
  /** Centavos. */
  capitalSocial: number | null;
  atividadePrincipal: Atividade | null;
  atividadesSecundarias: Atividade[];
  porte: string;
  naturezaJuridica: string;
  matriz: boolean | null;
  simples: boolean | null;
  mei: boolean | null;
  endereco: {
    logradouro: string;
    numero: string;
    complemento: string;
    bairro: string;
    municipio: string;
    uf: string;
    cep: string;
  };
  telefone: string;
  email: string;
  socios: Socio[];
  fonte: "BrasilAPI" | "ReceitaWS";
};

const texto = z
  .union([z.string(), z.number()])
  .nullish()
  .catch(null)
  .transform((v) => (v === null || v === undefined ? "" : String(v).trim()));
const booleano = z.boolean().nullish().catch(null);

/** CNAE com 7 dígitos, formatado 0000-0/00. */
export function formatoCnae(codigo: string) {
  const d = apenasDigitos(codigo).padStart(7, "0").slice(-7);
  return `${d.slice(0, 4)}-${d.slice(4, 5)}/${d.slice(5)}`;
}

const dataIso = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const dataBr = (v: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
/** Capital em reais (número ou texto "1000.00"/"1.000,00") para centavos. */
export function capitalEmCentavos(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : null;
  if (typeof v !== "string" || !v.trim()) return null;
  const limpo = v.trim();
  const normalizado = /,\d{1,2}$/.test(limpo)
    ? limpo.replace(/\./g, "").replace(",", ".")
    : limpo.replace(/,/g, "");
  const n = Number(normalizado);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

const brasilApiSchema = z.object({
  cnpj: texto,
  razao_social: texto,
  nome_fantasia: texto,
  descricao_situacao_cadastral: texto,
  data_inicio_atividade: texto,
  capital_social: z.unknown(),
  cnae_fiscal: texto,
  cnae_fiscal_descricao: texto,
  cnaes_secundarios: z
    .array(z.object({ codigo: texto, descricao: texto }))
    .nullish()
    .catch(null),
  porte: texto,
  natureza_juridica: texto,
  identificador_matriz_filial: z.number().nullish().catch(null),
  opcao_pelo_simples: booleano,
  opcao_pelo_mei: booleano,
  logradouro: texto,
  descricao_tipo_de_logradouro: texto,
  numero: texto,
  complemento: texto,
  bairro: texto,
  municipio: texto,
  uf: texto,
  cep: texto,
  ddd_telefone_1: texto,
  email: texto,
  qsa: z
    .array(
      z.object({ nome_socio: texto, qualificacao_socio: texto, data_entrada_sociedade: texto }),
    )
    .nullish()
    .catch(null),
});

export function empresaDaBrasilApi(json: unknown): EmpresaReceita | null {
  const r = brasilApiSchema.safeParse(json);
  if (!r.success || !r.data.razao_social || apenasDigitos(r.data.cnpj).length !== 14) return null;
  const d = r.data;
  const situacao = d.descricao_situacao_cadastral.toUpperCase();
  const logradouro = d.logradouro
    .toUpperCase()
    .startsWith(d.descricao_tipo_de_logradouro.toUpperCase())
    ? d.logradouro
    : [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(" ");
  return {
    cnpj: apenasDigitos(d.cnpj),
    razaoSocial: d.razao_social,
    nomeFantasia: d.nome_fantasia,
    situacao: situacao || "NÃO INFORMADA",
    ativa: situacao === "ATIVA",
    abertura: dataIso(d.data_inicio_atividade),
    capitalSocial: capitalEmCentavos(d.capital_social),
    atividadePrincipal: d.cnae_fiscal
      ? { codigo: formatoCnae(d.cnae_fiscal), descricao: d.cnae_fiscal_descricao }
      : null,
    atividadesSecundarias: (d.cnaes_secundarios ?? [])
      .filter((a) => apenasDigitos(a.codigo).replace(/^0+$/, ""))
      .map((a) => ({ codigo: formatoCnae(a.codigo), descricao: a.descricao })),
    porte: d.porte,
    naturezaJuridica: d.natureza_juridica,
    matriz: d.identificador_matriz_filial == null ? null : d.identificador_matriz_filial === 1,
    simples: d.opcao_pelo_simples ?? null,
    mei: d.opcao_pelo_mei ?? null,
    endereco: {
      logradouro,
      numero: d.numero,
      complemento: d.complemento,
      bairro: d.bairro,
      municipio: d.municipio,
      uf: d.uf.toUpperCase(),
      cep: apenasDigitos(d.cep),
    },
    telefone: d.ddd_telefone_1,
    email: d.email.toLowerCase(),
    socios: (d.qsa ?? []).map((s) => ({
      nome: s.nome_socio,
      qualificacao: s.qualificacao_socio,
      desde: dataIso(s.data_entrada_sociedade),
    })),
    fonte: "BrasilAPI",
  };
}

const receitaWsSchema = z.object({
  status: texto,
  cnpj: texto,
  nome: texto,
  fantasia: texto,
  situacao: texto,
  abertura: texto,
  capital_social: z.unknown(),
  atividade_principal: z
    .array(z.object({ code: texto, text: texto }))
    .nullish()
    .catch(null),
  atividades_secundarias: z
    .array(z.object({ code: texto, text: texto }))
    .nullish()
    .catch(null),
  porte: texto,
  natureza_juridica: texto,
  tipo: texto,
  simples: z.object({ optante: booleano }).nullish().catch(null),
  simei: z.object({ optante: booleano }).nullish().catch(null),
  logradouro: texto,
  numero: texto,
  complemento: texto,
  bairro: texto,
  municipio: texto,
  uf: texto,
  cep: texto,
  telefone: texto,
  email: texto,
  qsa: z
    .array(z.object({ nome: texto, qual: texto }))
    .nullish()
    .catch(null),
});

export function empresaDaReceitaWs(json: unknown): EmpresaReceita | null {
  const r = receitaWsSchema.safeParse(json);
  if (!r.success || r.data.status.toUpperCase() !== "OK" || !r.data.nome) return null;
  const d = r.data;
  const situacao = d.situacao.toUpperCase();
  const principal = d.atividade_principal?.[0];
  const ativ = (a: { code: string; text: string }) => ({
    codigo: formatoCnae(a.code),
    descricao: a.text,
  });
  return {
    cnpj: apenasDigitos(d.cnpj),
    razaoSocial: d.nome,
    nomeFantasia: d.fantasia,
    situacao: situacao || "NÃO INFORMADA",
    ativa: situacao === "ATIVA",
    abertura: dataBr(d.abertura),
    capitalSocial: capitalEmCentavos(d.capital_social),
    atividadePrincipal: principal && apenasDigitos(principal.code) ? ativ(principal) : null,
    atividadesSecundarias: (d.atividades_secundarias ?? [])
      .filter((a) => apenasDigitos(a.code).replace(/^0+$/, ""))
      .map(ativ),
    porte: d.porte,
    naturezaJuridica: d.natureza_juridica.replace(/^[\d-]+\s*-\s*/, ""),
    matriz: d.tipo ? d.tipo.toUpperCase() === "MATRIZ" : null,
    simples: d.simples?.optante ?? null,
    mei: d.simei?.optante ?? null,
    endereco: {
      logradouro: d.logradouro,
      numero: d.numero,
      complemento: d.complemento,
      bairro: d.bairro,
      municipio: d.municipio,
      uf: d.uf.toUpperCase(),
      cep: apenasDigitos(d.cep),
    },
    telefone: d.telefone,
    email: d.email.toLowerCase(),
    socios: (d.qsa ?? []).map((s) => ({
      nome: s.nome,
      qualificacao: s.qual.replace(/^\d+-/, ""),
      desde: null,
    })),
    fonte: "ReceitaWS",
  };
}

// ---------------------------------------------------------------- Birô (Direct Data · Dossiê QUOD)

/** Preço publicado do Dossiê QUOD Completo na Direct Data (pré-pago), em centavos. */
export const PRECO_DOSSIE_BIRO = 699;

export type Negativacao = {
  credor: string;
  motivo: string;
  /** Centavos. */
  valor: number | null;
  /** AAAA-MM-DD */
  data: string | null;
};
export type ProtestoCartorio = {
  cartorio: string;
  cidade: string;
  quantidade: number | null;
  valor: number | null;
};
export type DossieBiro = {
  fonte: "Direct Data · QUOD";
  score: number | null;
  faixaScore: string;
  motivosScore: string[];
  /** Centavos; `null` quando o birô não informa. */
  totalPendencias: number | null;
  negativacoes: Negativacao[];
  protestos: { quantidade: number; valor: number | null; cartorios: ProtestoCartorio[] };
  acoesJudiciais: number;
  recuperacaoFalencia: number;
  chequesSemFundo: number;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null;
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) =>
  typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
const inteiroOuNulo = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(str(v).replace(/\D/g, "") || NaN);
  return Number.isFinite(n) ? Math.round(n) : null;
};

/** Valor do birô (número em reais ou texto "R$ 1.234,56") para centavos. */
export function centavosDoBiro(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v * 100) : null;
  const t = str(v)
    .replace(/^R\$\s*/i, "")
    .replace(/\s/g, "");
  if (!t) return null;
  return capitalEmCentavos(t);
}
const dataDoBiro = (v: unknown) => {
  const t = str(v);
  return dataBr(t.slice(0, 10)) ?? dataIso(t.slice(0, 10));
};

/** Primeiro score numérico dentro de scoreEntidade(s), seja objeto ou lista. */
function scoreDe(v: unknown, prof = 0): { score: number; faixa: string; motivos: string[] } | null {
  if (prof > 3) return null;
  for (const item of Array.isArray(v) ? v : [v]) {
    const o = obj(item);
    if (!o) continue;
    const n = typeof o.score === "number" ? o.score : Number(str(o.score) || NaN);
    if (Number.isFinite(n))
      return {
        score: Math.round(n),
        faixa: str(o.faixaScore) || str(o.faixa) || str(o.classificacao),
        motivos: lista(o.motivos)
          .map((m) => str(m) || str(obj(m)?.descricao) || str(obj(m)?.motivo))
          .filter(Boolean),
      };
    for (const filho of Object.values(o)) {
      const achado = scoreDe(filho, prof + 1);
      if (achado) return achado;
    }
  }
  return null;
}

/** Faixas publicadas do score QUOD (0–1000). */
export function faixaQuod(score: number) {
  return score <= 600
    ? "Alto índice de inadimplência"
    : score <= 700
      ? "Médio índice de inadimplência"
      : "Baixo índice de inadimplência";
}

/**
 * Lê o retorno do Dossiê QUOD Completo (Direct Data). Tolerante: campo ausente vira vazio,
 * nunca um "nada consta" inventado — sem `retorno` a leitura falha com a mensagem do birô.
 */
export function dossieDaDirectData(json: unknown, documento: string): DossieBiro {
  const raiz = obj(json);
  const retorno = obj(raiz?.retorno);
  if (!retorno)
    throw Error(
      str(obj(raiz?.metaDados)?.mensagem) || "o birô não devolveu o dossiê deste documento.",
    );
  const ordem =
    documento.length === 14
      ? [retorno.entidadeJuridica, retorno.entidadeFisica]
      : [retorno.entidadeFisica, retorno.entidadeJuridica];
  const ent = ordem.map(obj).find(Boolean);
  if (!ent) throw Error("o birô devolveu o dossiê sem os dados da pessoa ou empresa.");
  const sc = scoreDe(ent.scoreEntidades ?? ent.scoreEntidade);
  const pend = obj(ent.pendenciaFinanceira) ?? {};
  const negativacoes = lista(pend.negativacoes)
    .map(obj)
    .filter((n): n is Obj => !!n)
    .map((n) => ({
      credor: str(n.nomeEmpresa) || str(n.credor) || "Credor não informado",
      motivo: str(n.motivo),
      valor: centavosDoBiro(n.valor),
      data: dataDoBiro(n.dataOcorrencia) ?? dataDoBiro(n.dataInclusao),
    }))
    .filter((n) => (n.valor ?? 0) > 0 || n.credor !== "Credor não informado");
  const cartorios: ProtestoCartorio[] = [];
  let valorProtestos: number | null = null;
  for (const p of lista(pend.protestos).map(obj)) {
    if (!p) continue;
    const v = centavosDoBiro(p.valorTotal);
    if (v !== null) valorProtestos = (valorProtestos ?? 0) + v;
    for (const c of lista(p.cartorios).map(obj)) {
      if (!c) continue;
      cartorios.push({
        cartorio: str(c.nome) || "Cartório não informado",
        cidade: str(c.cidade),
        quantidade: inteiroOuNulo(c.quantidadeProtestos),
        valor: centavosDoBiro(c.valorProtestado),
      });
    }
  }
  const qtdProtestos = cartorios.reduce((s, c) => s + (c.quantidade ?? 1), 0);
  const cheques = lista(pend.chequesSemFundo)
    .map(obj)
    .reduce((s, c) => s + (c ? (inteiroOuNulo(c.quantidadeOcorrencia) ?? 1) : 0), 0);
  return {
    fonte: "Direct Data · QUOD",
    score: sc?.score ?? null,
    faixaScore: sc ? sc.faixa || faixaQuod(sc.score) : "",
    motivosScore: sc?.motivos ?? [],
    totalPendencias: centavosDoBiro(pend.totalPendencia),
    negativacoes,
    protestos: {
      quantidade: qtdProtestos || ((valorProtestos ?? 0) > 0 ? 1 : 0),
      valor: valorProtestos,
      cartorios,
    },
    acoesJudiciais: lista(pend.acoesJudiciais).length,
    recuperacaoFalencia: lista(pend.recuperacoesJudiciaisFalencia).length,
    chequesSemFundo: cheques,
  };
}

// ---------------------------------------------------------------- Dívida ativa da União (PGFN)

export type ConsultaDividaAtiva = {
  /** AAAAMM da base trimestral da PGFN. */
  referencia: string;
  /** Raiz do CNPJ (8 dígitos): matriz e filiais. */
  raiz: string;
  /** `null` = nada inscrito para a raiz na data-base. */
  divida: DividaAtivaRaiz | null;
};

/** "12345678" → "12.345.678" */
export const raizFormatada = (raiz: string) =>
  `${raiz.slice(0, 2)}.${raiz.slice(2, 5)}.${raiz.slice(5, 8)}`;

// ---------------------------------------------------------------- Pedidos do painel

export type PedidoResumo = { numero: number; status: string; total: number; data: string };
export type HistoricoPainel = {
  pedidos: number;
  /** Faturados, enviados ou entregues. */
  comprados: number;
  valorComprado: number;
  cancelados: number;
  emAndamento: number;
  ultimos: PedidoResumo[];
};

const STATUS_COMPRADO = ["faturado", "enviado", "entregue"];
const pedidoLinhaSchema = z.object({
  numero: z.number().int(),
  status: z.string(),
  total: z.number().nullish().catch(null),
  created_at: z.string().nullish().catch(null),
  documento: z.unknown(),
});
const cnpjDoDocumento = (documento: unknown) => {
  const f = z
    .object({ faturamento: z.object({ cnpj: z.string() }).partial().nullish() })
    .partial()
    .safeParse(documento);
  return apenasDigitos(f.success ? (f.data.faturamento?.cnpj ?? "") : "");
};

/** Pedidos do Tira-pedido cujo CNPJ/CPF de faturamento é exatamente o consultado (rascunhos fora). */
export function historicoPedidosDoDocumento(linhas: unknown[], documento: string): HistoricoPainel {
  const pedidos = linhas
    .map((l) => pedidoLinhaSchema.safeParse(l))
    .flatMap((r) => (r.success ? [r.data] : []))
    .filter((p) => p.status !== "rascunho" && cnpjDoDocumento(p.documento) === documento)
    .map((p) => ({
      numero: p.numero,
      status: p.status,
      total: Math.round(p.total ?? 0),
      data: (p.created_at ?? "").slice(0, 10),
    }))
    .sort((a, b) => b.numero - a.numero);
  const comprados = pedidos.filter((p) => STATUS_COMPRADO.includes(p.status));
  return {
    pedidos: pedidos.length,
    comprados: comprados.length,
    valorComprado: comprados.reduce((s, p) => s + p.total, 0),
    cancelados: pedidos.filter((p) => p.status === "cancelado").length,
    emAndamento: pedidos.filter(
      (p) => p.status !== "cancelado" && !STATUS_COMPRADO.includes(p.status),
    ).length,
    ultimos: pedidos.slice(0, 10),
  };
}

// ---------------------------------------------------------------- Parecer

export type RespostaOmieFonte =
  { encontrado: false } | { encontrado: true; resultado: ResultadoCredito };
export type NivelSinal = "alto" | "atencao" | "ok" | "info";
export type Sinal = { nivel: NivelSinal; fonte: string; texto: string };
export type NivelRisco = "baixo" | "atencao" | "alto";
export type Parecer = {
  nivel: NivelRisco;
  /** `null` quando o painel não conseguiu ler pedidos nem Omie. */
  primeiraCompra: boolean | null;
  sinais: Sinal[];
  recomendacao: { titulo: string; texto: string };
};

export type EntradaParecer = {
  documento: string;
  /** Centavos do pedido pretendido, se informado. */
  valor: number | null;
  /** CEP de entrega (8 dígitos), se informado. */
  cepEntrega: string | null;
  /** AAAA-MM-DD, fuso de São Paulo. */
  hoje: string;
  receita: FonteConsulta<EmpresaReceita> | null;
  /** `null` para CPF: nos dados abertos da PGFN o CPF vem mascarado. */
  pgfn: FonteConsulta<ConsultaDividaAtiva> | null;
  omie: FonteConsulta<RespostaOmieFonte> | null;
  painel: FonteConsulta<HistoricoPainel>;
  /** `null` quando o birô (consulta paga) não foi pedido. */
  biro: FonteConsulta<DossieBiro> | null;
};

/** Divisões CNAE de quem revende ou usa alimentos: indústria (10, 11), atacado (46), varejo (47), alimentação (56). */
const DIVISOES_ALIMENTOS = ["10", "11", "46", "47", "56"];
const ligadaAAlimentos = (a: Atividade) =>
  DIVISOES_ALIMENTOS.includes(apenasDigitos(a.codigo).slice(0, 2));

/** Teto de faturamento anual do MEI (R$ 81 mil), em centavos. */
export const TETO_ANUAL_MEI = 8_100_000;
/** Teto anual do MEI dividido por 12, em centavos. */
export const PEDIDO_ALTO_MEI = TETO_ANUAL_MEI / 12;

const brl = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBrDe = (iso: string) => iso.split("-").reverse().join("/");

export function parecerCredito(e: EntradaParecer): Parecer {
  const sinais: Sinal[] = [];
  const add = (nivel: NivelSinal, fonte: string, t: string) =>
    sinais.push({ nivel, fonte, texto: t });

  if (e.documento.length === 11 && !e.biro)
    add(
      "info",
      "CPF",
      "Pessoa física: não há dado público de crédito para CPF. Consulte o birô antes de liberar boleto.",
    );

  // Receita Federal
  const r = e.receita;
  if (r?.estado === "ok") {
    const emp = r.dados;
    if (!emp.ativa)
      add(
        "alto",
        "Receita Federal",
        `Situação cadastral ${emp.situacao}: a empresa não está ativa.`,
      );
    else add("ok", "Receita Federal", "CNPJ ativo na Receita Federal.");
    if (emp.abertura) {
      const dias = diasEntre(emp.abertura, e.hoje);
      const quando = `aberta em ${dataBrDe(emp.abertura)}`;
      if (dias < 90) add("alto", "Receita Federal", `Empresa com menos de 3 meses (${quando}).`);
      else if (dias < 365)
        add("atencao", "Receita Federal", `Empresa com menos de 1 ano (${quando}).`);
      else
        add("ok", "Receita Federal", `Empresa com ${Math.floor(dias / 365)} ano(s) (${quando}).`);
    }
    if (e.valor !== null && emp.capitalSocial !== null && emp.capitalSocial < e.valor)
      add(
        "atencao",
        "Receita Federal",
        `Capital social (${brl(emp.capitalSocial)}) menor que o valor do pedido (${brl(e.valor)}).`,
      );
    if (emp.mei && e.valor !== null && e.valor > PEDIDO_ALTO_MEI)
      add(
        "atencao",
        "Receita Federal",
        `MEI com pedido de ${brl(e.valor)}: acima do faturamento médio mensal permitido ao MEI (${brl(PEDIDO_ALTO_MEI)}).`,
      );
    if (emp.mei && emp.capitalSocial !== null && emp.capitalSocial > TETO_ANUAL_MEI)
      add(
        "atencao",
        "Receita Federal",
        `MEI declarando capital social de ${brl(emp.capitalSocial)}, acima do faturamento anual permitido ao MEI (${brl(TETO_ANUAL_MEI)}). Dado incoerente: confirme com o cliente se ainda é MEI e quem vai faturar.`,
      );
    const atividades = [emp.atividadePrincipal, ...emp.atividadesSecundarias].filter(
      (a): a is Atividade => !!a,
    );
    if (emp.atividadePrincipal && !atividades.some(ligadaAAlimentos))
      add(
        "atencao",
        "Receita Federal",
        `Nenhuma atividade de comércio ou alimentação no CNPJ (principal: ${emp.atividadePrincipal.descricao}). Confirme que o cliente revende alimentos.`,
      );
    if (e.cepEntrega && emp.endereco.cep && e.cepEntrega !== emp.endereco.cep)
      add(
        "atencao",
        "Política MiMo",
        `CEP de entrega diferente do endereço do CNPJ (${emp.endereco.municipio}/${emp.endereco.uf}). A política entrega só no endereço do CNPJ, salvo exceção aprovada.`,
      );
  } else if (r) {
    add("info", "Receita Federal", `Não consultada: ${r.motivo}`);
  }

  // Dívida ativa da União (dados abertos da PGFN, trimestrais)
  if (e.pgfn?.estado === "ok") {
    const { divida, referencia } = e.pgfn.dados;
    const F = "PGFN (dívida ativa)";
    const base = `base da PGFN de ${referenciaLegivel(referencia)}`;
    if (!divida || (!divida.cobranca.inscricoes && !divida.negociada.inscricoes))
      add("ok", F, `Nada inscrito na dívida ativa da União (${base}).`);
    else {
      const tipos = divida.sistemas.map((s) => ROTULO_SISTEMA_PGFN[s]).join(", ");
      if (divida.cobranca.inscricoes)
        add(
          "alto",
          F,
          `${divida.cobranca.inscricoes} inscrição(ões) em cobrança na dívida ativa da União somando ${brl(divida.cobranca.valor)}${divida.ajuizadas ? `, ${divida.ajuizadas} ajuizada(s)` : ""} (${tipos}; ${base}).`,
        );
      if (divida.negociada.inscricoes)
        add(
          divida.cobranca.inscricoes ? "info" : "atencao",
          F,
          `${divida.negociada.inscricoes} inscrição(ões) parcelada(s), garantida(s) ou suspensa(s) somando ${brl(divida.negociada.valor)} (${base}).`,
        );
    }
  } else if (e.pgfn) {
    add("info", "PGFN (dívida ativa)", `Não consultada: ${e.pgfn.motivo}`);
  }

  // Birô de crédito (consulta paga, só quando pedida)
  if (e.biro?.estado === "ok") {
    const b = e.biro.dados;
    const F = "Birô (QUOD)";
    if (b.score !== null) {
      const t = `Score ${b.score} de 1000${b.faixaScore ? ` (${b.faixaScore})` : ""}.`;
      add(b.score <= 600 ? "alto" : b.score <= 700 ? "atencao" : "ok", F, t);
    } else add("info", F, "O birô não informou score para este documento.");
    if (b.negativacoes.length) {
      const total = b.negativacoes.reduce((s, n) => s + (n.valor ?? 0), 0);
      add(
        "alto",
        F,
        `${b.negativacoes.length} negativação(ões)${total ? ` somando ${brl(total)}` : ""}.`,
      );
    }
    if (b.protestos.quantidade)
      add(
        "alto",
        F,
        `${b.protestos.quantidade} protesto(s) em cartório${b.protestos.valor ? ` (${brl(b.protestos.valor)})` : ""}.`,
      );
    if (b.chequesSemFundo)
      add("alto", F, `${b.chequesSemFundo} ocorrência(s) de cheque sem fundo.`);
    if (b.recuperacaoFalencia) add("alto", F, "Recuperação judicial ou falência registrada.");
    if (b.acoesJudiciais) add("atencao", F, `${b.acoesJudiciais} ação(ões) judicial(is).`);
    if (
      !b.negativacoes.length &&
      !b.protestos.quantidade &&
      !b.chequesSemFundo &&
      !b.recuperacaoFalencia
    )
      add("ok", F, "Nada consta em negativações, protestos, cheques sem fundo nem falência.");
  } else if (e.biro) {
    add("info", "Birô (QUOD)", `Não consultado: ${e.biro.motivo}`);
  }

  // Omie
  let clienteOmie: boolean | null = null;
  if (e.omie?.estado === "ok") {
    if (!e.omie.dados.encontrado) {
      clienteOmie = false;
      add("info", "Omie", "Não é cliente no Omie.");
    } else {
      clienteOmie = true;
      const o = e.omie.dados.resultado;
      if (o.bloqueado) add("alto", "Omie", "Faturamento bloqueado no cadastro do Omie.");
      if (o.inativo) add("atencao", "Omie", "Cliente inativo no Omie.");
      if (o.vencido > 0)
        add(
          "alto",
          "Omie",
          `${brl(o.vencido)} vencido em ${o.titulosVencidos} título(s), maior atraso de ${o.maiorAtrasoDias} dia(s).`,
        );
      else if (o.emAberto > 0) add("ok", "Omie", `${brl(o.emAberto)} a vencer, sem atraso.`);
      else add("ok", "Omie", "Cliente sem títulos em aberto no Omie.");
      if (o.disponivel !== null && o.disponivel < 0)
        add("atencao", "Omie", `Limite de crédito excedido em ${brl(-o.disponivel)}.`);
      else if (o.disponivel !== null && e.valor !== null && e.valor > o.disponivel)
        add(
          "atencao",
          "Omie",
          `Pedido de ${brl(e.valor)} acima do crédito disponível no Omie (${brl(o.disponivel)}).`,
        );
    }
  } else if (e.omie) {
    add("info", "Omie", `Não consultado: ${e.omie.motivo}`);
  }

  // Pedidos do painel
  let comprou: boolean | null = null;
  if (e.painel.estado === "ok") {
    const p = e.painel.dados;
    comprou = p.comprados > 0;
    if (p.comprados)
      add(
        "ok",
        "Pedidos MiMo",
        `Já comprou ${p.comprados} vez(es) pelo painel (${brl(p.valorComprado)}).`,
      );
    if (p.cancelados)
      add(
        "atencao",
        "Pedidos MiMo",
        `${p.cancelados} pedido(s) cancelado(s) antes no painel. Veja o motivo.`,
      );
    if (!p.pedidos) add("info", "Pedidos MiMo", "Nenhum pedido anterior no painel.");
  } else {
    add("info", "Pedidos MiMo", `Não consultados: ${e.painel.motivo}`);
  }

  const primeiraCompra =
    comprou === null && clienteOmie === null ? null : !(comprou || clienteOmie);
  const nivel: NivelRisco = sinais.some((s) => s.nivel === "alto")
    ? "alto"
    : sinais.some((s) => s.nivel === "atencao")
      ? "atencao"
      : "baixo";
  const precisaBiro = e.documento.length === 11 || primeiraCompra !== false;
  const biroOk = e.biro?.estado === "ok";
  const recomendacao =
    nivel === "alto"
      ? {
          titulo: "Vender só com Pix ou cartão",
          texto:
            "Pix com 5% de desconto ou cartão (sem juros até 3x). Boleto só com exceção aprovada pela Diretoria.",
        }
      : nivel === "atencao"
        ? {
            titulo: "Preferir Pix ou cartão",
            texto: biroOk
              ? "Boleto só com aprovação do Financeiro, depois de conferir os pontos de atenção."
              : "Boleto só com aprovação do Financeiro, depois de conferir os pontos de atenção e consultar o birô.",
          }
        : precisaBiro && !biroOk
          ? {
              titulo: "Consulte o birô antes de liberar boleto",
              texto:
                "Nada de errado nas fontes gratuitas. Na primeira compra, veja score, negativações e protestos no birô; o boleto exige cadastro completo e aprovação do Financeiro.",
            }
          : precisaBiro
            ? {
                titulo: "Boleto possível com aprovação do Financeiro",
                texto:
                  "Fontes gratuitas e birô sem restrições. Na primeira compra o boleto exige cadastro completo e aprovação do Financeiro.",
              }
            : {
                titulo: "Boleto liberado pela política",
                texto:
                  "Cliente com compras anteriores e sem pendências. O boleto segue a política (cadastro completo).",
              };
  return { nivel, primeiraCompra, sinais, recomendacao };
}

export const ROTULO_NIVEL_RISCO: Record<NivelRisco, string> = {
  baixo: "Risco baixo",
  atencao: "Atenção",
  alto: "Risco alto",
};

/** Consultas que não têm API pública: abrem no site oficial, preenchidas quando possível. */
export function consultasManuais(documento: string) {
  const pj = documento.length === 14;
  return [
    {
      titulo: "Dívida ativa da União (PGFN)",
      descricao: pj
        ? "Situação de hoje na lista de devedores (a consulta automática usa a base trimestral)."
        : "Lista de devedores da Procuradoria-Geral da Fazenda Nacional (CPF não vem nos dados abertos).",
      url: "https://www.listadevedores.pgfn.gov.br/",
    },
    {
      titulo: "Certidão de débitos federais",
      descricao: "Certidão negativa (ou positiva) de débitos da Receita e da PGFN.",
      url: pj
        ? "https://solucoes.receita.fazenda.gov.br/Servicos/certidaointernet/PJ/Emitir"
        : "https://solucoes.receita.fazenda.gov.br/Servicos/certidaointernet/PF/Emitir",
    },
    {
      titulo: "Protestos em cartório (CENPROT)",
      descricao: "Consulta gratuita de protestos em todo o país.",
      url: "https://www.pesquisaprotesto.com.br/",
    },
  ].map((c) => ({ ...c, documento: mascararDocumento(documento) }));
}
