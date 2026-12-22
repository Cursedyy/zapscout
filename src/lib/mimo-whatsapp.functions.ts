import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
export const estadoWhatsAppMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { estadoConexaoMimo } = await import("./mimo-whatsapp-conexao.server");
    return estadoConexaoMimo(context);
  });
export const conectarWhatsAppMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { iniciarConexaoMimo } = await import("./mimo-whatsapp-conexao.server");
    return iniciarConexaoMimo(context);
  });
export const ativarWhatsAppMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z
      .object({
        numero: z.string().regex(/^\d{12,15}$/),
        desafio: z.string().max(160),
        confirmado: z.literal(true),
      })
      .strict()
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const { ativarConexaoMimo } = await import("./mimo-whatsapp-conexao.server");
    return ativarConexaoMimo(context, data.numero, data.desafio);
  });
export const ativarWhatsAppSecundarioMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => z.object({ numero: z.string().regex(/^\d{12,15}$/) }).strict().parse(v))
  .handler(async ({ context, data }) => {
    const { ativarConexaoSecundariaMimo } = await import("./mimo-whatsapp-conexao.server");
    return ativarConexaoSecundariaMimo(context, data.numero);
  });
export const criarWhatsAppSecundarioMimo = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { criarInstanciaExtra } = await import("./uazapi-instancias.functions");
  return criarInstanciaExtra({ data: { tipo: "secundaria" }, context } as never);
});
export const statusWhatsAppSecundarioMimo = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { statusInstanciaExtra } = await import("./uazapi-instancias.functions");
  return statusInstanciaExtra({ data: { tipo: "secundaria" }, context } as never);
});
export const trocarWhatsAppMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z
      .object({
        numero: z.string().regex(/^\d{12,15}$/),
        desafio: z.string().max(160),
        confirmado: z.literal(true),
      })
      .strict()
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const { iniciarConexaoMimo } = await import("./mimo-whatsapp-conexao.server");
    return iniciarConexaoMimo(context, data);
  });
export const pausarWhatsAppMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => z.object({ id: z.string().uuid() }).strict().parse(v))
  .handler(async ({ context, data }) => {
    const { pausarConexaoMimo } = await import("./mimo-whatsapp-conexao.server");
    return pausarConexaoMimo(context, data.id);
  });
export const mensagensLeadWhatsAppMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z.object({ leadId: z.string().uuid(), pagina: z.number().int().min(0).max(10000) }).parse(v),
  )
  .handler(async ({ context, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const a = await exigirMimo(context.supabase, context.userId);
    if (!["administrador", "gestor", "vendedor"].includes(a.papel)) throw Error("Acesso negado.");
    if (["administrador", "gestor", "vendedor"].includes(a.papel)) {
      const { CONVERSA_PESSOAL_LIBERADA } = await import("./mimo-agente-db.server");
      // Fail closed before any reservation: no fallback to the shared entry line.
      if (!CONVERSA_PESSOAL_LIBERADA) throw Error("Atendimento pessoal indisponível; nenhuma mensagem foi enviada.");
    }
    const r = await context.supabase
      .from("mimo_leads")
      .select("id,qualificacao,mensagens:mimo_whatsapp_eventos!mimo_whatsapp_eventos_lead_id_fkey(id,direcao,texto,contato_em,message_id,vinculo_id)")
      .eq("empresa_id", a.empresaId)
      .eq("id", data.leadId)
      .eq("mensagens.empresa_id", a.empresaId)
      .order("contato_em", { ascending: false, referencedTable: "mensagens" })
      .order("id", { ascending: false, referencedTable: "mensagens" })
      .range(data.pagina * 30, data.pagina * 30 + 30, { referencedTable: "mensagens" })
      .maybeSingle();
    if (r.error) throw Error("Não foi possível carregar as mensagens deste lead.");
    if (!r.data) throw Error("Lead indisponível.");
    const linha = await context.supabase.from("mimo_whatsapp_vinculos").select("numero_comercial").eq("empresa_id", a.empresaId).eq("owner_id", context.userId).eq("confirmado_por", context.userId).eq("finalidade", "fechamento").eq("ativo", true).maybeSingle();
    return { mensagens: r.data.mensagens.slice(0, 30), mais: r.data.mensagens.length > 30, qualificacao: r.data.qualificacao, numeroSaida: linha.data?.numero_comercial ?? null };
  });

const destinatarioEnvioMimo = z.object({ leadId: z.string().uuid(), solicitacao: z.string().uuid() });
export const enviarMensagemLeadMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => z.union([
    destinatarioEnvioMimo.extend({ texto: z.string().trim().min(1).max(2000) }).strict(),
    destinatarioEnvioMimo.extend({ tipo: z.literal("catalogo") }).strict(),
    destinatarioEnvioMimo.extend({ tipo: z.literal("proposta"), propostaId: z.string().uuid() }).strict(),
  ]).parse(v))
  .handler(async ({ context, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const a = await exigirMimo(context.supabase, context.userId);
    if (!["administrador", "gestor", "vendedor"].includes(a.papel)) throw Error("Acesso negado.");
    if (["administrador", "gestor", "vendedor"].includes(a.papel)) {
      const { CONVERSA_PESSOAL_LIBERADA } = await import("./mimo-agente-db.server");
      // Fail closed before any reservation: no fallback to the shared entry line.
      if (!CONVERSA_PESSOAL_LIBERADA) throw Error("Atendimento pessoal indisponível; nenhuma mensagem foi enviada.");
    }
    const lead = await context.supabase.from("mimo_leads").select("id")
      .eq("empresa_id", a.empresaId).eq("id", data.leadId).maybeSingle();
    if (lead.error || !lead.data) throw Error("Lead indisponível.");

    const { enviarMensagemComercialMimo, propostaDoLeadMimo } = await import("./mimo-whatsapp-envio.server");
    // Da proposta, o navegador só diz qual é: arquivo e número vêm do registro da emissão.
    const conteudo = !("tipo" in data) ? { texto: data.texto }
      : data.tipo === "catalogo" ? { tipo: data.tipo }
        : { tipo: data.tipo, ...(await propostaDoLeadMimo(context.supabase, a.empresaId, lead.data.id, data.propostaId)) };
    // Toda mensagem disparada por uma pessoa usa a linha de fechamento própria.
    // A linha de entrada fica reservada aos envios automáticos da IA.
    return enviarMensagemComercialMimo(a.empresaId, context.userId, lead.data.id, conteudo, data.solicitacao, true);
  });
