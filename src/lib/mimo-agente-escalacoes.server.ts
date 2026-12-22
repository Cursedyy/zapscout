import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

/**
 * Lead qualificado escalado ao vendedor: aviso de lead quente ou encaminhamento do agente que chegou ao
 * grupo de vendas (desde o #409 só sai com nome, estado e ramo). Representante que voltou a escrever,
 * suporte, consumo próprio e patrocínio também passam pelo grupo, mas não são lead de venda.
 */
export function escalacaoQualificada(encaminhamento: Json | null, motivoFila: string | null | undefined) {
  const motivos = encaminhamento && typeof encaminhamento === "object" && !Array.isArray(encaminhamento)
    ? encaminhamento.motivos : null;
  return !(Array.isArray(motivos) && motivos.includes("representante_retorno")) &&
    !["suporte", "consumo_proprio", "patrocinio"].includes(motivoFila ?? "");
}

export type EscalacaoQualificada = {
  alerta: string;
  lead_id: string;
  /** Quando o aviso entrou na fila (o lead foi escalado). */
  criado_em: string;
  /** Quando o aviso foi entregue ao grupo. */
  enviado_em: string;
  atendido_em: string | null;
  erro: string | null;
};

/**
 * Avisos de lead qualificado aceitos no grupo de vendas desde `desde`, do mais antigo ao mais novo.
 * Lê com o service role, que vê a fila do agente desde a migração 0088.
 */
export async function escalacoesQualificadasMimo(
  db: SupabaseClient<Database>, empresaId: string, desde: string,
): Promise<EscalacaoQualificada[]> {
  const r = await db.from("mimo_agente_alertas")
    .select("id,lead_id,created_at,reservada_em,encaminhamento,atendido_whatsapp_em,erro,fila:mimo_agente_fila(motivo:resultado->>motivo)")
    .eq("empresa_id", empresaId).eq("tipo", "lead").eq("estado", "aceita").gte("created_at", desde)
    // shortcut: uma página de 1000 avisos cobre a janela de 7 dias; paginar se o grupo passar disso.
    .order("created_at").limit(1000);
  if (r.error) throw Error("escalacoes_indisponiveis");
  return (r.data ?? []).flatMap((a) =>
    a.lead_id && escalacaoQualificada(a.encaminhamento, (a.fila as { motivo?: string | null } | null)?.motivo)
      ? [{
          alerta: a.id,
          lead_id: a.lead_id,
          criado_em: a.created_at,
          enviado_em: a.reservada_em ?? a.created_at,
          atendido_em: a.atendido_whatsapp_em,
          erro: a.erro,
        }]
      : []);
}
