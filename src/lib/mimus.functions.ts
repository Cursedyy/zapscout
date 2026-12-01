import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { consultarAcessoMimo } from "@/lib/mimo-acesso.server";
import { MIMO_SLUG } from "@/lib/mimo-acesso";
import { consumirLimiteMimus, responderMimus } from "@/lib/mimus.server";

const entradaSchema = z
  .object({
    rota: z.string().startsWith("/mimo").max(200),
    pergunta: z.string().trim().min(1).max(1200),
    historico: z
      .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(2000) }))
      .max(10),
  })
  .strict();

async function conhecimentoAprovadoMimo(supabase: Parameters<typeof consultarAcessoMimo>[0]) {
  const { data: empresa } = await supabase
    .from("empresas")
    .select("id")
    .eq("slug", MIMO_SLUG)
    .maybeSingle();
  if (!empresa) return "";
  const { data, error } = await supabase
    .from("mimo_agente_versoes")
    .select("config")
    .eq("empresa_id", empresa.id)
    .order("versao", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data || typeof data.config !== "object" || Array.isArray(data.config)) return "";
  const config = data.config as Record<string, unknown>;
  return config.conhecimentoRevisado === true && typeof config.conhecimento === "string"
    ? config.conhecimento
    : "";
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
      const conhecimento = await conhecimentoAprovadoMimo(context.supabase);
      return { resposta: await responderMimus(data, conhecimento) };
    } catch (erro) {
      if (erro instanceof Error && erro.message === "mimus_limite_atingido") throw erro;
      console.error(
        "[Mimus] Falha ao responder",
        erro instanceof Error ? erro.message : "erro desconhecido",
      );
      throw new Error("mimus_indisponivel");
    }
  });
