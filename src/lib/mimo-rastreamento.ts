import { z } from "zod";
import { buscaSegura } from "./mimo-tira-regras";
import type { Cotacao, PedidoSalvo, StatusPedido } from "./mimo-pedido";
import { situacaoFrete } from "./mimo-pedidos-pagamento-frete";

export const STATUS_ENTREGA = ["faturado", "enviado", "entregue"] as const;
export type StatusEntrega = (typeof STATUS_ENTREGA)[number];

const dataSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((valor) => {
    const data = new Date(`${valor}T12:00:00Z`);
    return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === valor;
  }, "Data inválida.");

export const filtroRastreamentoSchema = z
  .object({
    busca: z.string().trim().max(100).default(""),
    status: z.enum(STATUS_ENTREGA).nullable().default(null),
    inicio: dataSchema.nullable().default(null),
    fim: dataSchema.nullable().default(null),
    pagina: z.number().int().min(1).max(10_000).default(1),
    porPagina: z.number().int().min(1).max(50).default(20),
  })
  .strict()
  .superRefine((filtro, contexto) => {
    if (filtro.inicio && filtro.fim && filtro.inicio > filtro.fim) {
      contexto.addIssue({
        code: "custom",
        path: ["fim"],
        message: "A data final deve ser igual ou posterior à inicial.",
      });
    }
  });

export type FiltroRastreamento = z.infer<typeof filtroRastreamentoSchema>;

export type EntregaMimo = {
  id: string;
  empresaId: string;
  numero: number;
  cliente: string;
  status: StatusEntrega;
  criadoEm: string;
  atualizadoEm: string;
  faturadoEm: string | null;
  transportadora: string | null;
  modalidade: string | null;
  codigoServico: string | null;
  codigoServicoFrenet: string | null;
  prazo: string | null;
  postagem: Cotacao["postagem"] | null;
  /** Rótulo da situação do frete (quem paga e se foi pago), sem valores. */
  frete: string;
};

export function entregaDoPedido(pedido: PedidoSalvo): EntregaMimo | null {
  if (!STATUS_ENTREGA.includes(pedido.status as StatusEntrega)) return null;
  const cotacao = pedido.documento.cotacoes.find((item) => item.id === pedido.documento.cotacaoId);
  return {
    id: pedido.id,
    empresaId: pedido.empresa_id,
    numero: pedido.numero,
    cliente: pedido.documento.cliente,
    status: pedido.status as StatusEntrega,
    criadoEm: pedido.created_at,
    atualizadoEm: pedido.updated_at,
    faturadoEm: pedido.documento.pagamento.faturadoEm,
    transportadora: cotacao?.transportadora ?? null,
    modalidade: cotacao?.modalidade ?? null,
    codigoServico: cotacao?.servicoCodigo ?? null,
    codigoServicoFrenet: cotacao?.provedor === "frenet" ? (cotacao.servicoCodigo ?? null) : null,
    prazo: cotacao?.prazo ?? null,
    postagem: cotacao?.postagem ?? null,
    frete: situacaoFrete(pedido, null).rotulo,
  };
}

/** Dados de faturamento usados só para buscar no servidor; nunca vão na resposta da tela. */
type FaturamentoBusca = { cnpj?: string; razaoSocial?: string };
const digitos = (v: string) => v.replace(/\D/g, "");

export function correspondeBuscaEntrega(
  entrega: EntregaMimo,
  entrada: string,
  faturamento: FaturamentoBusca = {},
) {
  const busca = buscaSegura(entrada).toLocaleLowerCase("pt-BR");
  if (!busca) return true;
  const textos = [
    String(entrega.numero),
    entrega.cliente,
    entrega.codigoServico ?? "",
    faturamento.razaoSocial ?? "",
  ];
  if (textos.some((valor) => valor.toLocaleLowerCase("pt-BR").includes(busca))) return true;
  // CNPJ/CPF com ou sem pontuação: compara só os dígitos, a partir de 5 para não casar por acaso.
  const numeros = digitos(entrada);
  return numeros.length >= 5 && digitos(faturamento.cnpj ?? "").includes(numeros);
}

/** Status que ainda vão chegar ao rastreamento depois de faturados. */
export const STATUS_ANTES_DA_ENTREGA = ["aguardando_pagamento", "confirmado"] as const;
const MAX_AVISOS = 5;

/**
 * Pedidos que batem com a busca mas ainda não foram faturados: a tela avisa em vez de
 * só dizer "nenhuma entrega". Devolve apenas número, cliente e status.
 */
export function pedidosAindaNaoFaturados(pedidos: PedidoSalvo[], busca: string) {
  if (!buscaSegura(busca)) return [];
  return pedidos
    .filter((p) => (STATUS_ANTES_DA_ENTREGA as readonly string[]).includes(p.status))
    .filter((p) =>
      correspondeBuscaEntrega(
        { numero: p.numero, cliente: p.documento.cliente, codigoServico: null } as EntregaMimo,
        busca,
        p.documento.faturamento,
      ),
    )
    .sort((a, b) => b.numero - a.numero)
    .slice(0, MAX_AVISOS)
    .map((p) => ({
      numero: p.numero,
      cliente: p.documento.cliente,
      status: p.status as (typeof STATUS_ANTES_DA_ENTREGA)[number],
    }));
}

export function filtrarEntregas(pedidos: PedidoSalvo[], busca: string) {
  return pedidos.flatMap((pedido) => {
    const entrega = entregaDoPedido(pedido);
    return entrega && correspondeBuscaEntrega(entrega, busca, pedido.documento.faturamento)
      ? [entrega]
      : [];
  });
}

export function statusEntrega(status: StatusPedido) {
  return status === "faturado"
    ? "Preparando envio"
    : status === "enviado"
      ? "Enviado"
      : status === "entregue"
        ? "Entregue"
        : null;
}
