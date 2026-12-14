import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { mesmoTelefoneBr } from "./mimo-aquecimento";
import { hashTokenMimo, numeroConectadoMimo } from "./mimo-whatsapp";
import type { ConexaoVendedor, WhatsappVendedor } from "./mimo-whatsapp-parado";
import { UazApiError, uazStatus } from "./uazapi.server";

type Vinculo = { numero_comercial: string; token_sha256: string };

async function conexaoAoVivo(v: Vinculo, token: string | null): Promise<ConexaoVendedor> {
  // Sem credencial, ou com outra: o recebimento recusa as mensagens até o número ser confirmado de novo.
  if (!token || (await hashTokenMimo(token)) !== v.token_sha256) return "desconectado";
  try {
    const s = await uazStatus(token, AbortSignal.timeout(7000));
    const aoVivo = numeroConectadoMimo(s.profileNumber);
    return s.status === "connected" &&
      aoVivo &&
      mesmoTelefoneBr(aoVivo, numeroConectadoMimo(v.numero_comercial) ?? "")
      ? "conectado"
      : "desconectado";
  } catch (e) {
    // 401: a conexão não existe mais no provedor. Qualquer outra falha não prova queda.
    return e instanceof UazApiError && e.status === 401 ? "desconectado" : "indisponivel";
  }
}

/** Números de atendimento pessoal ativos da equipe. Chamar só depois de conferir a gestão; nunca devolve credencial. */
export async function whatsappsDosVendedores(empresaId: string): Promise<WhatsappVendedor[]> {
  const [vinculos, membros] = await Promise.all([
    db
      .from("mimo_whatsapp_vinculos")
      .select("id,owner_id,instancia_id,numero_comercial,token_sha256,confirmado_em")
      .eq("empresa_id", empresaId)
      .eq("finalidade", "fechamento")
      .eq("ativo", true)
      .order("confirmado_em"),
    db.from("empresa_membros").select("user_id").eq("empresa_id", empresaId).eq("ativo", true),
  ]);
  if (vinculos.error || membros.error) throw Error("Não foi possível conferir os WhatsApps.");
  const ativos = new Set(membros.data.map((m) => m.user_id));
  return Promise.all(
    vinculos.data
      .filter((v) => ativos.has(v.owner_id))
      .map(async (v) => {
        const [perfil, instancia, ultima] = await Promise.all([
          db
            .from("profiles")
            .select("nome,uazapi_instance_token")
            .eq("id", v.owner_id)
            .maybeSingle(),
          v.instancia_id
            ? db
                .from("uazapi_instancias")
                .select("token")
                .eq("id", v.instancia_id)
                .eq("user_id", v.owner_id)
                .maybeSingle()
            : null,
          db
            .from("mimo_whatsapp_eventos")
            .select("contato_em")
            .eq("empresa_id", empresaId)
            .eq("vinculo_id", v.id)
            .order("contato_em", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);
        if (perfil.error || instancia?.error || ultima.error)
          throw Error("Não foi possível conferir os WhatsApps.");
        const token = v.instancia_id
          ? (instancia?.data?.token ?? null)
          : (perfil.data?.uazapi_instance_token ?? null);
        return {
          nome: perfil.data?.nome?.trim().split(/\s+/)[0] || "Vendedor",
          final: v.numero_comercial.replace(/\D/g, "").slice(-4),
          conexao: await conexaoAoVivo(v, token),
          ultimaMensagem: ultima.data?.contato_em ?? null,
          confirmadoEm: v.confirmado_em,
        };
      }),
  );
}
