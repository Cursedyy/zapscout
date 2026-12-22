import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { consultarAcessoMimo } from "@/lib/mimo-acesso.server";
import { MIMO_SLUG } from "@/lib/mimo-acesso";
import { mapaCerebroSchema, textoCerebroMimus } from "@/lib/mimo-cerebro-mapa";
import { consultasDoPapel } from "@/lib/mimus-consultas.server";
import { classificarErroMimus, consumirLimiteMimus, responderMimus } from "@/lib/mimus.server";

const entradaSchema = z
  .object({
    rota: z.string().startsWith("/mimo").max(200),
    pergunta: z.string().trim().min(1).max(1200),
    historico: z
      .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(2000) }))
      .max(10),
  })
  .strict();

type Supabase = Parameters<typeof consultarAcessoMimo>[0];

async function conhecimentoAprovadoMimo(supabase: Supabase, empresaId: string) {
  const { data, error } = await supabase
    .from("mimo_agente_versoes")
    .select("config")
    .eq("empresa_id", empresaId)
    .order("versao", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data || typeof data.config !== "object" || Array.isArray(data.config)) return "";
  const config = data.config as Record<string, unknown>;
  return config.conhecimentoRevisado === true && typeof config.conhecimento === "string"
    ? config.conhecimento
    : "";
}

/** Texts of the Obsidian vault, uploaded in /mimo/mapa-cerebro. Without them the Mimus still answers. */
async function cerebroMimo(empresaId: string, papel: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Service-only table outside the generated types.
  const admin = supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;
  const { data, error } = await admin
    .from("mimo_cerebro_mapa")
    .select("dados")
    .eq("empresa_id", empresaId)
    .maybeSingle();
  if (error) console.warn("[Mimus] cerebro_indisponivel", { codigo: error.code });
  const mapa = mapaCerebroSchema.safeParse(data?.dados);
  return mapa.success ? textoCerebroMimus(mapa.data, papel) : "";
}

export const perguntarMimus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((valor) => entradaSchema.parse(valor))
  .handler(async ({ context, data }) => {
    const email = typeof context.claims.email === "string" ? context.claims.email : "";
    const acesso = await consultarAcessoMimo(context.supabase, context.userId, email);
    if (!acesso.autorizado) throw new Error("mimus_acesso_negado");
    await consumirLimiteMimus(context.userId);
    try {
      const { data: empresa } = await context.supabase
        .from("empresas")
        .select("id")
        .eq("slug", MIMO_SLUG)
        .maybeSingle();
      const [conhecimento, cerebro] = empresa
        ? await Promise.all([
            conhecimentoAprovadoMimo(context.supabase, empresa.id),
            cerebroMimo(empresa.id, acesso.papel),
          ])
        : ["", ""];
      return {
        resposta: await responderMimus(
          data,
          acesso,
          conhecimento,
          cerebro,
          consultasDoPapel(acesso.papel),
        ),
      };
    } catch (erro) {
      if (erro instanceof Error && erro.message === "mimus_limite_atingido") throw erro;
      console.error("[Mimus] resposta_falhou", { categoria: classificarErroMimus(erro) });
      throw new Error("mimus_indisponivel");
    }
  });
