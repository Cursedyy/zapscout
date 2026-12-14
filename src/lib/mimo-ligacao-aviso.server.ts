import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { hashTokenMimo } from "./mimo-whatsapp";
import { uazSendText } from "./uazapi.server";

// Texto fixo: quem liga para o número comercial MiMo recebe este aviso por escrito.
export const TEXTO_LIGACAO_MIMO =
  "Olá! Este número não recebe ligações. Pode mandar sua dúvida por mensagem aqui que a equipe da MiMo responde por escrito.";

export function eventoLigacaoMimo(event: unknown): boolean {
  return typeof event === "string" && /call/i.test(event);
}

function objeto(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

function telefoneDeJid(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const digitos = (v.split("@")[0] ?? "").split(":")[0]!.replace(/\D/g, "");
  return digitos.length >= 10 && digitos.length <= 13 ? digitos : null;
}

// Número de quem ligou. O formato exato do evento de chamada da UAZAPI ainda não foi confirmado:
// procuramos nos campos mais prováveis, do mais específico ao mais geral.
export function telefoneLigadorMimo(payload: Record<string, unknown>): string | null {
  const data = objeto(payload.data);
  const call = objeto(payload.call ?? data.call);
  for (const src of [call, data, payload]) {
    for (const campo of ["from", "chatid", "caller", "peer", "peerJid", "remoteJid", "jid"]) {
      const t = telefoneDeJid(src[campo]);
      if (t) return t;
    }
  }
  return null;
}

// Ligação que a própria equipe fez a partir do número não conta como ligação recebida.
export function ligacaoDeSaidaMimo(payload: Record<string, unknown>): boolean {
  const data = objeto(payload.data);
  const call = objeto(payload.call ?? data.call);
  return [call.fromMe, data.fromMe, payload.fromMe].some((f) => f === true || f === "true");
}

function diaSaoPaulo(agora: Date): string {
  return agora.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

export type ResultadoLigacaoMimo = "enviado" | "ja_avisado" | "ignorado" | "nao_mimo";

// Avisa o ligador uma vez por dia. Só age se o token pertence a um vínculo MiMo ativo.
export async function avisarLigacaoMimo(
  db: SupabaseClient<Database>,
  ownerId: string,
  token: string,
  payload: Record<string, unknown>,
  agora: Date = new Date(),
): Promise<ResultadoLigacaoMimo> {
  if (ligacaoDeSaidaMimo(payload)) return "ignorado";
  const hash = await hashTokenMimo(token);
  const { data: vinculo, error } = await db
    .from("mimo_whatsapp_vinculos")
    .select("id")
    .eq("token_sha256", hash)
    .eq("owner_id", ownerId)
    .eq("ativo", true)
    .maybeSingle();
  if (error) throw new Error("mimo_vinculo_consulta");
  if (!vinculo) return "nao_mimo";

  const telefone = telefoneLigadorMimo(payload);
  if (!telefone) return "ignorado";

  // Deduplicação: reaproveita ia_webhook_eventos (event_id único), sem token em claro.
  const { error: dedupeErr } = await db
    .from("ia_webhook_eventos" as never)
    .insert({
      event_id: `ligacao-mimo:${hash}:${telefone}:${diaSaoPaulo(agora)}`,
      user_id: ownerId,
    } as never);
  if (dedupeErr) {
    if ((dedupeErr as { code?: string }).code === "23505") return "ja_avisado";
    throw new Error("mimo_ligacao_dedupe");
  }

  await uazSendText(token, telefone, TEXTO_LIGACAO_MIMO, { delay: 1500 });
  return "enviado";
}
