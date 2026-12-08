import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  BUCKET_COMPROVANTE_PIX,
  MIGRACAO_COMPROVANTE_PENDENTE,
  arquivoComprovanteSchema,
  itemComprovanteSchema,
  pedidosComprovanteSchema,
  type ComprovantePedido,
  nomeArquivoComprovante,
  pedidoComprovanteSchema,
  prepararComprovanteSchema,
} from "./mimo-comprovante-pix";

/**
 * Comprovantes de pagamento do pedido (Pix, entrada, frete antecipado), num bucket privado. Só quem enxerga o pedido (RLS do próprio
 * usuário) anexa e abre; só a gestão remove. Anexar não confirma o recebimento.
 */
async function acessoAoPedido(
  context: {
    supabase: Parameters<typeof import("./mimo-leads.server").exigirMimo>[0];
    userId: string;
  },
  pedidoId: string,
) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const acesso = await exigirMimo(context.supabase, context.userId);
  const { ehMarketing } = await import("./mimo-acesso");
  if (ehMarketing(acesso.papel)) throw Error("Acesso negado.");
  const { tiraClient } = await import("./mimo-pedido-db");
  const r = await tiraClient(context.supabase)
    .from("mimo_tira_pedidos_seguros")
    .select("id")
    .eq("empresa_id", acesso.empresaId)
    .eq("id", pedidoId)
    .maybeSingle();
  if (r.error || !r.data) throw Error("Pedido indisponível.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return {
    papel: acesso.papel,
    pasta: `${acesso.empresaId}/${pedidoId}`,
    storage: supabaseAdmin.storage.from(BUCKET_COMPROVANTE_PIX),
  };
}

const bucketAusente = (e: { message?: string } | null) =>
  /bucket not found/i.test(e?.message ?? "");

export const listarComprovantesPixMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => pedidoComprovanteSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { pasta, storage } = await acessoAoPedido(context, data.pedidoId);
    const r = await storage.list(pasta, {
      limit: 100,
      sortBy: { column: "created_at", order: "asc" },
    });
    if (r.error) {
      if (bucketAusente(r.error)) throw Error(MIGRACAO_COMPROVANTE_PENDENTE);
      throw Error("Não foi possível carregar os comprovantes.");
    }
    return r.data.map((f) => ({ arquivo: f.name, enviadoEm: f.created_at ?? null }));
  });

/**
 * Comprovantes de vários pedidos numa chamada só (Painel de pedidos). Só entram os pedidos que o
 * próprio usuário enxerga na visão segura; os demais são ignorados em silêncio. Sem o bucket,
 * responde disponivel: false para a tela avisar em vez de falhar.
 */
export const listarComprovantesPedidosMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => pedidosComprovanteSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(context.supabase, context.userId);
    const { ehMarketing } = await import("./mimo-acesso");
    if (ehMarketing(acesso.papel)) throw Error("Acesso negado.");
    const porPedido: Record<string, ComprovantePedido[]> = {};
    const ids = [...new Set(data.pedidoIds)];
    if (!ids.length) return { disponivel: true, porPedido };
    const { tiraClient } = await import("./mimo-pedido-db");
    const visiveis = await tiraClient(context.supabase)
      .from("mimo_tira_pedidos_seguros")
      .select("id")
      .eq("empresa_id", acesso.empresaId)
      .in("id", ids);
    if (visiveis.error) throw Error("Não foi possível carregar os comprovantes.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const storage = supabaseAdmin.storage.from(BUCKET_COMPROVANTE_PIX);
    const listas = await Promise.all(
      (visiveis.data ?? []).map(async (p) => ({
        id: p.id as string,
        r: await storage.list(`${acesso.empresaId}/${p.id}`, {
          limit: 100,
          sortBy: { column: "created_at", order: "asc" },
        }),
      })),
    );
    if (listas.some((l) => bucketAusente(l.r.error))) return { disponivel: false, porPedido: {} };
    for (const { id, r } of listas) {
      if (r.error) throw Error("Não foi possível carregar os comprovantes.");
      porPedido[id] = r.data
        .filter((f) => arquivoComprovanteSchema.safeParse(f.name).success)
        .map((f) => ({ arquivo: f.name, enviadoEm: f.created_at ?? null }));
    }
    return { disponivel: true, porPedido };
  });

export const prepararComprovantePixMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => prepararComprovanteSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { pasta, storage } = await acessoAoPedido(context, data.pedidoId);
    const arquivo = nomeArquivoComprovante(crypto.randomUUID(), data.nome, data.mime);
    const r = await storage.createSignedUploadUrl(`${pasta}/${arquivo}`);
    if (r.error || !r.data?.token) {
      if (bucketAusente(r.error) || /does not exist/i.test(r.error?.message ?? ""))
        throw Error(MIGRACAO_COMPROVANTE_PENDENTE);
      throw Error("Não foi possível preparar o envio do arquivo.");
    }
    return { arquivo, path: r.data.path, token: r.data.token };
  });

/** Confere os bytes enviados: um arquivo que não é PDF/JPG/PNG de verdade é apagado. */
export const conferirComprovantePixMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => itemComprovanteSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { pasta, storage } = await acessoAoPedido(context, data.pedidoId);
    const caminho = `${pasta}/${data.arquivo}`;
    const r = await storage.download(caminho);
    if (r.error || !r.data) throw Error("Arquivo não encontrado. Envie de novo.");
    const { mimePorAssinatura } = await import("./mimo-credito-historico");
    if (!mimePorAssinatura(new Uint8Array(await r.data.arrayBuffer()))) {
      await storage.remove([caminho]);
      throw Error("O comprovante precisa ser um PDF, JPG ou PNG de verdade.");
    }
    return { ok: true };
  });

export const abrirComprovantePixMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => itemComprovanteSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { pasta, storage } = await acessoAoPedido(context, data.pedidoId);
    const r = await storage.createSignedUrl(`${pasta}/${data.arquivo}`, 60);
    if (r.error || !r.data?.signedUrl) throw Error("Não foi possível abrir o arquivo.");
    return { url: r.data.signedUrl };
  });

export const removerComprovantePixMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => itemComprovanteSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { papel, pasta, storage } = await acessoAoPedido(context, data.pedidoId);
    const { ehGestao } = await import("./mimo-tira-regras");
    if (!ehGestao(papel)) throw Error("Só administração e gestão removem comprovantes.");
    const r = await storage.remove([`${pasta}/${data.arquivo}`]);
    if (r.error) throw Error("Não foi possível remover o comprovante.");
    return { ok: true };
  });
