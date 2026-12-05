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
  uazTokenInstanciaNaoPareada,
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

const httpStatus = (e: unknown) =>
  e instanceof UazApiError && e.tipo === "http" ? e.status : undefined;

/**
 * Whether the provider no longer knows this token (instance deleted in the UAZAPI panel).
 * Only 401 counts; a 404 may be a missing route, so it is confirmed with a status read.
 * Recreating on a false positive would spend a plan slot and orphan the saved instance.
 */
async function tokenInexistente(e: unknown, token: string) {
  if (httpStatus(e) === 401) return true;
  if (httpStatus(e) !== 404) return false;
  try {
    await uazStatus(token);
    return false;
  } catch (confirmacao) {
    return httpStatus(confirmacao) === 401;
  }
}

/**
 * Adopts this member's own never-paired instance left at the provider by an attempt whose
 * save failed, so a retry does not spend another slot of the plan. Only when no saved row
 * (any user) or profile already holds that token; any doubt falls back to creating one.
 */
async function tokenNaoSalvo(db: Db, nome: string) {
  let token: string | null;
  try {
    token = await uazTokenInstanciaNaoPareada(nome);
  } catch {
    return null;
  }
  if (!token) return null;
  const [extra, perfil] = await Promise.all([
    db
      .from("uazapi_instancias" as never)
      .select("id")
      .eq("token", token)
      .limit(1),
    db
      .from("profiles" as never)
      .select("id")
      .eq("uazapi_instance_token", token)
      .limit(1),
  ]);
  if (extra.error || perfil.error || extra.data?.length || perfil.data?.length) return null;
  return token;
}

async function novaInstancia(db: Db, userId: string, tipo: Tipo, anterior: InstanciaRow | null) {
  const nome = `zapscout_${tipo}_${userId.slice(0, 8)}`;
  const criada = { token: await tokenNaoSalvo(db, nome) };
  // One provider call per click, never retried: a 429 here is usually the plan's instance limit.
  if (!criada.token)
    try {
      criada.token = (await uazInitInstance(nome)).token;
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
  // No ON CONFLICT: production lacks UNIQUE(user_id,tipo). An instance left unsaved here is adopted by the next attempt.
  if (r.error) {
    console.error("Gravação da instância extra falhou:", r.error.code);
    throw new Error(
      "Não foi possível salvar a conexão do seu WhatsApp. Tente de novo: a conexão já criada será reaproveitada.",
    );
  }
  if (!r.data) throw new Error(MUDOU);
  return r.data as unknown as InstanciaRow;
}

async function parear(token: string) {
  try {
    await uazUpdateWebhook(token, publicWebhookUrl(), ["messages"]);
  } catch (e) {
    if (httpStatus(e) === 401 || httpStatus(e) === 404) throw e;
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
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Não foi possível consultar a conexão salva. Tente novamente.");
  let row = existente as unknown as InstanciaRow | null;
  if (!row?.token) row = await novaInstancia(db, userId, tipo, row);
  try {
    const conn = await parear(row.token!);
    return { id: row.id, status: conn.status, qrcode: conn.qrcode ?? null };
  } catch (e) {
    if (!(await tokenInexistente(e, row.token!)))
      throw new Error(mensagemFalhaConexaoMimo(e, "pareamento"));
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
      .order("created_at", { ascending: false })
      .limit(1)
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
      .order("created_at", { ascending: false })
      .limit(1)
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
