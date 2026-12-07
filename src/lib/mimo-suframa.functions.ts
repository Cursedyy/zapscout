import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import {
  caminhoComprovanteSuframa,
  deBase64,
  LIMITE_COMPROVANTE_BYTES,
  paraBase64,
  validarComprovante,
} from "@/lib/mimo-suframa";

/** Bucket privado já existente; só o servidor lê e grava. */
const BUCKET = "mimo-propostas";

/** Empresa do usuário, só se ele acessa pedidos e enxerga o cliente (RLS). */
async function exigirCliente(
  db: SupabaseClient<Database>,
  usuario: string,
  leadId: string,
): Promise<string> {
  const { exigirAtivacaoTira } = await import("@/lib/mimo-tira.server");
  exigirAtivacaoTira();
  const { exigirMimo } = await import("@/lib/mimo-leads.server");
  const a = await exigirMimo(db, usuario);
  if (a.papel === "marketing" || a.papel === "lider_marketing") throw new Error("Acesso negado.");
  const lead = await db
    .from("mimo_leads")
    .select("id")
    .eq("id", leadId)
    .eq("empresa_id", a.empresaId)
    .maybeSingle();
  if (lead.error || !lead.data) throw new Error("Cliente indisponível.");
  return a.empresaId;
}

export const enviarComprovanteSuframa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z
      .object({
        leadId: z.string().uuid(),
        base64: z
          .string()
          .min(8)
          .max(Math.ceil(LIMITE_COMPROVANTE_BYTES / 3) * 4),
      })
      .strict()
      .parse(v),
  )
  .handler(async ({ data, context }) => {
    const empresa = await exigirCliente(context.supabase, context.userId, data.leadId);
    const bytes = deBase64(data.base64);
    validarComprovante(bytes);
    const id = crypto.randomUUID();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.storage
      .from(BUCKET)
      .upload(caminhoComprovanteSuframa(empresa, data.leadId, id), bytes, {
        contentType: "application/pdf",
        upsert: false,
      });
    if (r.error) throw new Error("Não foi possível guardar o comprovante. Tente de novo.");
    return { id };
  });

export const abrirComprovanteSuframa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z.object({ leadId: z.string().uuid(), id: z.string().uuid() }).strict().parse(v),
  )
  .handler(async ({ data, context }) => {
    const empresa = await exigirCliente(context.supabase, context.userId, data.leadId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.storage
      .from(BUCKET)
      .download(caminhoComprovanteSuframa(empresa, data.leadId, data.id));
    if (r.error || !r.data) throw new Error("Comprovante indisponível.");
    return { base64: paraBase64(new Uint8Array(await r.data.arrayBuffer())) };
  });
