import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { lerPaginasParalelas } from "./mimo-comercial-paginacao";
import { contaNasVendas } from "./mimo-pedido";
import { tiraClient } from "./mimo-pedido-db";

type Entrega = { inicio_em: string; conversa: { lead_id: string | null } };
type PedidoDoLead = { lead_id: string; amostra: string | null };

/** Primeira entrega de cada lead à equipe, da mais antiga para a mais nova, sem quem já tem proposta. */
export function ordenarSemProposta(entregas: Entrega[], pedidos: PedidoDoLead[]) {
  const comProposta = new Set(
    pedidos.filter((p) => contaNasVendas(p.amostra)).map((p) => p.lead_id),
  );
  const primeira = new Map<string, number>();
  for (const { inicio_em, conversa } of entregas) {
    const lead = conversa.lead_id;
    if (!lead || comProposta.has(lead)) continue;
    const em = Date.parse(inicio_em);
    primeira.set(lead, Math.min(primeira.get(lead) ?? em, em));
  }
  return [...primeira].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([id]) => id);
}

/**
 * Leads que o agente pré-qualificou e passou à equipe e que não têm pedido ativo no Tira-pedido (amostra não
 * conta). Chamar só depois de conferir o acesso: devolve apenas ids, e quem chama lê os leads com o acesso do usuário.
 */
export async function idsQualificadosSemProposta(
  supabase: SupabaseClient<Database>,
  empresaId: string,
) {
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const [entregas, pedidos] = await Promise.all([
    lerPaginasParalelas((a, b) =>
      admin
        .from("mimo_agente_fila")
        .select("inicio_em,conversa:mimo_agente_conversas!inner(lead_id,piloto,revisao_humana)", {
          count: "exact",
        })
        .eq("empresa_id", empresaId)
        .eq("estado", "enviada")
        .is("solicitado_por", null)
        .eq("resultado->>motivo", "pre_qualificacao_pendente_revisao")
        .eq("conversa.piloto", false)
        .neq("conversa.revisao_humana", "rejeitada")
        .order("id")
        .range(a, b),
    ),
    lerPaginasParalelas((a, b) =>
      tiraClient(supabase)
        .from("mimo_tira_pedidos_seguros")
        .select("lead_id,amostra:documento->>amostra", { count: "exact" })
        .eq("empresa_id", empresaId)
        .neq("status", "cancelado")
        .order("id")
        .range(a, b),
    ),
  ]);
  return ordenarSemProposta(
    entregas as unknown as Entrega[],
    pedidos as unknown as PedidoDoLead[],
  );
}
