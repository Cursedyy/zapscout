import { z } from "zod";
import { documentoNormalizado } from "./mimo-representantes-omie";

/**
 * Faturar pedidos do Tira-pedido a partir das NF-e de saída do Omie. Módulo puro (navegador e
 * servidor), dinheiro em centavos inteiros. Regras em docs/mimo-faturar-pelo-omie.md.
 *
 * O cruzamento é só uma SUGESTÃO: quem fatura continua sendo uma pessoa autorizada, pelo mesmo
 * caminho do botão "Faturar" (mesmas validações e histórico), com a data de emissão da NF.
 */

/** Até 92 dias por consulta, para caber no tempo de uma chamada ao Omie. */
export const MAX_DIAS_FATURAR_OMIE = 92;

export const periodoFaturarOmieSchema = z
  .object({
    de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict()
  .superRefine((p, ctx) => {
    const d = (s: string) => {
      const x = new Date(`${s}T12:00:00Z`);
      return Number.isNaN(x.getTime()) || x.toISOString().slice(0, 10) !== s ? null : x;
    };
    const de = d(p.de);
    const ate = d(p.ate);
    if (!de || !ate) ctx.addIssue({ code: "custom", message: "Data inválida." });
    else if (de > ate) ctx.addIssue({ code: "custom", message: "Início depois do fim." });
    else if (ate.getTime() - de.getTime() > (MAX_DIAS_FATURAR_OMIE - 1) * 86400000)
      ctx.addIssue({
        code: "custom",
        message: `Use um período de até ${MAX_DIAS_FATURAR_OMIE} dias.`,
      });
  });
export type PeriodoFaturarOmie = z.infer<typeof periodoFaturarOmieSchema>;

/** Últimos 60 dias até hoje, em datas comerciais de São Paulo. */
export function periodoFaturarPadrao(agora = new Date()): PeriodoFaturarOmie {
  const dia = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  return { de: dia(new Date(agora.getTime() - 59 * 86400000)), ate: dia(agora) };
}

export type NotaParaFaturar = {
  id: number;
  numero: string;
  emissao: string;
  documento: string;
  valor: number;
};

export type PedidoParaFaturar = {
  id: string;
  numero: number;
  versao: number;
  cliente: string;
  documento: string;
  total: number;
  produtos: number;
  /** Motivo pelo qual o pedido não pode ser faturado agora (PIX sem recebimento, pendências…). */
  bloqueio: string | null;
};

/** Pedido já faturado/enviado/entregue, usado só para não sugerir de novo a mesma NF. */
export type PedidoJaFaturado = {
  documento: string;
  faturadoEm: string | null;
  total: number;
  produtos: number;
};

export type Candidata = NotaParaFaturar & {
  /** NF − total do pedido, em centavos. */
  diferenca: number;
  /** Valor da NF bate com o total do pedido ou com o valor dos produtos (sem frete). */
  confere: boolean;
};

export type SituacaoFaturar = "pronto" | "escolher" | "sem_nota" | "sem_documento" | "bloqueado";

export type LinhaFaturar = {
  pedido: PedidoParaFaturar;
  candidatas: Candidata[];
  /** NF sugerida (id) quando o cruzamento é inequívoco. */
  sugerida: number | null;
  situacao: SituacaoFaturar;
};

export const ROTULO_SITUACAO_FATURAR: Record<SituacaoFaturar, string> = {
  pronto: "NF encontrada",
  escolher: "Escolha a NF",
  sem_nota: "Sem NF no período",
  sem_documento: "Pedido sem CNPJ/CPF",
  bloqueado: "Não pode faturar",
};

/** Tolerância de valor: R$ 1,00 ou 0,5% do valor, o que for maior. */
export function toleranciaCentavos(valor: number) {
  return Math.max(100, Math.round(Math.abs(valor) * 0.005));
}

export function valorConfere(nota: number, pedido: { total: number; produtos: number }) {
  const perto = (alvo: number) => alvo > 0 && Math.abs(nota - alvo) <= toleranciaCentavos(alvo);
  return perto(pedido.total) || perto(pedido.produtos);
}

/**
 * Cruza NFs e pedidos confirmados pelo CNPJ/CPF do destinatário.
 * - NF que já corresponde a um pedido faturado (mesmo documento, data de faturamento igual à
 *   emissão e valor que confere) não é oferecida de novo.
 * - Sugestão só quando há exatamente UMA NF com valor que confere para o pedido e essa NF
 *   não confere com nenhum outro pedido confirmado do mesmo cliente.
 * - Nada é decidido por nome de cliente.
 */
export function cruzarNotasPedidos(input: {
  notas: NotaParaFaturar[];
  pedidos: PedidoParaFaturar[];
  faturados: PedidoJaFaturado[];
}): LinhaFaturar[] {
  const usadas = new Set<number>();
  for (const f of input.faturados) {
    const doc = documentoNormalizado(f.documento);
    if (!doc || !f.faturadoEm) continue;
    const nota = input.notas.find(
      (n) =>
        !usadas.has(n.id) &&
        n.documento === doc &&
        n.emissao === f.faturadoEm &&
        valorConfere(n.valor, f),
    );
    if (nota) usadas.add(nota.id);
  }
  const livres = input.notas.filter((n) => n.documento && !usadas.has(n.id));
  const porDocumento = new Map<string, NotaParaFaturar[]>();
  for (const n of livres)
    porDocumento.set(n.documento, [...(porDocumento.get(n.documento) ?? []), n]);
  const pedidosPorDocumento = new Map<string, PedidoParaFaturar[]>();
  for (const p of input.pedidos) {
    const doc = documentoNormalizado(p.documento);
    if (doc) pedidosPorDocumento.set(doc, [...(pedidosPorDocumento.get(doc) ?? []), p]);
  }

  const linhas = input.pedidos.map((pedido): LinhaFaturar => {
    const doc = documentoNormalizado(pedido.documento);
    if (!doc) return { pedido, candidatas: [], sugerida: null, situacao: "sem_documento" };
    const candidatas = (porDocumento.get(doc) ?? [])
      .map((n) => ({
        ...n,
        diferenca: n.valor - pedido.total,
        confere: valorConfere(n.valor, pedido),
      }))
      .sort(
        (a, b) =>
          Number(b.confere) - Number(a.confere) ||
          Math.abs(a.diferenca) - Math.abs(b.diferenca) ||
          a.emissao.localeCompare(b.emissao),
      );
    if (pedido.bloqueio) return { pedido, candidatas, sugerida: null, situacao: "bloqueado" };
    if (!candidatas.length) return { pedido, candidatas, sugerida: null, situacao: "sem_nota" };
    const conferem = candidatas.filter((c) => c.confere);
    const irmaos = (pedidosPorDocumento.get(doc) ?? []).filter(
      (p) => p.id !== pedido.id && !p.bloqueio,
    );
    const unica =
      conferem.length === 1 && !irmaos.some((p) => valorConfere(conferem[0].valor, p))
        ? conferem[0].id
        : null;
    return { pedido, candidatas, sugerida: unica, situacao: unica ? "pronto" : "escolher" };
  });

  // Uma NF sugerida para dois pedidos (não deveria acontecer) deixa de ser sugestão nos dois.
  const contagem = new Map<number, number>();
  for (const l of linhas)
    if (l.sugerida) contagem.set(l.sugerida, (contagem.get(l.sugerida) ?? 0) + 1);
  return linhas
    .map((l) =>
      l.sugerida && (contagem.get(l.sugerida) ?? 0) > 1
        ? { ...l, sugerida: null, situacao: "escolher" as const }
        : l,
    )
    .sort(
      (a, b) =>
        ORDEM_SITUACAO[a.situacao] - ORDEM_SITUACAO[b.situacao] ||
        a.pedido.numero - b.pedido.numero,
    );
}

const ORDEM_SITUACAO: Record<SituacaoFaturar, number> = {
  pronto: 0,
  escolher: 1,
  bloqueado: 2,
  sem_nota: 3,
  sem_documento: 4,
};

/** Recusa a mesma NF escolhida para mais de um pedido. Devolve a mensagem ou null. */
export function erroEscolhas(escolhas: ReadonlyMap<string, number>) {
  const vistos = new Set<number>();
  for (const nota of escolhas.values()) {
    if (vistos.has(nota)) return "A mesma NF foi escolhida para mais de um pedido.";
    vistos.add(nota);
  }
  return null;
}
