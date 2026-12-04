import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { exigirMimo } from "./mimo-leads.server";
import { agregarVendasPorCanal, type VendaCanalEntrada } from "./mimo-vendas-canal";

const entrada = z.object({ inicio: z.iso.date(), fim: z.iso.date() }).superRefine((v, c) => {
  if (v.inicio > v.fim) c.addIssue({ code: "custom", message: "Período inválido." });
  if (v.fim > new Date().toISOString().slice(0, 10)) c.addIssue({ code: "custom", message: "O fim não pode estar no futuro." });
});
const documento = (v: Json) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;

export const consultarVendasPorCanal = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth]).inputValidator((v: unknown) => entrada.parse(v))
  .handler(async ({ context, data }) => {
    const acesso = await exigirMimo(context.supabase, context.userId);
    if (!(["administrador", "gestor"] as string[]).includes(acesso.papel)) throw Error("Acesso negado.");
    const { data: pedidos, error } = await context.supabase.from("mimo_tira_pedidos_seguros")
      .select("id,lead_id,total,status,created_at,documento").eq("empresa_id", acesso.empresaId)
      .gte("created_at", `${data.inicio}T00:00:00-03:00`).lte("created_at", `${data.fim}T23:59:59.999-03:00`)
      .order("created_at", { ascending: true }).range(0, 1000000);
    if (error) throw Error("Não foi possível carregar as vendas por canal.");
    const vendas: VendaCanalEntrada[] = (pedidos ?? []).map((p) => {
      const d = documento(p.documento);
      return { id: p.id ?? "", leadId: p.lead_id, cliente: typeof d.cliente === "string" ? d.cliente : "", total: Number(p.total ?? 0), createdAt: p.created_at ?? "", status: p.status ?? "", canalVenda: typeof d.canalVenda === "string" ? d.canalVenda : null };
    });
    return agregarVendasPorCanal(vendas, data.inicio, data.fim);
  });
