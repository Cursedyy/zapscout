import {
  dinheiro,
  temRemessaPrincipal,
  vencimentosBoleto,
  type Pedido,
  type PedidoSalvo,
  type Recebimento,
} from "./mimo-pedido";

/**
 * Situação de pagamento e de frete de um pedido, para o Painel de pedidos, o editor e o
 * Rastreamento. Só leitura: usa os recebimentos confirmados pela gestão (centavos inteiros) e o que
 * o documento do pedido declara. Nada aqui bloqueia faturar ou enviar.
 */
export type TomSituacao = "ativo" | "atencao" | "neutro";
type PedidoSituacao = Pick<PedidoSalvo, "total" | "frete" | "status" | "documento"> & {
  recebimentos?: Recebimento[] | null;
};

type PedidoCobranca = Pick<PedidoSalvo, "total" | "status"> & {
  documento: Pick<Pedido, "pagamento">;
  recebimentos?: Recebimento[] | null;
};

export type SituacaoPagamento = {
  codigo:
    | "pago"
    | "parcial"
    | "nao_pago"
    | "cartao_sem_baixa"
    | "boleto_a_vencer"
    | "boleto_sem_baixa"
    | "sem_cobranca";
  rotulo: string;
  tom: TomSituacao;
  detalhe: string;
  recebido: number;
  falta: number;
};

export function totalRecebido(recebimentos: Recebimento[] | null | undefined) {
  return (recebimentos ?? []).reduce(
    (soma, r) => soma + (r && Number.isSafeInteger(r.valor) && r.valor > 0 ? r.valor : 0),
    0,
  );
}

const dataBr = (iso: string) => iso.split("-").reverse().join("/");

/**
 * "Pago" só quando os recebimentos confirmados cobrem o total. Boleto e cartão sem recebimento não
 * viram "Não pago": o painel não recebe a baixa do banco nem da maquininha, então diz só o que sabe.
 * `hoje` é a data de São Paulo em AAAA-MM-DD. Pedido cancelado sem recebimento não tem situação.
 */
export function situacaoPagamento(pedido: PedidoCobranca, hoje: string): SituacaoPagamento | null {
  const recebido = totalRecebido(pedido.recebimentos);
  const total = pedido.total;
  if (pedido.status === "cancelado" && recebido === 0) return null;
  const base = { recebido, falta: Math.max(0, total - recebido) };
  if (total <= 0)
    return {
      ...base,
      codigo: "sem_cobranca",
      rotulo: "Sem valor a cobrar",
      tom: "neutro",
      detalhe: "",
    };
  if (recebido >= total)
    return {
      ...base,
      codigo: "pago",
      rotulo: "Pago",
      tom: "ativo",
      detalhe: `Recebimento confirmado: ${dinheiro(recebido)}`,
    };
  if (recebido > 0)
    return {
      ...base,
      codigo: "parcial",
      rotulo: "Pago em parte",
      tom: "atencao",
      detalhe: `Recebido ${dinheiro(recebido)} de ${dinheiro(total)} · falta ${dinheiro(base.falta)}`,
    };
  const pagamento = pedido.documento.pagamento;
  if (pagamento.forma === "pix")
    return {
      ...base,
      codigo: "nao_pago",
      rotulo: "Não pago",
      tom: "atencao",
      detalhe: "Pix sem recebimento confirmado",
    };
  if (pagamento.forma === "cartao")
    return {
      ...base,
      codigo: "cartao_sem_baixa",
      rotulo: "Cartão · sem baixa no painel",
      tom: "neutro",
      detalhe: `${pagamento.parcelas}x no cartão · nenhum recebimento confirmado`,
    };
  if (!pagamento.faturadoEm)
    return {
      ...base,
      codigo: "boleto_a_vencer",
      rotulo: "Boleto · a vencer",
      tom: "neutro",
      detalhe: `Prazo de ${pagamento.diasBoleto.join("/")} dias após o faturamento`,
    };
  let vencimentos: string[] = [];
  try {
    vencimentos = vencimentosBoleto(0, pagamento.diasBoleto, pagamento.faturadoEm).flatMap((v) =>
      v.vencimento ? [v.vencimento] : [],
    );
  } catch {
    vencimentos = [];
  }
  const proximo = vencimentos.find((v) => v >= hoje);
  const ultimo = vencimentos.at(-1);
  return proximo || !ultimo
    ? {
        ...base,
        codigo: "boleto_a_vencer",
        rotulo: "Boleto · a vencer",
        tom: "neutro",
        detalhe: proximo
          ? `Próximo vencimento em ${dataBr(proximo)} · sem baixa no painel`
          : "Sem baixa no painel",
      }
    : {
        ...base,
        codigo: "boleto_sem_baixa",
        rotulo: "Boleto · sem baixa no painel",
        tom: "atencao",
        detalhe: `Último vencimento em ${dataBr(ultimo)} · confira a baixa no Omie`,
      };
}

/** Abas do Painel de pedidos: cada pedido fica em uma só, pelo próximo passo. */
export const ABAS_PEDIDOS = {
  todos: "Todos",
  confirmar: "A confirmar",
  faturar: "Faturar",
  baixa: "Conferir baixa",
  em_dia: "Em dia",
  cancelados: "Cancelados",
} as const;
export type AbaPedidos = keyof typeof ABAS_PEDIDOS;

/** Depois de faturado, só pede baixa o que a situação de pagamento já marca como atenção. */
export function abaDoPedido(pedido: PedidoCobranca, hoje: string): Exclude<AbaPedidos, "todos"> {
  if (pedido.status === "cancelado") return "cancelados";
  if (pedido.status === "rascunho" || pedido.status === "aguardando_pagamento") return "confirmar";
  if (pedido.status === "confirmado") return "faturar";
  return situacaoPagamento(pedido, hoje)?.tom === "atencao" ? "baixa" : "em_dia";
}

export type SituacaoFrete = {
  codigo:
    | "a_definir"
    | "sem_remessa"
    | "mimo"
    | "cliente_sem_cotacao"
    | "cliente_pago"
    | "cliente_no_pix"
    | "cliente_antecipado"
    | "cliente_antecipado_declarado"
    | "cliente_antecipado_sem_comprovante"
    | "cliente_nas_parcelas";
  rotulo: string;
  tom: TomSituacao;
  /** Algo a conferir (nunca um bloqueio). */
  pendencia: boolean;
  detalhe: string;
};

/**
 * Situação do frete, conforme o que o pedido registra: quem paga (MiMo × cliente) e, quando é o
 * cliente, se o frete foi declarado como pago antecipado via Pix ou se segue no total cobrado. O
 * modelo não tem frete FOB pago direto à transportadora, então esse estado não existe aqui.
 * `comprovantes`: quantos comprovantes o pedido tem anexados; null = não foi possível saber.
 */
export function situacaoFrete(pedido: PedidoSituacao, comprovantes: number | null): SituacaoFrete {
  const doc = pedido.documento;
  const sit = (
    codigo: SituacaoFrete["codigo"],
    rotulo: string,
    tom: TomSituacao = "neutro",
    detalhe = "",
    pendencia = false,
  ): SituacaoFrete => ({ codigo, rotulo, tom, detalhe, pendencia });
  if (doc.itens.length > 0 && !temRemessaPrincipal(doc))
    return sit("sem_remessa", "Sem frete (envio separado)");
  if (!doc.fretePagador) return sit("a_definir", "Frete a definir");
  if (doc.fretePagador === "mimo") return sit("mimo", "Frete por conta da MiMo (CIF)");
  const frete = pedido.frete;
  if (!(frete > 0)) return sit("cliente_sem_cotacao", "Frete do cliente · sem cotação");
  const valor = `Frete de ${dinheiro(frete)}`;
  const recebido = totalRecebido(pedido.recebimentos);
  if (pedido.total > 0 && recebido >= pedido.total)
    return sit("cliente_pago", "Frete do cliente · pago", "ativo", `${valor} no total já recebido`);
  const forma = doc.pagamento.forma;
  if (forma === "pix")
    return sit(
      "cliente_no_pix",
      "Frete do cliente · junto no Pix (não pago)",
      "atencao",
      `${valor} no total do pedido`,
    );
  if (doc.fretePagoAntecipado) {
    if (recebido >= frete || (comprovantes ?? 0) > 0)
      return sit(
        "cliente_antecipado",
        "Frete pago antecipado (Pix)",
        "ativo",
        recebido >= frete
          ? `${valor} · recebimento confirmado`
          : `${valor} · comprovante anexado, recebimento não confirmado`,
      );
    if (comprovantes === null)
      return sit(
        "cliente_antecipado_declarado",
        "Frete antecipado (Pix) declarado",
        "neutro",
        `${valor} · sem recebimento confirmado`,
      );
    return sit(
      "cliente_antecipado_sem_comprovante",
      "Frete antecipado sem comprovante",
      "atencao",
      `${valor} declarado como pago via Pix, sem recebimento confirmado nem comprovante anexado`,
      true,
    );
  }
  return sit(
    "cliente_nas_parcelas",
    `Frete do cliente · nas parcelas do ${forma === "cartao" ? "cartão" : "boleto"}`,
    "neutro",
    `${valor} cobrado junto com o pedido`,
  );
}

/** Data de hoje em São Paulo (AAAA-MM-DD), para comparar com vencimentos. */
export function hojeSaoPaulo(agora: Date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(agora);
}
