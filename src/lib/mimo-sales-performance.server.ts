import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { comercialClient } from "./mimo-comercial-db";
import { contaNasVendas } from "./mimo-pedido";
import { tiraClient } from "./mimo-pedido-db";
import { pedidosConfirmados } from "./mimo-pedidos-confirmados.server";
import { PREFIXO_VISITA, type DadosFunil } from "./mimo-sales-performance";

const PAGINA = 1000;
const MAX = 40_000;
type Resposta<T> = { data: T[] | null; count: number | null; error: unknown };

/** Primeira página com a contagem e as outras em paralelo: a matinal não pode esperar página por página. */
async function lerTudo<T>(
  buscar: (de: number, ate: number) => PromiseLike<Resposta<T>>,
): Promise<T[]> {
  const primeira = await buscar(0, PAGINA - 1);
  if (primeira.error || !primeira.data || primeira.count === null)
    throw Error("Não foi possível carregar o funil. Tente novamente.");
  if (primeira.count > MAX) throw Error("O período tem registros demais para o funil.");
  const outras = await Promise.all(
    Array.from({ length: Math.max(0, Math.ceil(primeira.count / PAGINA) - 1) }, (_, i) =>
      buscar((i + 1) * PAGINA, (i + 2) * PAGINA - 1),
    ),
  );
  const linhas = [...primeira.data];
  for (const r of outras) {
    if (r.error || !r.data) throw Error("Não foi possível carregar o funil. Tente novamente.");
    linhas.push(...r.data);
  }
  return linhas;
}

/**
 * Lê o que o funil conta entre `inicio` e `fim` (datas de São Paulo). Chamar só depois de conferir a gestão:
 * as contagens grandes (leads, conversas) usam o acesso do servidor, sem nome, telefone nem texto das mensagens.
 * ponytail: conta em memória; se passar de 40 mil mensagens em 60 dias, trocar por uma função no banco.
 */
export async function carregarFunil(
  supabase: SupabaseClient<Database>,
  empresaId: string,
  inicio: string,
  fim: string,
) {
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const de = `${inicio}T00:00:00-03:00`;
  const ate = `${fim}T23:59:59.999-03:00`;
  const exato = { count: "exact" } as const;

  const [leads, qualificacoes, visitas, pedidos, confirmados, contatos] = await Promise.all([
    lerTudo((a, b) =>
      admin
        .from("mimo_leads")
        .select("id,entrada_em", exato)
        .eq("empresa_id", empresaId)
        .gte("entrada_em", de)
        .lte("entrada_em", ate)
        .order("id")
        .range(a, b),
    ),
    lerTudo((a, b) =>
      admin
        .from("mimo_lead_historico")
        .select("lead_id,created_at", exato)
        .eq("empresa_id", empresaId)
        .eq("atual->>qualificacao", "qualificado")
        .or("anterior->>qualificacao.is.null,anterior->>qualificacao.neq.qualificado")
        .gte("created_at", de)
        .lte("created_at", ate)
        .order("id")
        .range(a, b),
    ),
    lerTudo((a, b) =>
      comercialClient(admin)
        .from("mimo_lead_followups")
        .select("created_at,updated_at,estado", exato)
        .eq("empresa_id", empresaId)
        .like("observacao", `${PREFIXO_VISITA}%`)
        .gte("updated_at", de)
        .order("id")
        .range(a, b),
    ),
    lerTudo((a, b) =>
      tiraClient(supabase)
        .from("mimo_tira_pedidos_seguros")
        .select("id,total,status,created_at,amostra:documento->>amostra", exato)
        .eq("empresa_id", empresaId)
        .order("id")
        .range(a, b),
    ),
    pedidosConfirmados(supabase, empresaId, null, ate),
    contatosDaEquipe(admin, empresaId, de, ate).catch(() => null),
  ]);

  const compradores = [...new Set(confirmados.map((p) => p.lead_id))];
  const contatados = [...new Set((contatos ?? []).map((c) => c.lead_id))];
  const [entradas, respostas] = await Promise.all([
    emLotes(compradores, (ids) =>
      lerTudo((a, b) =>
        admin
          .from("mimo_leads")
          .select("id,entrada_em", exato)
          .eq("empresa_id", empresaId)
          .in("id", ids)
          .order("id")
          .range(a, b),
      ),
    ),
    emLotes(contatados, (ids) =>
      lerTudo((a, b) =>
        admin
          .from("mimo_whatsapp_eventos")
          .select("lead_id,contato_em", exato)
          .eq("empresa_id", empresaId)
          .eq("direcao", "recebida")
          .in("lead_id", ids)
          .gte("contato_em", de)
          .lte("contato_em", ate)
          .order("id")
          .range(a, b),
      ),
    ),
  ]);
  const entradaDe = new Map(entradas.map((l) => [l.id, l.entrada_em]));
  const vendaveis = (
    pedidos as unknown as {
      total: number | null;
      status: string;
      created_at: string;
      amostra: string | null;
    }[]
  ).filter((p) => contaNasVendas(p.amostra));
  const abertos = vendaveis.filter(
    (p) => p.status === "rascunho" || p.status === "aguardando_pagamento",
  );

  const dados: DadosFunil = {
    leads,
    contatos,
    respostas: respostas.filter((r): r is { lead_id: string; contato_em: string } => !!r.lead_id),
    qualificacoes,
    visitas,
    propostas: vendaveis,
    confirmados: confirmados.map((p) => ({ ...p, entrada_em: entradaDe.get(p.lead_id) ?? null })),
  };
  return {
    dados,
    /** Retrato de agora: pedidos em rascunho ou aguardando pagamento. */
    negociacao: {
      quantidade: abertos.length,
      valor: abertos.reduce((s, p) => s + Number(p.total ?? 0), 0),
    },
  };
}

async function emLotes<T>(ids: string[], ler: (ids: string[]) => Promise<T[]>) {
  const lotes: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) lotes.push(ids.slice(i, i + 100));
  return (await Promise.all(lotes.map(ler))).flat();
}

/** Mensagens enviadas a leads que não saíram do agente: na fila dele, `solicitado_por` vazio é envio automático. */
async function contatosDaEquipe(
  admin: SupabaseClient<Database>,
  empresaId: string,
  de: string,
  ate: string,
) {
  const exato = { count: "exact" } as const;
  const [enviadas, doAgente] = await Promise.all([
    lerTudo((a, b) =>
      admin
        .from("mimo_whatsapp_eventos")
        .select("lead_id,contato_em,message_id", exato)
        .eq("empresa_id", empresaId)
        .eq("direcao", "enviada")
        .not("lead_id", "is", null)
        .gte("contato_em", de)
        .lte("contato_em", ate)
        .order("id")
        .range(a, b),
    ),
    // A linha da fila só é atualizada do envio em diante; um dia de folga cobre diferença de relógio.
    lerTudo((a, b) =>
      (admin as unknown as SupabaseClient)
        .from("mimo_agente_fila")
        .select("message_id", exato)
        .eq("empresa_id", empresaId)
        .is("solicitado_por", null)
        .not("message_id", "is", null)
        .gte("updated_at", new Date(Date.parse(de) - 86_400_000).toISOString())
        .order("id")
        .range(a, b),
    ),
  ]);
  const automaticas = new Set((doAgente as { message_id: string }[]).map((f) => f.message_id));
  return enviadas.flatMap((e) =>
    e.lead_id && !automaticas.has(e.message_id)
      ? [{ lead_id: e.lead_id, contato_em: e.contato_em }]
      : [],
  );
}
