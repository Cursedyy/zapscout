import type { SupabaseClient } from "@supabase/supabase-js";
import { mapaCerebroSchema } from "./mimo-cerebro-mapa";

const TAMANHO_MAXIMO = 5 * 1024 * 1024;

/**
 * Grava o mapa enviado pelo computador do cofre. O segredo já foi conferido na rota. Só atualiza um
 * mapa que a gestão já enviou uma vez pela tela: é dessa pessoa que vem `atualizado_por`.
 */
export async function receberMapaCerebro(request: Request) {
  const responder = (corpo: object, status = 200) =>
    Response.json(corpo, { status, headers: { "Cache-Control": "no-store" } });
  const texto = await request.text();
  if (texto.length > TAMANHO_MAXIMO) return responder({ erro: "arquivo_grande" }, 413);
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return responder({ erro: "json_invalido" }, 400);
  }
  const lido = mapaCerebroSchema.safeParse(bruto);
  if (!lido.success) return responder({ erro: "mapa_invalido" }, 400);

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Service-only table outside the generated types.
  const admin = supabaseAdmin as unknown as SupabaseClient;
  const empresa = await admin
    .from("empresas")
    .select("id")
    .eq("slug", "mimo")
    .eq("ativa", true)
    .maybeSingle();
  if (empresa.error || !empresa.data) return responder({ erro: "indisponivel" }, 503);
  const r = await admin
    .from("mimo_cerebro_mapa")
    .update({
      dados: lido.data,
      gerado_em: lido.data.gerado_em,
      updated_at: new Date().toISOString(),
    })
    .eq("empresa_id", empresa.data.id)
    .select("empresa_id");
  if (r.error) return responder({ erro: "indisponivel" }, 503);
  if (!r.data.length) return responder({ erro: "envie_uma_vez_pela_tela" }, 409);
  return responder({ notas: lido.data.notas.length, ligacoes: lido.data.arestas.length });
}
