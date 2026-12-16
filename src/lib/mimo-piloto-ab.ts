import { PERGUNTA_CATALOGO_PILOTO_B, qualificacaoPilotoBNoTexto } from "./mimo-agente-opcoes";
import {
  horarioComercialPilotoAB,
  recusaCatalogoPilotoB,
  transicaoPilotoBNoTexto,
  type GrupoPiloto,
} from "./mimo-agente-piloto-ab";

/**
 * Indicadores do piloto A×B (diretoria comercial, 16 a 18/12/2026), pela tabela do material:
 * cada lead conta uma vez por etapa, no dia (São Paulo) em que entrou, no grupo do seu telefone.
 * Lógica pura: o carregador (mimo-piloto-ab.server.ts) só lê; aqui se conta.
 */
export type LeadPilotoAB = { lead_id: string; grupo: GrupoPiloto; entrada_em: string; etapa: string };
export type EventoPilotoAB = {
  lead_id: string;
  direcao: "recebida" | "enviada";
  texto: string | null;
  contato_em: string;
  /** Saiu do agente (fila sem solicitante): não é abordagem humana. */
  agente: boolean;
};
export type PedidoPilotoAB = { lead_id: string; status: string; created_at: string; valor: number; amostra: boolean };

export const INDICADORES_PILOTO_AB = [
  ["leads", "Leads recebidos"],
  ["pediramCatalogo", "Clientes que pediram o catálogo"],
  ["catalogos", "Catálogos enviados"],
  ["abordados", "Clientes abordados pelo Matheus"],
  ["responderam", "Clientes que responderam ao Matheus"],
  ["pediramProposta", "Clientes que solicitaram proposta"],
  ["propostas", "Propostas apresentadas"],
  ["compradores", "Clientes que fecharam pedido"],
  ["conversao", "Conversão comercial (%)"],
  ["faturamento", "Faturamento (R$)"],
  ["ticket", "Ticket médio (R$)"],
] as const;
export type ChaveIndicadorPilotoAB = (typeof INDICADORES_PILOTO_AB)[number][0];

export type ResultadoPilotoAB = Record<ChaveIndicadorPilotoAB, number | null> & {
  pedidos: number;
  /** Aceite do catálogo ÷ leads; solicitações de proposta ÷ catálogos; compradores ÷ clientes com proposta (%). */
  taxaCatalogo: number | null;
  taxaProposta: number | null;
  taxaFechamento: number | null;
  /** Só B, só passagens em horário comercial: abordados em até 5 min ÷ passagens (%). */
  dentroDe5min: number | null;
  passagensNoHorario: number;
};

const FECHADO = new Set(["confirmado", "faturado", "enviado", "entregue"]);
const EM_PROPOSTA = new Set(["em_negociacao", "pedido_fechado"]);
const catalogo = /\bcat[aá]l[oa]?g[ou]s?\b/i;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

/** Dia de São Paulo (AAAA-MM-DD) de um instante. */
export const diaSaoPaulo = (iso: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

export function contarPilotoAB(
  leads: LeadPilotoAB[],
  eventos: EventoPilotoAB[],
  catalogosEnviados: Set<string>,
  pedidos: PedidoPilotoAB[],
): ResultadoPilotoAB {
  const ids = new Set(leads.map((l) => l.lead_id));
  const entrada = new Map(leads.map((l) => [l.lead_id, Date.parse(l.entrada_em)]));
  const porLead = new Map<string, EventoPilotoAB[]>();
  for (const e of eventos) {
    if (!ids.has(e.lead_id) || Date.parse(e.contato_em) < (entrada.get(e.lead_id) ?? 0) - 60_000) continue;
    porLead.set(e.lead_id, [...(porLead.get(e.lead_id) ?? []), e]);
  }
  let pediramCatalogo = 0, catalogos = 0, abordados = 0, responderam = 0, pediramProposta = 0, propostas = 0;
  let compradores = 0, faturamento = 0, nPedidos = 0, passagens = 0, noPrazo = 0;
  for (const lead of leads) {
    const ev = [...(porLead.get(lead.lead_id) ?? [])].sort((a, b) => a.contato_em.localeCompare(b.contato_em));
    const enviado = catalogosEnviados.has(lead.lead_id);
    const aceitouOferta = ev.some((e, i) =>
      e.direcao === "recebida" && !recusaCatalogoPilotoB(e.texto ?? "") &&
      ev.slice(0, i).reverse().find((x) => x.direcao === "enviada")?.texto?.trim().endsWith(PERGUNTA_CATALOGO_PILOTO_B));
    const pediuPorTexto = ev.some((e) => e.direcao === "recebida" && catalogo.test(e.texto ?? ""));
    if (enviado || aceitouOferta || pediuPorTexto) pediramCatalogo++;
    if (enviado) catalogos++;
    const humana = ev.find((e) => e.direcao === "enviada" && !e.agente);
    if (humana) {
      abordados++;
      if (ev.some((e) => e.direcao === "recebida" && e.contato_em > humana.contato_em)) responderam++;
    }
    const transicao = ev.find((e) => e.direcao === "enviada" && e.agente && transicaoPilotoBNoTexto(e.texto));
    if (lead.grupo === "B" && transicao && horarioComercialPilotoAB(Date.parse(transicao.contato_em))) {
      passagens++;
      if (humana && Date.parse(humana.contato_em) - Date.parse(transicao.contato_em) <= 5 * 60_000) noPrazo++;
    }
    const seus = pedidos.filter((p) => p.lead_id === lead.lead_id && !p.amostra &&
      Date.parse(p.created_at) >= (entrada.get(lead.lead_id) ?? 0) - 60_000);
    const fechados = seus.filter((p) => FECHADO.has(p.status));
    const comPedido = seus.filter((p) => p.status !== "cancelado");
    if (comPedido.length) propostas++;
    if (comPedido.length || EM_PROPOSTA.has(lead.etapa)) pediramProposta++;
    if (fechados.length) {
      compradores++;
      nPedidos += fechados.length;
      faturamento += fechados.reduce((s, p) => s + p.valor, 0);
    }
  }
  return {
    leads: leads.length,
    pediramCatalogo,
    catalogos,
    abordados,
    responderam,
    pediramProposta,
    propostas,
    compradores,
    conversao: pct(compradores, leads.length),
    faturamento,
    ticket: nPedidos ? Math.round(faturamento / nPedidos) : null,
    pedidos: nPedidos,
    taxaCatalogo: pct(pediramCatalogo, leads.length),
    taxaProposta: pct(pediramProposta, catalogos),
    taxaFechamento: pct(compradores, propostas),
    dentroDe5min: pct(noPrazo, passagens),
    passagensNoHorario: passagens,
  };
}

/**
 * Em 16/12/2026 o B passou a perguntar perfil, estado e ramo antes do catálogo. A troca é a primeira mensagem
 * que abre essas perguntas; o B conta só os leads que entraram depois dela ou que já passaram pelas perguntas.
 * Antes da primeira, o B fica vazio. O A não muda.
 */
function aposTrocaDoB(leads: LeadPilotoAB[], eventos: EventoPilotoAB[]) {
  const perguntas = eventos.filter((e) => e.direcao === "enviada" && e.agente && qualificacaoPilotoBNoTexto(e.texto));
  const troca = perguntas.length ? Math.min(...perguntas.map((e) => Date.parse(e.contato_em))) : null;
  const novos = new Set(perguntas.map((e) => e.lead_id));
  return {
    bDesde: troca === null ? null : new Date(troca).toISOString(),
    leads: leads.filter((l) => l.grupo === "A" || novos.has(l.lead_id) ||
      (troca !== null && Date.parse(l.entrada_em) >= troca)),
  };
}

/** Total e um recorte por dia de entrada, para A e para B. */
export function montarPilotoAB(
  todos: LeadPilotoAB[],
  eventos: EventoPilotoAB[],
  catalogosEnviados: Set<string>,
  pedidos: PedidoPilotoAB[],
) {
  const { leads, bDesde } = aposTrocaDoB(todos, eventos);
  const dias = [...new Set(leads.map((l) => diaSaoPaulo(l.entrada_em)))].sort();
  const lado = (filtro: (l: LeadPilotoAB) => boolean) => ({
    A: contarPilotoAB(leads.filter((l) => l.grupo === "A" && filtro(l)), eventos, catalogosEnviados, pedidos),
    B: contarPilotoAB(leads.filter((l) => l.grupo === "B" && filtro(l)), eventos, catalogosEnviados, pedidos),
  });
  return {
    bDesde,
    total: lado(() => true),
    dias: dias.map((dia) => ({ dia, ...lado((l) => diaSaoPaulo(l.entrada_em) === dia) })),
  };
}
