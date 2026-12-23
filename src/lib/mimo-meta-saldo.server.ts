import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { lerConfigMeta } from "@/lib/mimo-meta-ads-api.server";
import { obterRemetenteAgente } from "@/lib/mimo-whatsapp-remetente.server";
import { uazSendText } from "@/lib/uazapi.server";

const API = "https://graph.facebook.com/v27.0";
const LIMITE_REAIS = 30;
const UM_DIA = 86_400_000;
const PAPEIS = ["administrador", "gestor", "marketing", "lider_marketing"] as const;
export const TITULO_AVISADO = "Saldo da Meta acabando";
export const TITULO_SEM_WHATSAPP = "Saldo da Meta acabando (WhatsApp não enviado)";

/** O Meta só informa o saldo pré-pago como texto: "Saldo disponível (R$81,22 BRL)". */
export function lerSaldoMeta(texto: string | undefined): number | null {
  const valor = /R\$\s*(\d[\d.,]*)/.exec(texto ?? "")?.[1];
  if (!valor) return null;
  const digitos = Number(valor.replace(/\D/g, ""));
  return /[.,]\d{2}$/.test(valor) ? digitos / 100 : digitos;
}

async function buscarSaldoMeta(config: { token: string; conta: string }) {
  const resposta = await fetch(
    `${API}/act_${config.conta}?fields=funding_source_details&locale=pt_BR`,
    { headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(20_000) },
  );
  const corpo = (await resposta.json().catch(() => null)) as {
    funding_source_details?: { display_string?: string };
    error?: { code?: number };
  } | null;
  const saldo = lerSaldoMeta(corpo?.funding_source_details?.display_string);
  if (!resposta.ok || saldo === null) {
    console.error("mimo meta saldo", resposta.status, corpo?.error?.code);
    throw new Error("meta_saldo_ilegivel");
  }
  return saldo;
}

async function enviarWhatsapp(
  db: SupabaseClient<Database>,
  empresaId: string,
  numero: string | undefined,
  texto: string,
) {
  if (!numero) return false;
  try {
    const linha = await db
      .from("mimo_agente_observacao_config")
      .select("vinculo_id")
      .eq("empresa_id", empresaId)
      .eq("ativo", true)
      .maybeSingle();
    const token = linha.data && (await obterRemetenteAgente(empresaId, linha.data.vinculo_id));
    if (!token) return false;
    return !!(await uazSendText(token, numero, texto)).id;
  } catch {
    return false;
  }
}

/**
 * Avisa no WhatsApp (MIMO_META_SALDO_WHATSAPP) e no sino quando o saldo pré-pago chega a R$ 30.
 * Repete uma vez por dia até a recarga. Se o WhatsApp falhar, tenta de novo na próxima meia hora.
 */
export async function avisarSaldoMeta(
  db: SupabaseClient<Database>,
  agora = new Date(),
  env: Record<string, string | undefined> = process.env,
) {
  const config = lerConfigMeta(env);
  if (!config) return "nao_configurado" as const;
  if (agora.getUTCMinutes() % 30 >= 5) return "aguardando" as const;
  const saldo = await buscarSaldoMeta(config);
  if (saldo > LIMITE_REAIS) return "saldo_ok" as const;

  const empresa = await db.from("empresas").select("id").eq("slug", "mimo").eq("ativa", true).maybeSingle();
  if (empresa.error || !empresa.data) throw new Error("meta_saldo_empresa");
  const membros = await db
    .from("empresa_membros")
    .select("user_id")
    .eq("empresa_id", empresa.data.id)
    .eq("ativo", true)
    .in("papel", [...PAPEIS]);
  if (membros.error || !membros.data.length) throw new Error("meta_saldo_membros");
  const usuarios = [...new Set(membros.data.map((m) => m.user_id))];
  const recentes = await db
    .from("notificacoes")
    .select("titulo")
    .in("user_id", usuarios)
    .in("titulo", [TITULO_AVISADO, TITULO_SEM_WHATSAPP])
    .gte("created_at", new Date(agora.getTime() - UM_DIA).toISOString());
  if (recentes.error) throw new Error("meta_saldo_avisos");
  const jaTem = new Set(recentes.data.map((n) => n.titulo));
  if (jaTem.has(TITULO_AVISADO)) return "ja_avisado" as const;

  const valor = `R$ ${saldo.toFixed(2).replace(".", ",")}`;
  const enviado = await enviarWhatsapp(
    db,
    empresa.data.id,
    env.MIMO_META_SALDO_WHATSAPP?.trim(),
    `MiMo · saldo da Meta acabando\nSaldo disponível: ${valor}\nOs anúncios param quando zerar. Recarregue no Gerenciador de Anúncios, em Cobrança e pagamentos.`,
  );
  const titulo = enviado ? TITULO_AVISADO : TITULO_SEM_WHATSAPP;
  if (!jaTem.has(titulo)) {
    const r = await db.from("notificacoes").insert(
      usuarios.map((user_id) => ({
        user_id,
        tipo: "campanha",
        titulo,
        descricao: `Saldo disponível: ${valor}. Os anúncios param quando zerar.`,
        link: "/mimo/meta-ads",
      })),
    );
    if (r.error) throw new Error("meta_saldo_registro");
  }
  return enviado ? ("avisado" as const) : ("whatsapp_falhou" as const);
}
