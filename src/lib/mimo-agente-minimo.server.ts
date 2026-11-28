import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { dadosAgenteSchema } from "./mimo-agente";

/** Read the accepted handoff snapshot, never another lead's or a newer conversation's data. */
export async function resumoMinimoEncaminhadoAgente(empresa: string, alerta: string, lead: string) {
  const aviso = await supabaseAdmin.from("mimo_agente_alertas").select("encaminhamento_fila_id")
    .eq("empresa_id", empresa).eq("id", alerta).eq("lead_id", lead).maybeSingle();
  if (aviso.error) throw Error("aceite_minimo_indisponivel");
  if (!aviso.data?.encaminhamento_fila_id) return "";
  const fila = await supabaseAdmin.from("mimo_agente_fila").select("resultado")
    .eq("empresa_id", empresa).eq("id", aviso.data.encaminhamento_fila_id).eq("estado", "enviada").maybeSingle();
  if (fila.error) throw Error("aceite_minimo_indisponivel");
  const resultado = fila.data?.resultado;
  if (!resultado || typeof resultado !== "object" || Array.isArray(resultado) || resultado.estado !== "humano") return "";
  const dados = dadosAgenteSchema.safeParse(resultado.dados).data;
  return dados?.minimo_revenda?.valor === "Aceitou o pedido mínimo de R$ 1.000,00"
    ? "Pedido mínimo de R$ 1.000,00: aceitou na conversa. Não comprova compra ou pagamento."
    : "";
}
