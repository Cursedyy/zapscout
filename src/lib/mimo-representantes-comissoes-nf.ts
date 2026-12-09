import { z } from "zod";
import { textoOmie } from "./mimo-omie-texto";
import { classificarStatus, dataOmieParaIso, type SituacaoTitulo } from "./mimo-inadimplencia";
import {
  calcularComissaoCentavos,
  formatarBps,
  type PeriodoRepresentantes,
  type RepresentanteComercial,
} from "./mimo-representantes-comerciais";
import {
  documentoNormalizado,
  normalizarNotasOmie,
  reaisOmieParaCentavos,
} from "./mimo-representantes-omie";

/**
 * Aba "Clientes e comissões": uma linha por NF-e de venda do Omie feita por representante,
 * no modelo da planilha "Gestão Executiva | Representantes". Módulo puro (navegador e servidor);
 * dinheiro em centavos inteiros. Regras em docs/mimo-representantes-comerciais.md.
 *
 * Do Omie: NF (emissão, saída, número, cliente, produtos − desconto), pedido (vendedor, etapa,
 * devolução) e contas a receber (parcelas, vencimentos, recebimento).
 * Do painel: vínculo vendedor do Omie → representante e os lançamentos por NF que o Omie não
 * tem (carregamento, entrega, valor devolvido, recebimento confirmado, comissão paga).
 *
 * Regra de pagamento: dia 10 do mês seguinte ao (último) vencimento, desde que a entrega
 * esteja concluída, a NF esteja recebida por inteiro e o processo esteja 100% concluído.
 */

// ---------------------------------------------------------------- dados do Omie

const codigo = z
  .union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)])
  .pipe(z.number().int().nonnegative().safe());
const texto = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => (v === null || v === undefined ? "" : String(v).trim()));
const valor = z.union([z.number(), z.string()]).nullish();

const extrasNotaSchema = z.object({
  compl: z.object({ nIdNF: codigo, nIdPedido: codigo.nullish(), cChaveNFe: texto }),
  ide: z.object({ dSaiEnt: texto, nNF: texto }),
  total: z.object({ ICMSTot: z.object({ vProd: valor, vDesc: valor }) }),
});

export type NotaComissao = {
  /** nIdNF do Omie. */
  id: number;
  /** Número da NF sem zeros à esquerda. */
  numero: string;
  emissao: string;
  /** Data de saída da NF (dSaiEnt); null se ausente. */
  saida: string | null;
  cliente: number;
  documento: string;
  razao: string;
  chave: string;
  pedido: number | null;
  /** Valor total dos produtos menos descontos (vProd − vDesc), sem frete, IPI ou ST. */
  produtos: number;
};

/**
 * NF-e de venda válidas do período (mesmos filtros do faturamento por representante:
 * saída, finalidade normal, autorizadas) com os campos extras da planilha.
 */
export function normalizarNotasComissao(registros: unknown[], periodo: PeriodoRepresentantes) {
  const base = normalizarNotasOmie(registros, periodo);
  const extras = new Map<number, z.infer<typeof extrasNotaSchema>>();
  for (const r of registros) {
    const e = extrasNotaSchema.safeParse(r);
    if (e.success && !extras.has(e.data.compl.nIdNF)) extras.set(e.data.compl.nIdNF, e.data);
  }
  const notas: NotaComissao[] = [];
  let semProdutos = 0;
  for (const n of base.notas) {
    const e = extras.get(n.id);
    const prod = e ? reaisOmieParaCentavos(e.total.ICMSTot.vProd ?? 0) : null;
    const desc = e ? reaisOmieParaCentavos(e.total.ICMSTot.vDesc ?? 0) : null;
    if (!e || prod === null || desc === null || desc > prod) {
      semProdutos++;
      continue;
    }
    notas.push({
      id: n.id,
      numero: e.ide.nNF.replace(/^0+(?=\d)/, "") || n.numero,
      emissao: n.emissao,
      saida: dataOmieParaIso(e.ide.dSaiEnt),
      cliente: n.cliente,
      documento: n.documento,
      razao: n.razao ?? "",
      chave: e.compl.cChaveNFe.replace(/\D/g, ""),
      pedido: e.compl.nIdPedido || null,
      produtos: prod - desc,
    });
  }
  notas.sort((a, b) => a.emissao.localeCompare(b.emissao) || a.id - b.id);
  return { notas, invalidas: base.invalidas + semProdutos };
}

const pedidoSchema = z.object({
  cabecalho: z.object({ codigo_pedido: codigo, etapa: texto }),
  informacoes_adicionais: z.object({ codVend: codigo.nullish() }).nullish(),
  infoCadastro: z.object({ devolvido: texto, devolvido_parcial: texto }).nullish(),
});

export type PedidoComissao = {
  id: number;
  /** Código do vendedor no Omie; null = venda sem vendedor. */
  vendedor: number | null;
  etapa: string;
  /** O Omie marcou o pedido como devolvido (total ou parcialmente). */
  devolvido: boolean;
};

export function normalizarPedidosComissao(registros: unknown[]) {
  const pedidos = new Map<number, PedidoComissao>();
  for (const r of registros) {
    const p = pedidoSchema.safeParse(r);
    if (!p.success || p.data.cabecalho.codigo_pedido <= 0) continue;
    const info = p.data.infoCadastro;
    pedidos.set(p.data.cabecalho.codigo_pedido, {
      id: p.data.cabecalho.codigo_pedido,
      vendedor: p.data.informacoes_adicionais?.codVend || null,
      etapa: p.data.cabecalho.etapa,
      devolvido: info?.devolvido === "S" || info?.devolvido_parcial === "S",
    });
  }
  return [...pedidos.values()];
}

const tituloSchema = z.object({
  codigo_lancamento_omie: codigo,
  data_vencimento: z.string(),
  valor_documento: valor,
  status_titulo: z.string().trim().min(1),
  chave_nfe: texto,
  nCodPedido: codigo.nullish(),
  numero_documento_fiscal: texto,
});

export type TituloComissao = {
  id: number;
  chave: string;
  pedido: number | null;
  /** Número da NF sem zeros à esquerda. */
  nf: string;
  vencimento: string;
  valor: number;
  situacao: SituacaoTitulo;
};

/** Contas a receber ligadas a NF-e (chave ou pedido + número da NF). */
export function normalizarTitulosComissao(registros: unknown[]) {
  const out = new Map<number, TituloComissao>();
  for (const r of registros) {
    const t = tituloSchema.safeParse(r);
    if (!t.success) continue;
    const vencimento = dataOmieParaIso(t.data.data_vencimento);
    const v = reaisOmieParaCentavos(t.data.valor_documento ?? 0);
    const chave = t.data.chave_nfe.replace(/\D/g, "");
    const nf = t.data.numero_documento_fiscal.replace(/^0+(?=\d)/, "");
    if (!vencimento || v === null || (!chave && !(t.data.nCodPedido && nf))) continue;
    out.set(t.data.codigo_lancamento_omie, {
      id: t.data.codigo_lancamento_omie,
      chave,
      pedido: t.data.nCodPedido || null,
      nf,
      vencimento,
      valor: v,
      situacao: classificarStatus(t.data.status_titulo),
    });
  }
  return [...out.values()];
}

export type VendedorOmie = { codigo: number; nome: string };

const vendedorSchema = z.object({ codigo: codigo, nome: texto.transform(textoOmie) });
export function normalizarVendedoresOmie(registros: unknown[]): VendedorOmie[] {
  const out = new Map<number, VendedorOmie>();
  for (const r of registros) {
    const v = vendedorSchema.safeParse(r);
    if (v.success && v.data.codigo > 0) out.set(v.data.codigo, v.data);
  }
  return [...out.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** O que o servidor devolve do Omie (já normalizado e sem dados internos). */
export type DadosOmieComissoes = {
  periodo: PeriodoRepresentantes;
  geradoEm: string;
  notas: NotaComissao[];
  pedidos: PedidoComissao[];
  titulos: TituloComissao[];
  vendedores: VendedorOmie[];
  avisos: string[];
};
export type RespostaOmieComissoes =
  { disponivel: false; mensagem: string } | { disponivel: true; dados: DadosOmieComissoes };

// ---------------------------------------------------------------- dados do painel

export type VinculoVendedorOmie = {
  omie_vendedor: number;
  representante_id: string;
  nome_omie: string;
};

export type LancamentoComissaoNf = {
  omie_nf: number;
  numero_nf: string;
  data_carregamento: string | null;
  data_entrega: string | null;
  devolucao_centavos: number | null;
  recebimento_confirmado: boolean;
  comissao_paga_em: string | null;
  observacao: string;
  versao: number;
  updated_at?: string;
};

const dataOpcional = z
  .union([z.literal(""), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)])
  .transform((v) => v || null)
  .refine(
    (v) => v === null || !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime()),
    "Data inválida.",
  );

export const lancamentoComissaoNfSchema = z
  .object({
    omie_nf: z.number().int().positive().safe(),
    numero_nf: z.string().trim().max(20),
    versao: z.number().int().nonnegative(),
    data_carregamento: dataOpcional,
    data_entrega: dataOpcional,
    devolucao_centavos: z.number().int().min(0).max(100_000_000_000).nullable(),
    recebimento_confirmado: z.boolean(),
    comissao_paga_em: dataOpcional,
    observacao: z.string().trim().max(500),
  })
  .strict()
  .refine((l) => !l.data_carregamento || !l.data_entrega || l.data_entrega >= l.data_carregamento, {
    message: "A entrega não pode ser antes do carregamento.",
    path: ["data_entrega"],
  });
export type LancamentoComissaoNfEntrada = z.output<typeof lancamentoComissaoNfSchema>;

export const vinculoVendedorSchema = z
  .object({
    omie_vendedor: z.number().int().positive().safe(),
    representante_id: z.string().uuid().nullable(),
    nome_omie: z.string().trim().max(200),
  })
  .strict();

// ---------------------------------------------------------------- regras

/** Dia 10 do mês seguinte à data (AAAA-MM-DD). */
export function dataPagamentoComissao(vencimento: string) {
  const [a, m] = vencimento.split("-").map(Number);
  const ano = m === 12 ? a + 1 : a;
  const mes = m === 12 ? 1 : m + 1;
  return `${ano}-${String(mes).padStart(2, "0")}-10`;
}

const dias = (de: string, ate: string) =>
  Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86400000);

export type StatusComissao = "paga" | "a_pagar" | "programada" | "retida" | "sem_vencimento";
export const ROTULO_STATUS_COMISSAO: Record<StatusComissao, string> = {
  paga: "Paga",
  a_pagar: "A pagar",
  programada: "Programada",
  retida: "Retida",
  sem_vencimento: "Sem vencimento",
};
export type SituacaoRecebimento =
  "recebido" | "confirmado" | "aberto" | "cancelado_omie" | "sem_titulo";
export const ROTULO_RECEBIMENTO: Record<SituacaoRecebimento, string> = {
  recebido: "Recebido (Omie)",
  confirmado: "Recebido (confirmado no painel)",
  aberto: "Em aberto",
  cancelado_omie: "Título cancelado no Omie",
  sem_titulo: "Sem título no Omie",
};
export type StatusEntrega = "concluida" | "em_entrega" | "pendente";
export const ROTULO_ENTREGA: Record<StatusEntrega, string> = {
  concluida: "Concluída",
  em_entrega: "Em entrega (Omie)",
  pendente: "Pendente",
};

export type LinhaComissaoNf = {
  nf: number;
  numero: string;
  representanteId: string;
  representante: string;
  vendedorOmie: string;
  emissao: string;
  carregamento: string | null;
  /** De onde veio a data de carregamento. */
  carregamentoFonte: "painel" | "nf" | null;
  cliente: string;
  documento: string;
  produtos: number;
  /** Dias de cada parcela, como na planilha: "30/45/60". */
  prazo: string;
  vencimentos: string[];
  devolucao: {
    /** Omie marcou o pedido como devolvido. */
    omie: boolean;
    /** Valor lançado no painel; null = não informado. */
    centavos: number | null;
  };
  comissaoBps: number;
  /** Base da comissão = produtos − devolução informada. */
  base: number;
  comissao: number;
  dataPagamento: string | null;
  status: StatusComissao;
  /** O que ainda falta para liberar a comissão. */
  pendencias: string[];
  entrega: { data: string | null; status: StatusEntrega };
  recebimento: { situacao: SituacaoRecebimento; recebidos: number; parcelas: number };
  lancamento: LancamentoComissaoNf | null;
};

export type VendedorSemVinculo = VendedorOmie & { notas: number; produtos: number };

export type ResultadoComissoesNf = {
  linhas: LinhaComissaoNf[];
  vendedoresSemVinculo: VendedorSemVinculo[];
  /** NF sem vendedor no pedido do Omie (venda direta): ficam fora da aba. */
  semVendedor: { notas: number; produtos: number };
  /** NF cujo pedido não veio do Omie: não dá para saber o vendedor. */
  semPedido: number;
};

const soma = (a: number, b: number) => {
  const r = a + b;
  if (!Number.isSafeInteger(r)) throw Error("Total acima do limite seguro.");
  return r;
};

export function montarComissoesNf(input: {
  dados: DadosOmieComissoes;
  representantes: Pick<RepresentanteComercial, "id" | "nome" | "comissao_bps">[];
  vinculos: VinculoVendedorOmie[];
  lancamentos: LancamentoComissaoNf[];
  /** Hoje em São Paulo (AAAA-MM-DD). */
  hoje: string;
}): ResultadoComissoesNf {
  const { dados, hoje } = input;
  const reps = new Map(input.representantes.map((r) => [r.id, r]));
  const repDoVendedor = new Map(
    input.vinculos
      .filter((v) => reps.has(v.representante_id))
      .map((v) => [v.omie_vendedor, reps.get(v.representante_id)!]),
  );
  const nomeVendedor = new Map(dados.vendedores.map((v) => [v.codigo, v.nome]));
  const pedidos = new Map(dados.pedidos.map((p) => [p.id, p]));
  const lancamentos = new Map(input.lancamentos.map((l) => [Number(l.omie_nf), l]));
  const porChave = new Map<string, TituloComissao[]>();
  const porPedidoNf = new Map<string, TituloComissao[]>();
  for (const t of dados.titulos) {
    if (t.chave) porChave.set(t.chave, [...(porChave.get(t.chave) ?? []), t]);
    else if (t.pedido) {
      const k = `${t.pedido}:${t.nf}`;
      porPedidoNf.set(k, [...(porPedidoNf.get(k) ?? []), t]);
    }
  }

  const linhas: LinhaComissaoNf[] = [];
  const semVinculo = new Map<number, VendedorSemVinculo>();
  const semVendedor = { notas: 0, produtos: 0 };
  let semPedido = 0;

  for (const n of dados.notas) {
    const pedido = n.pedido ? pedidos.get(n.pedido) : undefined;
    if (!pedido) {
      semPedido++;
      continue;
    }
    if (!pedido.vendedor) {
      semVendedor.notas++;
      semVendedor.produtos = soma(semVendedor.produtos, n.produtos);
      continue;
    }
    const rep = repDoVendedor.get(pedido.vendedor);
    if (!rep) {
      const v = semVinculo.get(pedido.vendedor) ?? {
        codigo: pedido.vendedor,
        nome: nomeVendedor.get(pedido.vendedor) ?? `Vendedor ${pedido.vendedor}`,
        notas: 0,
        produtos: 0,
      };
      v.notas++;
      v.produtos = soma(v.produtos, n.produtos);
      semVinculo.set(pedido.vendedor, v);
      continue;
    }
    const lanc = lancamentos.get(n.id) ?? null;

    // Títulos: pela chave da NF; sem chave, pelo pedido + número da NF.
    const todos = [
      ...(n.chave ? (porChave.get(n.chave) ?? []) : []),
      ...(porPedidoNf.get(`${n.pedido}:${n.numero}`) ?? []),
    ];
    const validos = todos.filter((t) => t.situacao !== "cancelado");
    const parcelas = (validos.length ? validos : todos).sort((a, b) =>
      a.vencimento.localeCompare(b.vencimento),
    );
    const vencimentos = parcelas.map((t) => t.vencimento);
    const recebidos = validos.filter((t) => t.situacao === "recebido").length;
    let receb: SituacaoRecebimento = !todos.length
      ? "sem_titulo"
      : !validos.length
        ? "cancelado_omie"
        : recebidos === validos.length
          ? "recebido"
          : "aberto";
    if (receb !== "recebido" && lanc?.recebimento_confirmado) receb = "confirmado";

    const entrega: LinhaComissaoNf["entrega"] = lanc?.data_entrega
      ? { data: lanc.data_entrega, status: "concluida" }
      : { data: null, status: pedido.etapa === "70" ? "em_entrega" : "pendente" };

    const devolCent = lanc?.devolucao_centavos ?? null;
    const base = Math.max(0, n.produtos - (devolCent ?? 0));
    const comissao = calcularComissaoCentavos(base, rep.comissao_bps);
    const ultimo = vencimentos.at(-1) ?? null;
    const dataPagamento = ultimo ? dataPagamentoComissao(ultimo) : null;

    const pendencias: string[] = [];
    if (entrega.status !== "concluida") pendencias.push("Entrega não confirmada");
    if (receb === "aberto")
      pendencias.push(`Recebimento: ${recebidos} de ${validos.length} parcela(s)`);
    if (receb === "cancelado_omie")
      pendencias.push("Título cancelado no Omie: confirme o recebimento");
    if (receb === "sem_titulo") pendencias.push("Sem título a receber no Omie");
    if (pedido.devolvido && devolCent === null)
      pendencias.push("Devolução no Omie: informe o valor devolvido");

    let status: StatusComissao;
    if (lanc?.comissao_paga_em) status = "paga";
    else if (!dataPagamento) status = "sem_vencimento";
    else if (hoje < dataPagamento) status = "programada";
    else status = pendencias.length ? "retida" : "a_pagar";

    linhas.push({
      nf: n.id,
      numero: n.numero,
      representanteId: rep.id,
      representante: rep.nome,
      vendedorOmie: nomeVendedor.get(pedido.vendedor) ?? "",
      emissao: n.emissao,
      carregamento: lanc?.data_carregamento ?? n.saida,
      carregamentoFonte: lanc?.data_carregamento ? "painel" : n.saida ? "nf" : null,
      cliente: n.razao,
      documento: documentoNormalizado(n.documento),
      produtos: n.produtos,
      prazo: vencimentos.map((v) => dias(n.emissao, v)).join("/"),
      vencimentos,
      devolucao: { omie: pedido.devolvido, centavos: devolCent },
      comissaoBps: rep.comissao_bps,
      base,
      comissao,
      dataPagamento,
      status,
      pendencias,
      entrega,
      recebimento: { situacao: receb, recebidos, parcelas: validos.length },
      lancamento: lanc,
    });
  }
  return {
    linhas,
    vendedoresSemVinculo: [...semVinculo.values()].sort((a, b) => b.produtos - a.produtos),
    semVendedor,
    semPedido,
  };
}

// ---------------------------------------------------------------- filtros, totais e CSV

export type FiltroComissoesNf = {
  representanteId?: string;
  status?: StatusComissao | "";
  busca?: string;
  /** Alguma parcela vence a partir desta data (AAAA-MM-DD). */
  vencimentoDe?: string;
  /** Alguma parcela vence até esta data (AAAA-MM-DD). */
  vencimentoAte?: string;
  /** Data de pagamento da comissão (dia 10) ou, se paga, a data em que foi paga. */
  pagamento?: string;
};

/** Data de pagamento mostrada na linha: a data em que foi paga ou o dia 10 previsto. */
export const dataPagamentoLinha = (l: LinhaComissaoNf) =>
  l.lancamento?.comissao_paga_em ?? l.dataPagamento;

/** Datas de pagamento distintas das linhas, em ordem, para o filtro. */
export function datasPagamento(linhas: LinhaComissaoNf[]) {
  return [...new Set(linhas.map(dataPagamentoLinha).filter((d): d is string => Boolean(d)))].sort();
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filtrarComissoesNf(linhas: LinhaComissaoNf[], f: FiltroComissoesNf) {
  const q = semAcento(f.busca?.trim() ?? "");
  const dig = q.replace(/\D/g, "");
  return linhas.filter(
    (l) =>
      (!f.representanteId || l.representanteId === f.representanteId) &&
      (!f.status || l.status === f.status) &&
      (!f.vencimentoDe && !f.vencimentoAte
        ? true
        : l.vencimentos.some(
            (v) =>
              (!f.vencimentoDe || v >= f.vencimentoDe) &&
              (!f.vencimentoAte || v <= f.vencimentoAte),
          )) &&
      (!f.pagamento || dataPagamentoLinha(l) === f.pagamento) &&
      (!q ||
        semAcento(l.cliente).includes(q) ||
        l.numero === q.replace(/^0+/, "") ||
        (dig.length >= 4 && l.documento.includes(dig))),
  );
}

export function totaisComissoesNf(linhas: LinhaComissaoNf[]) {
  const t = {
    notas: linhas.length,
    produtos: 0,
    comissao: 0,
    porStatus: { paga: 0, a_pagar: 0, programada: 0, retida: 0, sem_vencimento: 0 } as Record<
      StatusComissao,
      number
    >,
  };
  for (const l of linhas) {
    t.produtos = soma(t.produtos, l.produtos);
    t.comissao = soma(t.comissao, l.comissao);
    t.porStatus[l.status] = soma(t.porStatus[l.status], l.comissao);
  }
  return t;
}

/** Comissão por data de pagamento ainda não paga (próximos dias 10). */
export function agendaPagamentos(linhas: LinhaComissaoNf[]) {
  const m = new Map<string, { data: string; comissao: number; notas: number; liberadas: number }>();
  for (const l of linhas) {
    if (l.status === "paga" || !l.dataPagamento) continue;
    const a = m.get(l.dataPagamento) ?? {
      data: l.dataPagamento,
      comissao: 0,
      notas: 0,
      liberadas: 0,
    };
    a.comissao = soma(a.comissao, l.comissao);
    a.notas++;
    if (!l.pendencias.length) a.liberadas = soma(a.liberadas, l.comissao);
    m.set(l.dataPagamento, a);
  }
  return [...m.values()].sort((a, b) => a.data.localeCompare(b.data));
}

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
const br = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

/** Mesmas colunas da planilha "Gestão Executiva | Representantes" (";", BOM, sem fórmulas). */
export function csvComissoesNf(linhas: LinhaComissaoNf[]) {
  const cab = [
    "Representante",
    "Data Faturamento",
    "Data Carregamento",
    "Nº NF",
    "Cliente",
    "Valor TT Produtos (R$)",
    "Prazo",
    "Data/Vencimento",
    "Devolução (R$)",
    "% Comissão",
    "Comissão (R$)",
    "Data Pgto Comissão",
    "Status Comissão",
    "Data Entrega",
    "Status Entrega",
    "Recebimento",
    "Pendências",
  ];
  const corpo = linhas.map((l) => [
    l.representante,
    br(l.emissao),
    br(l.carregamento),
    l.numero,
    l.cliente,
    decimal(l.produtos),
    l.prazo,
    l.vencimentos.map(br).join(" - "),
    l.devolucao.centavos !== null
      ? decimal(l.devolucao.centavos)
      : l.devolucao.omie
        ? "Sim (valor não informado)"
        : "Não",
    formatarBps(l.comissaoBps),
    decimal(l.comissao),
    l.lancamento?.comissao_paga_em ? br(l.lancamento.comissao_paga_em) : br(l.dataPagamento),
    ROTULO_STATUS_COMISSAO[l.status],
    br(l.entrega.data),
    ROTULO_ENTREGA[l.entrega.status],
    ROTULO_RECEBIMENTO[l.recebimento.situacao],
    l.pendencias.join("; "),
  ]);
  const t = totaisComissoesNf(linhas);
  corpo.push([
    "Total",
    "",
    "",
    "",
    `${t.notas} nota(s)`,
    decimal(t.produtos),
    "",
    "",
    "",
    "",
    decimal(t.comissao),
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
  return "﻿" + [cab, ...corpo].map((r) => r.map(celula).join(";")).join("\r\n");
}

/** Hoje em São Paulo (AAAA-MM-DD). */
export function hojeSaoPaulo(agora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

/** Período padrão da aba: do 1º dia de 5 meses atrás até hoje (cobre prazos de até 150 dias). */
export function periodoPadraoComissoes(agora = new Date()): PeriodoRepresentantes {
  const hoje = hojeSaoPaulo(agora);
  let [a, m] = hoje.split("-").map(Number);
  m -= 5;
  if (m < 1) {
    m += 12;
    a -= 1;
  }
  return { de: `${a}-${String(m).padStart(2, "0")}-01`, ate: hoje };
}
