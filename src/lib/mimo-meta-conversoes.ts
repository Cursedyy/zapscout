// Conversions API do Meta para mensagens (Click-to-WhatsApp): eventos do funil da MiMo.
// https://developers.facebook.com/docs/marketing-api/conversions-api/business-messaging
// Módulo puro (sem banco nem rede): configuração, telefone com hash e montagem do evento.

export const EVENTOS_META = [
  "LeadSubmitted",
  "QualifiedLead",
  "OrderCreated",
  "Purchase",
  "OrderCanceled",
] as const;
export type EventoMeta = (typeof EVENTOS_META)[number];
export const ROTULO_EVENTO_META: Record<EventoMeta, string> = {
  LeadSubmitted: "Conversa iniciada",
  QualifiedLead: "Lead qualificado",
  OrderCreated: "Pedido confirmado",
  Purchase: "Pedido faturado",
  OrderCanceled: "Pedido cancelado",
};
export const MAX_TENTATIVAS_META = 5;

export type ConfigConversoesMeta = {
  token: string;
  dataset: string;
  waba: string;
  pagina: string;
  final8: string | null;
  teste: string | null;
};

const digitos = (v: string | undefined) => (v ?? "").replace(/\D/g, "");

/** Segredos do servidor. Sem token, dataset, WABA e página nada é enviado. */
export function lerConfigConversoesMeta(
  env: Record<string, string | undefined>,
): ConfigConversoesMeta | null {
  const token = (env.MIMO_META_CAPI_TOKEN ?? env.MIMO_META_ADS_TOKEN)?.trim();
  const dataset = digitos(env.MIMO_META_DATASET_ID);
  const waba = digitos(env.MIMO_META_WABA_ID);
  const pagina = digitos(env.MIMO_META_PAGE_ID);
  const numero = digitos(env.MIMO_META_WHATSAPP_NUMERO);
  const teste = env.MIMO_META_CAPI_TESTE?.trim();
  if (!token || !dataset || !waba || !pagina) return null;
  return {
    token,
    dataset,
    waba,
    pagina,
    final8: numero.length >= 8 ? numero.slice(-8) : null,
    teste: teste && /^[\w-]{1,100}$/.test(teste) ? teste : null,
  };
}

/** Número do WhatsApp (55 + DDD + número) nas duas grafias do celular brasileiro: com e sem o 9. */
export function variantesTelefoneMeta(telefone: string | null | undefined): string[] {
  const n = digitos(telefone ?? undefined);
  if (n.length < 12 || n.length > 15) return [];
  if (!n.startsWith("55")) return [n];
  const ddd = n.slice(2, 4),
    resto = n.slice(4);
  if (resto.length === 9 && resto.startsWith("9")) return [n, `55${ddd}${resto.slice(1)}`];
  if (resto.length === 8 && /^[6-9]/.test(resto)) return [n, `55${ddd}9${resto}`];
  return [n];
}

/** Primeiro nome em minúsculas, sem acento e sem pontuação (regra de normalização do Meta). */
export function primeiroNomeMeta(nome: string | null | undefined) {
  const p = (nome ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .trim()
    .split(/\s+/)[0];
  return p && p.length >= 2 ? p : null;
}

export function ufMeta(estado: string | null | undefined) {
  const e = (estado ?? "").trim();
  return /^[A-Za-z]{2}$/.test(e) ? e.toLowerCase() : null;
}

export function emailMeta(email: string | null | undefined) {
  const e = (email ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

export type LinhaConversaoMeta = {
  id: string;
  lead_id: string;
  evento: EventoMeta;
  ocorrido_em: string;
  valor: number | null;
  ctwa_clid: string | null;
};
export type LeadConversaoMeta = {
  telefone_normalizado: string | null;
  nome_contato: string | null;
  email: string | null;
  estado: string | null;
};

export async function sha256Meta(texto: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Um evento no formato do Meta. event_id = id da fila, para o Meta descartar repetição. */
export async function montarEventoMeta(
  linha: LinhaConversaoMeta,
  lead: LeadConversaoMeta,
  cfg: ConfigConversoesMeta,
) {
  const telefones = variantesTelefoneMeta(lead.telefone_normalizado);
  const nome = primeiroNomeMeta(lead.nome_contato),
    uf = ufMeta(lead.estado),
    email = emailMeta(lead.email);
  const user_data: Record<string, unknown> = {
    whatsapp_business_account_id: cfg.waba,
    page_id: cfg.pagina,
    ...(linha.ctwa_clid ? { ctwa_clid: linha.ctwa_clid } : {}),
    ...(telefones.length ? { ph: await Promise.all(telefones.map(sha256Meta)) } : {}),
    ...(email ? { em: [await sha256Meta(email)] } : {}),
    ...(nome ? { fn: [await sha256Meta(nome)] } : {}),
    ...(uf ? { st: [await sha256Meta(uf)] } : {}),
    country: [await sha256Meta("br")],
    external_id: [await sha256Meta(linha.lead_id)],
  };
  const comValor =
    linha.evento === "OrderCreated" ||
    linha.evento === "Purchase" ||
    linha.evento === "OrderCanceled";
  return {
    event_name: linha.evento,
    event_time: Math.floor(new Date(linha.ocorrido_em).getTime() / 1000),
    event_id: linha.id,
    action_source: "business_messaging",
    messaging_channel: "whatsapp",
    user_data,
    ...(comValor && linha.valor !== null
      ? { custom_data: { currency: "BRL", value: Math.round(linha.valor * 100) / 100 } }
      : {}),
  };
}

/**
 * QualifiedLead no momento em que o lead chegou ao grupo de vendas como qualificado (nome, estado e
 * ramo), uma vez por lead. Só lead com LeadSubmitted na fila (a mesma elegibilidade: conversa no número
 * dos anúncios), de quem copia o click ID. Nada até 21/12/2026 marcava `qualificacao`, então a fila
 * nunca recebeu um QualifiedLead.
 */
// shortcut: corte fixo em 22/12/2026 00:00 de São Paulo; antes disso o grupo recebia lead sem a regra estrita do #409
// (nome, estado e ramo) e mandar esses ao Meta ensinaria a campanha errado. Pode sair quando a janela de 7 dias passar.
export const QUALIFICADO_POR_ESCALACAO_DESDE = "2026-12-22T03:00:00.000Z";

export function qualificadosPorEscalacao(
  escalacoes: { lead_id: string; enviado_em: string }[],
  fila: { lead_id: string; evento: string; ctwa_clid: string | null; anuncio_id: string | null }[],
) {
  const entrada = new Map(fila.filter((f) => f.evento === "LeadSubmitted").map((f) => [f.lead_id, f]));
  const feitos = new Set(fila.filter((f) => f.evento === "QualifiedLead").map((f) => f.lead_id));
  const novos = new Map<string, { lead_id: string; evento: "QualifiedLead"; chave: string; ocorrido_em: string; ctwa_clid: string | null; anuncio_id: string | null }>();
  for (const e of [...escalacoes].sort((a, b) => Date.parse(a.enviado_em) - Date.parse(b.enviado_em))) {
    const l = entrada.get(e.lead_id);
    if (Date.parse(e.enviado_em) < Date.parse(QUALIFICADO_POR_ESCALACAO_DESDE)) continue;
    if (!l || feitos.has(e.lead_id) || novos.has(e.lead_id)) continue;
    novos.set(e.lead_id, {
      lead_id: e.lead_id,
      evento: "QualifiedLead",
      chave: `QualifiedLead:${e.lead_id}`,
      ocorrido_em: e.enviado_em,
      ctwa_clid: l.ctwa_clid,
      anuncio_id: l.anuncio_id,
    });
  }
  return [...novos.values()];
}

/** Sem ctwa_clid nem telefone o Meta não tem como casar o evento com quem clicou. */
export function eventoCasavel(
  linha: Pick<LinhaConversaoMeta, "ctwa_clid">,
  lead: Pick<LeadConversaoMeta, "telefone_normalizado">,
) {
  return !!linha.ctwa_clid || variantesTelefoneMeta(lead.telefone_normalizado).length > 0;
}

/** Mensagem curta do erro do Meta, sem eco do token. */
export function erroMeta(corpo: unknown, status: number) {
  const e = (
    corpo as { error?: { message?: unknown; error_user_msg?: unknown; code?: unknown } } | null
  )?.error;
  const msg =
    typeof e?.error_user_msg === "string"
      ? e.error_user_msg
      : typeof e?.message === "string"
        ? e.message
        : `HTTP ${status}`;
  const codigo = typeof e?.code === "number" ? ` (código ${e.code})` : "";
  return `${msg}${codigo}`.replace(/access_token=[^\s&]+/g, "access_token=***").slice(0, 300);
}
