/**
 * Gerencia instâncias UazAPI extras (ex.: prospecção dedicada), separadas da
 * instância principal em profiles.uazapi_instance_token. Mesmo padrão de
 * connectWhatsApp/statusWhatsApp/disconnectWhatsApp em whatsapp.functions.ts,
 * mas gravando em uazapi_instancias em vez de profiles.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  uazInitInstance,
  uazConnect,
  uazStatus,
  uazDisconnect,
  uazUpdateWebhook,
  UazApiError,
} from "./uazapi.server";
import { publicWebhookUrl } from "./whatsapp.functions";
import { mensagemFalhaConexaoMimo } from "./mimo-whatsapp-conexao.server";

const tipoSchema = z.enum(["prospeccao", "secundaria"]);

type InstanciaRow = {
  id: string;
  token: string | null;
  status: string;
  numero: string | null;
};

type Tipo = z.infer<typeof tipoSchema>;
type Db = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
const MUDOU = "A conexão mudou em outra tentativa. Atualize o status antes de tentar de novo.";

/** Token the provider no longer knows (instance deleted in the UAZAPI panel). */
const tokenRecusado = (e: unknown) =>
  e instanceof UazApiError && e.tipo === "http" && (e.status === 401 || e.status === 404);

async function novaInstancia(db: Db, userId: string, tipo: Tipo, anterior: InstanciaRow | null) {
  // One provider call per click, never retried: a 429 here is usually the plan's instance limit.
  let criada: { token: string };
  try {
    criada = await uazInitInstance(`zapscout_${tipo}_${userId.slice(0, 8)}`);
  } catch (e) {
    throw new Error(mensagemFalhaConexaoMimo(e, "criar instância"));
  }
  const tabela = db.from("uazapi_instancias" as never);
  const valores = { token: criada.token, status: "connecting", numero: null } as never;
  // Conditional writes: a concurrent attempt never has its token overwritten.
  const r = anterior
    ? await (
        anterior.token
          ? tabela.update(valores).eq("id", anterior.id).eq("token", anterior.token)
          : tabela.update(valores).eq("id", anterior.id).is("token", null)
      )
        .select("id, token, status, numero")
        .maybeSingle()
    : await tabela
        .insert({ user_id: userId, tipo, token: criada.token, status: "connecting" } as never)
        .select("id, token, status, numero")
        .maybeSingle();
  // ponytail: the instance just created stays orphaned at the provider if this write loses a race; the button is disabled while busy.
  if (r.error || !r.data) throw new Error(MUDOU);
  return r.data as unknown as InstanciaRow;
}

async function parear(token: string) {
  try {
    await uazUpdateWebhook(token, publicWebhookUrl(), ["messages"]);
  } catch (e) {
    if (tokenRecusado(e)) throw e;
    console.warn("Falha ao configurar webhook UAZAPI (instância extra):", e);
  }
  return uazConnect(token);
}

/** Reuses the member's own stored instance; creates one only when none exists or the provider no longer knows it. */
export async function garantirInstanciaExtra(db: Db, userId: string, tipo: Tipo) {
  const { data: existente, error } = await db
    .from("uazapi_instancias" as never)
    .select("id, token, status, numero")
    .eq("user_id", userId)
    .eq("tipo", tipo)
    .maybeSingle();
  if (error) throw new Error("Não foi possível consultar a conexão salva. Tente novamente.");
  let row = existente as unknown as InstanciaRow | null;
  if (!row?.token) row = await novaInstancia(db, userId, tipo, row);
  try {
    const conn = await parear(row.token!);
    return { id: row.id, status: conn.status, qrcode: conn.qrcode ?? null };
  } catch (e) {
    if (!tokenRecusado(e)) throw new Error(mensagemFalhaConexaoMimo(e, "pareamento"));
  }
  row = await novaInstancia(db, userId, tipo, row);
  try {
    const conn = await parear(row.token!);
    return { id: row.id, status: conn.status, qrcode: conn.qrcode ?? null };
  } catch (e) {
    throw new Error(mensagemFalhaConexaoMimo(e, "pareamento"));
  }
}

export const criarInstanciaExtra = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ tipo: tipoSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return garantirInstanciaExtra(supabaseAdmin, context.userId, data.tipo);
  });

export const statusInstanciaExtra = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ tipo: tipoSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    const { data: row } = await supabaseAdmin
      .from("uazapi_instancias" as never)
      .select("id, token, status, numero")
      .eq("user_id", userId)
      .eq("tipo", data.tipo)
      .maybeSingle();
    const instancia = row as unknown as InstanciaRow | null;

    if (!instancia?.token) {
      return { status: "desconectado" as const, qrcode: null, numero: null };
    }

    try {
      const s = await uazStatus(instancia.token);
      await supabaseAdmin
        .from("uazapi_instancias" as never)
        .update({
          status: s.status,
          numero: s.profileNumber ?? instancia.numero ?? null,
          ultimo_ping: new Date().toISOString(),
          ...(s.status === "connected" ? { conectado_em: new Date().toISOString() } : {}),
        } as never)
        .eq("id", instancia.id);
      return {
        status: s.status,
        qrcode: s.qrcode ?? null,
        numero: s.profileNumber ?? instancia.numero ?? null,
      };
    } catch (e) {
      console.error("uazStatus (instância extra) erro:", e);
      return { status: instancia.status, qrcode: null, numero: instancia.numero };
    }
  });

export const desconectarInstanciaExtra = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ tipo: tipoSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    const { data: row } = await supabaseAdmin
      .from("uazapi_instancias" as never)
      .select("id, token")
      .eq("user_id", userId)
      .eq("tipo", data.tipo)
      .maybeSingle();
    const instancia = row as unknown as { id: string; token: string | null } | null;

    if (instancia?.token) {
      try {
        await uazDisconnect(instancia.token);
      } catch (e) {
        console.warn("disconnect (instância extra):", e);
      }
      await supabaseAdmin
        .from("uazapi_instancias" as never)
        .update({ status: "desconectado", numero: null } as never)
        .eq("id", instancia.id);
    }
    return { ok: true };
  });
