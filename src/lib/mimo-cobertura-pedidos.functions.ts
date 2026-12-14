import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  coberturaPedidos,
  STATUS_CAPTURADOS,
  type PedidoCobertura,
} from "./mimo-cobertura-pedidos";
import { contaNasVendas } from "./mimo-pedido";
import { PAPEIS_VENDAS_VENDEDOR } from "./mimo-vendas-vendedor.functions";

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const itemLido = z
  .object({
    codigo: z.string().catch(""),
    nome: z.string().catch(""),
    quantidade: z.number().int().nonnegative().catch(0),
    precoNegociado: z.number().int().nonnegative().catch(0),
    desconto: z
      .object({ modo: z.enum(["percentual", "fixo"]), valor: z.number().int().nonnegative() })
      .nullable()
      .catch(null),
    brinde: z.boolean().catch(false),
  })
  .passthrough();

/** Valor do item após o desconto do próprio item, sem nunca ficar negativo; brinde vale 0. */
function valorItem(i: z.infer<typeof itemLido>) {
  if (i.brinde) return 0;
  const bruto = i.precoNegociado * i.quantidade;
  const d = i.desconto;
  const desconto = !d ? 0 : d.modo === "fixo" ? d.valor : Math.round((bruto * d.valor) / 10000);
  return Math.max(0, bruto - desconto);
}

/** Capturado x atendido do Tira-pedido no período, com o que falta faturar por cliente e por
 * produto. Lê a view segura com o cliente do chamador (RLS) e devolve só nomes, quantidades e
 * valores de venda — nunca custos. Mesmos papéis de "Vendas por vendedor". */
export const coberturaPedidosMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z
      .object({ inicio: dataIso, fim: dataIso })
      .refine((p) => p.inicio <= p.fim, "Período inválido.")
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const a = await exigirMimo(context.supabase, context.userId);
    if (!(PAPEIS_VENDAS_VENDEDOR as readonly string[]).includes(a.papel))
      throw Error("Acesso negado.");
    const { tiraClient } = await import("./mimo-pedido-db");
    const db = tiraClient(context.supabase);
    const pedidos: PedidoCobertura[] = [];
    for (let de = 0; de < 10000; de += 1000) {
      const r = await db
        .from("mimo_tira_pedidos_seguros")
        .select(
          "id,numero,created_at,total,status,cliente:documento->>cliente,itens:documento->itens,amostra:documento->>amostra",
        )
        .eq("empresa_id", a.empresaId)
        .in("status", [...STATUS_CAPTURADOS])
        .gte("created_at", `${data.inicio}T00:00:00-03:00`)
        .lte("created_at", `${data.fim}T23:59:59.999-03:00`)
        .order("id", { ascending: true })
        .range(de, de + 999);
      if (r.error) throw Error("Não foi possível carregar os pedidos.");
      const linhas = (r.data ?? []) as unknown as {
        id: string;
        numero: number | null;
        created_at: string;
        total: number | null;
        status: string;
        cliente: string | null;
        itens: unknown;
        amostra: string | null;
      }[];
      for (const p of linhas) {
        const itens = z.array(z.unknown()).catch([]).parse(p.itens);
        pedidos.push({
          id: p.id,
          numero: p.numero,
          criadoEm: p.created_at,
          status: p.status,
          total: Number(p.total ?? 0),
          cliente: p.cliente ?? "",
          amostra: !contaNasVendas(p.amostra),
          itens: itens.flatMap((bruto) => {
            const i = itemLido.safeParse(bruto);
            if (!i.success || !i.data.quantidade) return [];
            return [
              {
                codigo: i.data.codigo,
                nome: i.data.nome || i.data.codigo || "Produto sem nome",
                quantidade: i.data.quantidade,
                valor: valorItem(i.data),
              },
            ];
          }),
        });
      }
      if (linhas.length < 1000) break;
    }
    return coberturaPedidos(pedidos);
  });
