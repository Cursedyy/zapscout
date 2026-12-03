import { z } from "zod";
import { apenasDigitos, mascararDocumento, type ResultadoCredito } from "./mimo-credito";
import { diasEntre } from "./mimo-inadimplencia";

/**
 * Consulta antes da venda (Análise de crédito): dados públicos do CNPJ (Receita Federal via
 * BrasilAPI, com ReceitaWS de reserva), sanções federais (CEIS/CNEP do Portal da Transparência),
 * pedidos do próprio painel e a situação no Omie, resumidos num parecer automático.
 * Módulo puro, sem rede. O parecer só informa: nunca bloqueia pedido nem substitui birô de
 * crédito (score, protestos e negativações não têm fonte pública e não aparecem aqui).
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

// ---------------------------------------------------------------- Sanções (CEIS/CNEP)

export type CadastroSancao = "CEIS" | "CNEP";
export type Sancao = {
  cadastro: CadastroSancao;
  tipo: string;
  orgao: string;
  /** AAAA-MM-DD */
  inicio: string | null;
  fim: string | null;
};

const dataTransparencia = (v: string) => dataBr(v) ?? dataIso(v.slice(0, 10));
const sancaoSchema = z.object({
  tipoSancao: z.object({ descricaoResumida: texto, descricaoPortal: texto }).nullish().catch(null),
  orgaoSancionador: z.object({ nome: texto }).nullish().catch(null),
  dataInicioSancao: texto,
  dataFimSancao: texto,
  sancionado: z.object({ codigoFormatado: texto }).nullish().catch(null),
});

/** Registros do Portal da Transparência; com CNPJ completo visível, só vale o documento idêntico. */
export function sancoesDaTransparencia(
  cadastro: CadastroSancao,
  json: unknown,
  documento: string,
): Sancao[] {
  if (!Array.isArray(json))
    throw Error(`O Portal da Transparência respondeu ${cadastro} num formato inesperado.`);
  return json.flatMap((bruto) => {
    const r = sancaoSchema.safeParse(bruto);
    if (!r.success) return [];
    const codigo = apenasDigitos(r.data.sancionado?.codigoFormatado ?? "");
    if (codigo.length === 14 && codigo !== documento) return [];
    return [
      {
        cadastro,
        tipo:
          r.data.tipoSancao?.descricaoResumida ||
          r.data.tipoSancao?.descricaoPortal ||
          "Sanção sem descrição",
        orgao: r.data.orgaoSancionador?.nome || "Órgão não informado",
        inicio: dataTransparencia(r.data.dataInicioSancao),
        fim: dataTransparencia(r.data.dataFimSancao),
      },
    ];
  });
}

export const sancaoVigente = (s: Sancao, hoje: string) => !s.fim || s.fim >= hoje;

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
  sancoes: FonteConsulta<Sancao[]>;
  omie: FonteConsulta<RespostaOmieFonte> | null;
  painel: FonteConsulta<HistoricoPainel>;
};

/** Divisões CNAE de quem revende ou usa alimentos: indústria (10, 11), atacado (46), varejo (47), alimentação (56). */
const DIVISOES_ALIMENTOS = ["10", "11", "46", "47", "56"];
const ligadaAAlimentos = (a: Atividade) =>
  DIVISOES_ALIMENTOS.includes(apenasDigitos(a.codigo).slice(0, 2));

/** Teto anual do MEI (R$ 81 mil) dividido por 12, em centavos. */
export const PEDIDO_ALTO_MEI = 675_000;

const brl = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBrDe = (iso: string) => iso.split("-").reverse().join("/");

export function parecerCredito(e: EntradaParecer): Parecer {
  const sinais: Sinal[] = [];
  const add = (nivel: NivelSinal, fonte: string, t: string) =>
    sinais.push({ nivel, fonte, texto: t });

  if (e.documento.length === 11)
    add(
      "info",
      "CPF",
      "Pessoa física: não há consulta pública de crédito para CPF. Anexe a consulta de birô (Serasa, Boa Vista ou a do Omie) antes de liberar boleto.",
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

  // Sanções
  if (e.sancoes.estado === "ok") {
    const vigentes = e.sancoes.dados.filter((s) => sancaoVigente(s, e.hoje));
    const encerradas = e.sancoes.dados.length - vigentes.length;
    if (vigentes.length)
      add(
        "alto",
        "Sanções federais",
        `${vigentes.length} sanção(ões) vigente(s) no ${[...new Set(vigentes.map((s) => s.cadastro))].join("/")}.`,
      );
    if (encerradas)
      add("atencao", "Sanções federais", `${encerradas} sanção(ões) já encerrada(s) no CEIS/CNEP.`);
    if (!e.sancoes.dados.length) add("ok", "Sanções federais", "Nada no CEIS nem no CNEP.");
  } else {
    add("info", "Sanções federais", `Não consultadas: ${e.sancoes.motivo}`);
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
  const semBiro = e.documento.length === 11 || primeiraCompra !== false;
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
            texto:
              "Boleto só com aprovação do Financeiro, depois de conferir os pontos de atenção e anexar uma consulta de birô (Serasa ou Boa Vista).",
          }
        : semBiro
          ? {
              titulo: "Boleto possível com aprovação do Financeiro",
              texto:
                "Nada de errado nas fontes públicas. Na primeira compra o boleto exige cadastro completo e aprovação do Financeiro: anexe a consulta de birô para definir o limite.",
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
      descricao: "Lista de devedores da Procuradoria-Geral da Fazenda Nacional.",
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
      titulo: "Consulta de crédito no Omie (birô)",
      descricao:
        "Score, protestos e negativações pela Boa Vista/Quod, paga por consulta na tela do Omie.",
      url: "https://app.omie.com.br/",
    },
    {
      titulo: "Protestos em cartório (CENPROT)",
      descricao: "Consulta gratuita de protestos em todo o país.",
      url: "https://www.pesquisaprotesto.com.br/",
    },
  ].map((c) => ({ ...c, documento: mascararDocumento(documento) }));
}
