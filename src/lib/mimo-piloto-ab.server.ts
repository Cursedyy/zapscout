import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { grupoTelefonePilotoAB, PILOTO_AB } from "./mimo-agente-piloto-ab";
import { lerPaginasParalelas } from "./mimo-comercial-paginacao";
import { contaNasVendas } from "./mimo-pedido";
import { tiraClient } from "./mimo-pedido-db";
import { valorVendido } from "./mimo-pedidos-confirmados.server";
import { montarPilotoAB, type EventoPilotoAB, type LeadPilotoAB, type PedidoPilotoAB } from "./mimo-piloto-ab";

const exato = { count: "exact" } as const;

type Busca<T> = (de: number, ate: number) => PromiseLike<{ data: T[] | null; count: number | null; error: unknown }>;

/** Registra no log do servidor qual leitura falhou: a mensagem da tela é genérica. */
function comLog<T>(rotulo: string, buscar: Busca<T>): Busca<T> {
  return (de, ate) => Promise.resolve(buscar(de, ate)).then((r) => {
    if (r.error) console.error(`[piloto-ab] falhou a leitura de ${rotulo}`, r.error);
    return r;
  });
}

async function emLotes<T>(ids: string[], ler: (ids: string[]) => Promise<T[]>) {
  const lotes: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) lotes.push(ids.slice(i, i + 100));
  return (await Promise.all(lotes.map(ler))).flat();
}

/**
 * Lê o piloto A×B e devolve só contagens e valores. Chamar só depois de conferir a gestão: leads, conversas,
 * mensagens e fila usam o acesso do servidor (0088); pedidos vêm da visão segura com a sessão de quem pede.
 * Entram as conversas do agente (não piloto interno) abertas na janela do piloto, no grupo do telefone.
 */
export async function carregarPilotoAB(supabase: SupabaseClient<Database>, empresaId: string) {
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const de = new Date(PILOTO_AB.inicio).toISOString();
  const ate = new Date(Math.min(PILOTO_AB.fim, Date.now())).toISOString();
  if (Date.now() < PILOTO_AB.inicio) return { comecou: false as const };

  const conversas = await lerPaginasParalelas(comLog("conversas", (a, b) =>
    admin.from("mimo_agente_conversas").select("id,lead_id,telefone,created_at", exato)
      .eq("empresa_id", empresaId).eq("piloto", false).not("lead_id", "is", null)
      .gte("created_at", de).lt("created_at", ate).order("id").range(a, b)),
  );
  const grupoDe = new Map<string, LeadPilotoAB["grupo"]>();
  for (const c of conversas) if (c.lead_id && !grupoDe.has(c.lead_id)) grupoDe.set(c.lead_id, grupoTelefonePilotoAB(c.telefone));
  const ids = [...grupoDe.keys()];
  const conversaIds = conversas.map((c) => c.id);
  const leadDaConversa = new Map(conversas.map((c) => [c.id, c.lead_id!]));

  const [leads, eventos, fila, materiais, pedidos] = await Promise.all([
    emLotes(ids, (lote) => lerPaginasParalelas(comLog("leads", (a, b) =>
      admin.from("mimo_leads").select("id,entrada_em,etapa", exato).eq("empresa_id", empresaId)
        .in("id", lote).order("id").range(a, b)))),
    emLotes(ids, (lote) => lerPaginasParalelas(comLog("eventos", (a, b) =>
      admin.from("mimo_whatsapp_eventos").select("lead_id,direcao,texto,contato_em,message_id", exato)
        .eq("empresa_id", empresaId).in("lead_id", lote).gte("contato_em", de).order("id").range(a, b)))),
    emLotes(conversaIds, (lote) => lerPaginasParalelas(comLog("fila", (a, b) =>
      (admin as unknown as SupabaseClient).from("mimo_agente_fila")
        .select("conversa_id,message_id,material:resultado->>materialId", exato)
        .eq("empresa_id", empresaId).in("conversa_id", lote).is("solicitado_por", null)
        .not("message_id", "is", null).order("id").range(a, b)))),
    // service_role não lê mimo_agente_materiais (REVOKE na 0031): a gestão lê com a própria sessão.
    lerPaginasParalelas(comLog("materiais", (a, b) =>
      (supabase as unknown as SupabaseClient).from("mimo_agente_materiais").select("id", exato)
        .eq("empresa_id", empresaId).eq("tipo", "catalogo").order("id").range(a, b))),
    emLotes(ids, (lote) => lerPaginasParalelas(comLog("pedidos", (a, b) =>
      tiraClient(supabase).from("mimo_tira_pedidos_seguros")
        .select("lead_id,status,created_at,total,frete,amostra:documento->>amostra,fretePagador:documento->>fretePagador", exato)
        .eq("empresa_id", empresaId).in("lead_id", lote).order("id").range(a, b)))),
  ]);

  const filaRows = fila as { conversa_id: string; message_id: string; material: string | null }[];
  const doAgente = new Set(filaRows.map((f) => f.message_id));
  const idsCatalogo = new Set((materiais as { id: string }[]).map((m) => m.id));
  const catalogos = new Set(filaRows.flatMap((f) =>
    f.material && idsCatalogo.has(f.material) ? [leadDaConversa.get(f.conversa_id)!] : []));

  const leadsPiloto: LeadPilotoAB[] = leads.map((l) => ({
    lead_id: l.id, grupo: grupoDe.get(l.id)!, entrada_em: l.entrada_em, etapa: l.etapa,
  }));
  const eventosPiloto: EventoPilotoAB[] = eventos.flatMap((e) =>
    e.lead_id && (e.direcao === "recebida" || e.direcao === "enviada")
      ? [{ lead_id: e.lead_id, direcao: e.direcao, texto: e.texto, contato_em: e.contato_em,
          agente: e.direcao === "enviada" && !!e.message_id && doAgente.has(e.message_id) }]
      : []);
  const pedidosPiloto: PedidoPilotoAB[] = (pedidos as unknown as {
    lead_id: string | null; status: string | null; created_at: string; total: number | null; frete: number | null;
    fretePagador: string | null; amostra: string | null;
  }[]).flatMap((p) => p.lead_id && p.status
    ? [{ lead_id: p.lead_id, status: p.status, created_at: p.created_at, valor: valorVendido(p), amostra: !contaNasVendas(p.amostra) }]
    : []);
  return { comecou: true as const, ...montarPilotoAB(leadsPiloto, eventosPiloto, catalogos, pedidosPiloto) };
}
