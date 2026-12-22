import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { atualizaMapaCerebro, podeAbrirPagina } from "./mimo-acesso";
import { mapaCerebroSchema } from "./mimo-cerebro-mapa";

// Map of the agent's brain (/mimo/mapa-cerebro). The table is service-only (note names include real
// leads' questions): every call rechecks the caller's active membership and page access. Every role
// views the map; only management uploads a new one.
async function acessoMapa(context: {
  supabase: Parameters<typeof import("./mimo-leads.server").exigirMimo>[0];
  userId: string;
}) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const a = await exigirMimo(context.supabase, context.userId);
  if (!podeAbrirPagina(a.papel, "/mimo/mapa-cerebro")) throw Error("Acesso negado.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Service-only table outside the generated types.
  const admin = supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;
  return { empresa: a.empresaId as string, admin, atualiza: atualizaMapaCerebro(a.papel) };
}

export const carregarMapaCerebroMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { empresa, admin, atualiza } = await acessoMapa(context);
    const r = await admin
      .from("mimo_cerebro_mapa")
      .select("dados,updated_at")
      .eq("empresa_id", empresa)
      .maybeSingle();
    // Before the SQL is applied the table does not exist: the page explains it.
    if (r.error) return { pronto: false as const, mapa: null, atualizadoEm: null, atualiza };
    const ok = r.data ? mapaCerebroSchema.safeParse(r.data.dados) : null;
    return {
      pronto: true as const,
      // Every role opens the map, so the notes' texts stay on the server.
      mapa: ok?.success
        ? { ...ok.data, notas: ok.data.notas.map(({ id, area, pasta }) => ({ id, area, pasta })) }
        : null,
      atualizadoEm: (r.data?.updated_at as string | undefined) ?? null,
      atualiza,
    };
  });

export const salvarMapaCerebroMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => mapaCerebroSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { empresa, admin, atualiza } = await acessoMapa(context);
    if (!atualiza) throw Error("Só a gestão atualiza o mapa.");
    const r = await admin.from("mimo_cerebro_mapa").upsert(
      {
        empresa_id: empresa,
        dados: data,
        gerado_em: data.gerado_em,
        atualizado_por: context.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "empresa_id" },
    );
    if (r.error)
      throw Error("Não foi possível salvar o mapa. Confira se o SQL do mapa já foi aplicado.");
    return { notas: data.notas.length, ligacoes: data.arestas.length };
  });
