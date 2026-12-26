import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PLANOS, type PlanoId } from "@/data/planos";
import {
  uazInitInstance,
  uazConnect,
  uazStatus,
  uazDisconnect,
  uazUpdateWebhook,
} from "./uazapi.server";
import { mensagemErro } from "@/lib/traduzir-erro";

/** URL pública do webhook (usada quando a instância é criada). */
export function publicWebhookUrl(secret = process.env.UAZAPI_WEBHOOK_SECRET ?? ""): string {
  const base = process.env.PUBLIC_APP_URL || "https://zapscout.com.br";
  return `${base}/api/public/uazapi-webhook?secret=${encodeURIComponent(secret)}`;
}

// ============================================================================
// PROVEDOR GERENCIADO (UAZAPI via QR Code do nosso servidor)
// ============================================================================

/** Conecta (ou recria) a instância UAZAPI gerenciada e retorna QR code. */
export const connectWhatsApp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("uazapi_instance_token")
      .eq("id", userId)
      .single();

    let token = profile?.uazapi_instance_token ?? null;

    if (!token) {
      const created = await uazInitInstance(`zapscout_${userId.slice(0, 8)}`);
      token = created.token;
      await supabaseAdmin
        .from("profiles")
        .update({
          uazapi_instance_token: token,
          uazapi_instance_status: "connecting",
          wa_provider: "uazapi",
          wa_method: "qrcode",
        })
        .eq("id", userId);
    }

    try {
      await uazUpdateWebhook(token, publicWebhookUrl(), ["messages"]);
    } catch (e) {
      console.warn("Falha ao configurar webhook UAZAPI:", e);
    }

    try {
      const conn = await uazConnect(token);
      return { token, status: conn.status, qrcode: conn.qrcode ?? null };
    } catch (e) {
      const msg = mensagemErro(e);
      // Servidor UAZAPI compartilhado lotado (429 / "Maximum number of instances")
      if (
        msg.includes("429") ||
        /maximum number of instances/i.test(msg) ||
        /instances connected reached/i.test(msg)
      ) {
        throw new Error(
          'Nosso servidor de WhatsApp compartilhado está temporariamente lotado. Por favor, tente novamente em alguns minutos ou conecte usando sua própria API Key (aba "Usar minha API Key").',
        );
      }
      throw new Error(`Não foi possível gerar o QR Code: ${msg}`);
    }
  });

/** Status atual da instância gerenciada. */
export const statusWhatsApp = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("uazapi_instance_token, uazapi_numero, uazapi_instance_status")
      .eq("id", userId)
      .single();

    if (!profile?.uazapi_instance_token) {
      return { status: "desconectado" as const, qrcode: null, numero: null };
    }

    try {
      const s = await uazStatus(profile.uazapi_instance_token);
      const patch: Record<string, unknown> = {
        uazapi_instance_status: s.status,
        uazapi_numero: s.profileNumber ?? profile.uazapi_numero ?? null,
        uazapi_ultimo_ping: new Date().toISOString(),
        wa_display_name: s.profileName ?? null,
      };
      // Marca a data de conexão na PRIMEIRA vez que o status vira "connected".
      // Serve como referência para o limite diário progressivo de maturidade.
      if (s.status === "connected") {
        const { data: p2 } = await supabaseAdmin
          .from("profiles")
          .select("uazapi_conectado_em")
          .eq("id", userId)
          .maybeSingle();
        if (!p2?.uazapi_conectado_em) patch.uazapi_conectado_em = new Date().toISOString();
      }
      await supabaseAdmin
        .from("profiles")
        .update(patch as never)
        .eq("id", userId);
      return {
        status: s.status,
        qrcode: s.qrcode ?? null,
        numero: s.profileNumber ?? profile.uazapi_numero ?? null,
        profileName: s.profileName ?? null,
      };
    } catch (e) {
      console.error("uazStatus erro:", e);
      return {
        status: profile.uazapi_instance_status ?? "desconectado",
        qrcode: null,
        numero: profile.uazapi_numero ?? null,
      };
    }
  });

/** Desconecta totalmente (qualquer provedor). */
export const disconnectWhatsApp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("uazapi_instance_token, wa_method")
      .eq("id", userId)
      .single();
    const chavePropria = profile?.wa_method === "apikey";
    if (profile?.uazapi_instance_token && !chavePropria) {
      try {
        await uazDisconnect(profile.uazapi_instance_token);
      } catch (e) {
        console.warn("disconnect:", e);
      }
    }
    await supabaseAdmin
      .from("profiles")
      .update({
        uazapi_instance_status: "desconectado",
        // O token é do servidor do usuário: sem ele, eventos que ainda cheguem de lá são ignorados.
        ...(chavePropria ? { uazapi_instance_token: null } : {}),
        wa_provider: null,
        wa_method: null,
        wa_server_url: null,
        wa_api_key: null,
        wa_instance_name: null,
        wa_meta_phone_id: null,
        wa_meta_token: null,
        wa_meta_business_id: null,
        wa_display_name: null,
        uazapi_numero: null,
      })
      .eq("id", userId);
    return { ok: true };
  });

// ============================================================================
// CONFIG MULTI-PROVEDOR (UazAPI/Evolution/Meta via API Key própria)
// ============================================================================

const saveCredsSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("uazapi"),
    serverUrl: z.string().url(),
    apiKey: z.string().min(8),
    instanceName: z.string().min(1).max(120),
  }),
  z.object({
    provider: z.literal("evolution"),
    serverUrl: z.string().url(),
    apiKey: z.string().min(8),
    instanceName: z.string().min(1).max(120),
  }),
  z.object({
    provider: z.literal("meta"),
    phoneNumberId: z.string().min(5).max(40),
    accessToken: z.string().min(20),
    businessAccountId: z.string().min(5).max(40),
  }),
]);

/** Verifica credenciais contra o provedor escolhido SEM salvar. */
export const verifyWhatsAppCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => saveCredsSchema.parse(d))
  .handler(async ({ data }) => {
    try {
      if (data.provider === "uazapi") {
        const url = `${data.serverUrl.replace(/\/+$/, "")}/instance/status`;
        const res = await fetch(url, { headers: { token: data.apiKey } });
        if (!res.ok) throw new Error(`UAZAPI [${res.status}]`);
        const j = (await res.json()) as {
          instance?: { status?: string; profileNumber?: string; profileName?: string };
        };
        return {
          ok: true,
          numero: j.instance?.profileNumber ?? null,
          displayName: j.instance?.profileName ?? null,
          status: j.instance?.status ?? "unknown",
        };
      }
      if (data.provider === "evolution") {
        const url = `${data.serverUrl.replace(/\/+$/, "")}/instance/connectionState/${encodeURIComponent(data.instanceName)}`;
        const res = await fetch(url, { headers: { apikey: data.apiKey } });
        if (!res.ok) throw new Error(`Evolution [${res.status}]`);
        const j = (await res.json()) as { instance?: { state?: string }; state?: string };
        return {
          ok: true,
          numero: null,
          displayName: null,
          status: j.instance?.state ?? j.state ?? "unknown",
        };
      }
      // Meta
      const url = `https://graph.facebook.com/v18.0/${encodeURIComponent(data.phoneNumberId)}?fields=display_phone_number,verified_name`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${data.accessToken}` } });
      if (!res.ok) throw new Error(`Meta [${res.status}]`);
      const j = (await res.json()) as { display_phone_number?: string; verified_name?: string };
      return {
        ok: true,
        numero: j.display_phone_number ?? null,
        displayName: j.verified_name ?? null,
        status: "connected",
      };
    } catch (e) {
      const msg = mensagemErro(e);
      return { ok: false, error: msg, numero: null, displayName: null, status: "error" as const };
    }
  });

/** Salva credenciais (após verificação) no profile. */
export const saveWhatsAppCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => saveCredsSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    // Verifica credenciais antes de salvar e captura status/numero/displayName
    let verifiedStatus: string = "unknown";
    let verifiedNumero: string | null = null;
    let verifiedDisplayName: string | null = null;
    try {
      if (data.provider === "uazapi") {
        const url = `${data.serverUrl.replace(/\/+$/, "")}/instance/status`;
        const res = await fetch(url, { headers: { token: data.apiKey } });
        if (!res.ok) throw new Error(`UAZAPI [${res.status}]`);
        const j = (await res.json()) as {
          instance?: { status?: string; profileNumber?: string; profileName?: string };
        };
        verifiedStatus = j.instance?.status ?? "connected";
        verifiedNumero = j.instance?.profileNumber ?? null;
        verifiedDisplayName = j.instance?.profileName ?? null;
      } else if (data.provider === "evolution") {
        const url = `${data.serverUrl.replace(/\/+$/, "")}/instance/connectionState/${encodeURIComponent(data.instanceName)}`;
        const res = await fetch(url, { headers: { apikey: data.apiKey } });
        if (!res.ok) throw new Error(`Evolution [${res.status}]`);
        const j = (await res.json()) as { instance?: { state?: string }; state?: string };
        verifiedStatus = j.instance?.state ?? j.state ?? "connected";
      } else {
        const url = `https://graph.facebook.com/v18.0/${encodeURIComponent(data.phoneNumberId)}?fields=display_phone_number,verified_name`;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${data.accessToken}` } });
        if (!res.ok) throw new Error(`Meta [${res.status}]`);
        const j = (await res.json()) as { display_phone_number?: string; verified_name?: string };
        verifiedStatus = "connected";
        verifiedNumero = j.display_phone_number ?? null;
        verifiedDisplayName = j.verified_name ?? null;
      }
    } catch (e) {
      const msg = mensagemErro(e);
      throw new Error(`Falha ao verificar credenciais: ${msg}`);
    }

    const isUazApiKey = data.provider === "uazapi";
    const update = {
      wa_provider: data.provider,
      wa_method: "apikey" as const,
      wa_server_url:
        data.provider === "uazapi" || data.provider === "evolution"
          ? data.serverUrl.replace(/\/+$/, "")
          : null,
      wa_api_key: data.provider === "uazapi" || data.provider === "evolution" ? data.apiKey : null,
      wa_instance_name:
        data.provider === "uazapi" || data.provider === "evolution" ? data.instanceName : null,
      wa_meta_phone_id: data.provider === "meta" ? data.phoneNumberId : null,
      wa_meta_token: data.provider === "meta" ? data.accessToken : null,
      wa_meta_business_id: data.provider === "meta" ? data.businessAccountId : null,
      // Espelha no token/status legado para que o cron de aquecimento e demais
      // fluxos baseados em uazapi_instance_* funcionem com a API Key própria.
      uazapi_instance_token: isUazApiKey ? data.apiKey : null,
      uazapi_instance_status: verifiedStatus || "connected",
      uazapi_numero: verifiedNumero,
      uazapi_ultimo_ping: new Date().toISOString(),
      wa_display_name: verifiedDisplayName,
    };
    const { error } = await supabaseAdmin.from("profiles").update(update).eq("id", userId);
    if (error) throw new Error(error.message);

    // Sem isto o servidor do usuário nunca avisa quando um lead responde.
    let recebimentoOk = true;
    if (isUazApiKey) {
      try {
        const { registrarWebhookPerfil } = await import("./uazapi-webhook-registro.server");
        await registrarWebhookPerfil({ id: userId, ...update });
      } catch (e) {
        recebimentoOk = false;
        console.warn("Falha ao configurar webhook UAZAPI (API Key própria):", mensagemErro(e));
      }
    }
    return { ok: true, status: verifiedStatus, numero: verifiedNumero, recebimentoOk };
  });

/** Registra de novo o recebimento de mensagens, sem desconectar o WhatsApp. */
export const resyncWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { registrarWebhookPerfil } = await import("./uazapi-webhook-registro.server");
    const { data: perfil, error } = await supabaseAdmin
      .from("profiles")
      .select("id, wa_provider, wa_method, wa_server_url, uazapi_instance_token")
      .eq("id", context.userId)
      .single();
    if (error) throw new Error(error.message);
    await registrarWebhookPerfil(perfil);
    return { ok: true };
  });

/** Retorna config atual (sem expor segredos crus). */
export const getWhatsAppConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;
    const { data: p } = await supabaseAdmin
      .from("profiles")
      .select(
        "wa_provider, wa_method, wa_server_url, wa_instance_name, wa_meta_phone_id, wa_meta_business_id, wa_display_name, uazapi_numero, uazapi_instance_status, default_intervalo_segundos, fila_envios_ativa, fila_envio_ativa, fila_pausada, plano, uazapi_conectado_em, envios_hoje, envios_hoje_data, limite_diario_customizado, envio_horario_inicio, envio_horario_fim, envio_dias_semana, envios_pausados_ate",
      )
      .eq("id", userId)
      .single();
    if (!p) return { connected: false as const };
    const isManaged = p.wa_provider === "uazapi" && p.wa_method === "qrcode";
    const isApiKey = p.wa_method === "apikey" && !!p.wa_provider;
    const status = p.uazapi_instance_status ?? null;
    const apiKeyConnected =
      p.wa_provider === "meta" ||
      (p.wa_provider === "uazapi" && status === "connected") ||
      (p.wa_provider === "evolution" && ["connected", "open"].includes(status ?? ""));
    const connected = (isManaged && status === "connected") || (isApiKey && apiKeyConnected);

    // Consulta uso atual da fila para exibir na UI ("X de Y usados").
    const { count: filaAtualCount } = await supabaseAdmin
      .from("envios_manuais_fila" as never)
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "pendente");

    const planoId = (p.plano ?? "free") as PlanoId;
    const plano = PLANOS[planoId] ?? PLANOS.free;

    // Anti-ban: envios hoje / limite efetivo
    const { calcularLimiteEfetivo } = await import("@/lib/anti-ban");
    const hoje = new Date().toISOString().slice(0, 10);
    const enviadosHoje = p.envios_hoje_data === hoje ? Number(p.envios_hoje ?? 0) : 0;
    const limiteDiario = calcularLimiteEfetivo(
      p.uazapi_conectado_em ? new Date(p.uazapi_conectado_em) : null,
      p.limite_diario_customizado,
    );
    const pausadoAte =
      p.envios_pausados_ate && new Date(p.envios_pausados_ate).getTime() > Date.now()
        ? p.envios_pausados_ate
        : null;

    return {
      connected,
      provider: p.wa_provider ?? null,
      method: p.wa_method ?? null,
      status,
      serverUrl: p.wa_server_url ?? null,
      instanceName: p.wa_instance_name ?? null,
      phoneNumberId: p.wa_meta_phone_id ?? null,
      businessAccountId: p.wa_meta_business_id ?? null,
      displayName: p.wa_display_name ?? null,
      numero: p.uazapi_numero ?? null,
      // Nova flag (default false). Fallback pra legado (fila_envios_ativa) só se explicitamente true.
      filaAtiva: (p as { fila_envio_ativa?: boolean }).fila_envio_ativa === true,
      filaPausada: (p as { fila_pausada?: boolean }).fila_pausada ?? false,
      intervaloSegundos: Number(p.default_intervalo_segundos ?? 60),
      plano: planoId,
      planoNome: plano.nome,
      filaMax: plano.fila_max,
      filaAtual: filaAtualCount ?? 0,
      // Anti-ban
      antiBan: {
        conectadoEm: p.uazapi_conectado_em ?? null,
        enviadosHoje,
        limiteDiario,
        limiteCustomizado: p.limite_diario_customizado ?? null,
        pausadoAte,
        horarioInicio: (p.envio_horario_inicio ?? "08:00").toString().slice(0, 5),
        horarioFim: (p.envio_horario_fim ?? "20:00").toString().slice(0, 5),
        diasSemana: (p.envio_dias_semana as number[] | null) ?? [1, 2, 3, 4, 5, 6],
      },
    };
  });

// ============================================================================
// PAUSAR / RETOMAR fila de envios manuais
// ============================================================================
export const setFilaPausada = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ pausada: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("profiles")
      .update({ fila_pausada: data.pausada } as never)
      .eq("id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true, pausada: data.pausada };
  });

// ============================================================================
// CONFIG DE FILA (ligar/desligar a fila de envios manuais)
// ============================================================================
export const updateFilaSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      filaAtiva: z.boolean(),
      intervaloSegundos: z.number().int().min(1).max(3600).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch: Record<string, unknown> = {
      fila_envio_ativa: data.filaAtiva,
      // Mantém a coluna legada em sincronia para código antigo que ainda a leia.
      fila_envios_ativa: data.filaAtiva,
    };
    if (typeof data.intervaloSegundos === "number") {
      patch.default_intervalo_segundos = data.intervaloSegundos;
    }
    const { error } = await supabaseAdmin
      .from("profiles")
      .update(patch as never)
      .eq("id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ============================================================================
// CONFIG ANTI-RESTRIÇÃO (limite, janela de horário, dias da semana)
// ============================================================================
export const updateAntiBanSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        limiteCustomizado: z.number().int().min(1).max(1000).nullable().optional(),
        horarioInicio: z
          .string()
          .regex(/^\d{2}:\d{2}$/)
          .optional(),
        horarioFim: z
          .string()
          .regex(/^\d{2}:\d{2}$/)
          .optional(),
        diasSemana: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch: Record<string, unknown> = {};
    if (data.limiteCustomizado !== undefined)
      patch.limite_diario_customizado = data.limiteCustomizado;
    if (data.horarioInicio) patch.envio_horario_inicio = data.horarioInicio;
    if (data.horarioFim) patch.envio_horario_fim = data.horarioFim;
    if (data.diasSemana) patch.envio_dias_semana = data.diasSemana;
    const { error } = await supabaseAdmin
      .from("profiles")
      .update(patch as never)
      .eq("id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ============================================================================
// ENVIO DE MENSAGEM (roteamento por provedor)
// ============================================================================

/**
 * Envia (ou enfileira) uma mensagem manual. O disparo real ao provedor WA
 * é feito pelo cron `process-envios-manuais`, respeitando o intervalo mínimo
 * configurado em `profiles.default_intervalo_segundos` — evitando rajadas
 * que podem derrubar/pausar o número no WhatsApp.
 *
 * Retorna sempre o item enfileirado + horário previsto de envio.
 */
export const sendNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      numero: z.string().min(8).max(20),
      texto: z.string().min(1).max(4096),
      leadId: z.string().uuid().optional(),
      campanhaId: z.string().uuid().optional(),
      step: z.number().int().min(1).max(10).optional(),
      agendadoPara: z
        .string()
        .datetime()
        .optional()
        .refine((v) => !v || new Date(v).getTime() > Date.now() - 60_000, {
          message: "agendadoPara não pode estar no passado",
        }),
    }),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { carregarProfileAntiBan, podeEnviar, registrarEnvioSucesso, registrarEnvioFalha } =
      await import("@/lib/anti-ban.server");
    const { dispatchWhatsAppServer } = await import("@/lib/dispatch-whatsapp.server");
    const { userId } = context;

    // Validação de ownership — IDOR mitigation
    if (data.leadId) {
      const { data: lead } = await supabaseAdmin
        .from("leads")
        .select("id")
        .eq("id", data.leadId)
        .eq("user_id", userId)
        .single();
      if (!lead) throw new Error("Lead não encontrado ou não pertence ao usuário.");

      // Dedup de prospecção por telefone: só bloqueia se este for o PRIMEIRO
      // envio pra esse lead_id (nunca trava follow-up/resposta de conversa já
      // ativa). Se ainda não existe ia_conversas pra esse lead_id, mas já existe
      // pra outro lead_id com o MESMO telefone (lead duplicado por scraping),
      // trata como já contatado e recusa o envio.
      const { count: conversaJaExisteParaEsteLead } = await supabaseAdmin
        .from("ia_conversas")
        .select("id", { count: "exact", head: true })
        .eq("lead_id", data.leadId);

      if ((conversaJaExisteParaEsteLead ?? 0) === 0) {
        const { existeConversaParaTelefone } = await import("@/lib/ia-conversas-dedupe.server");
        const jaTemConversaOutroLead = await existeConversaParaTelefone({
          userId,
          telefone: data.numero,
          excludeLeadId: data.leadId,
        });
        if (jaTemConversaOutroLead) {
          throw new Error(
            "Este número já tem conversa registrada em outro lead (duplicado) — envio bloqueado para evitar contato repetido.",
          );
        }
      }
    }
    if (data.campanhaId) {
      const { data: campanha } = await supabaseAdmin
        .from("campanhas")
        .select("id")
        .eq("id", data.campanhaId)
        .eq("user_id", userId)
        .single();
      if (!campanha) throw new Error("Campanha não encontrada ou não pertence ao usuário.");
    }

    // Rate-limit entre envios manuais desativado por decisão do produto.

    const { data: p } = await supabaseAdmin
      .from("profiles")
      .select(
        "wa_provider, wa_method, wa_server_url, wa_api_key, wa_instance_name, wa_meta_phone_id, wa_meta_token, uazapi_instance_token, uazapi_instance_status, default_intervalo_segundos, fila_envio_ativa, plano",
      )
      .eq("id", userId)
      .single();

    if (!p?.wa_provider) {
      throw new Error("WhatsApp não conectado. Conecte em /app/whatsapp.");
    }

    // Proteções anti-restrição (limite diário, pausa por falhas). Manual ignora janela de horário.
    const profileAntiBan = await carregarProfileAntiBan(userId);
    if (profileAntiBan) {
      const check = await podeEnviar(profileAntiBan, "manual");
      if (!check.ok) throw new Error(check.mensagem);
    }

    let providerReady = false;
    if (p.wa_method === "qrcode" && p.wa_provider === "uazapi") {
      providerReady = !!p.uazapi_instance_token && p.uazapi_instance_status === "connected";
    } else if (p.wa_method === "apikey" && p.wa_provider === "uazapi") {
      providerReady = !!p.wa_server_url && !!p.wa_api_key;
      if (providerReady && p.uazapi_instance_status !== "connected") {
        try {
          const res = await fetch(`${p.wa_server_url!.replace(/\/+$/, "")}/instance/status`, {
            headers: { token: p.wa_api_key! },
          });
          if (res.ok) {
            const j = (await res.json().catch(() => ({}))) as {
              instance?: { status?: string; profileNumber?: string; profileName?: string };
            };
            const liveStatus = j.instance?.status ?? null;
            providerReady = liveStatus === "connected";
            await supabaseAdmin
              .from("profiles")
              .update({
                uazapi_instance_status: liveStatus ?? "unknown",
                uazapi_numero: j.instance?.profileNumber ?? null,
                wa_display_name: j.instance?.profileName ?? null,
                uazapi_ultimo_ping: new Date().toISOString(),
              })
              .eq("id", userId);
          } else {
            providerReady = false;
          }
        } catch {
          providerReady = false;
        }
      }
    } else if (p.wa_method === "apikey" && p.wa_provider === "evolution") {
      providerReady = !!p.wa_server_url && !!p.wa_api_key && !!p.wa_instance_name;
      if (providerReady && !["connected", "open"].includes(p.uazapi_instance_status ?? "")) {
        try {
          const res = await fetch(
            `${p.wa_server_url!.replace(/\/+$/, "")}/instance/connectionState/${encodeURIComponent(p.wa_instance_name!)}`,
            { headers: { apikey: p.wa_api_key! } },
          );
          if (res.ok) {
            const j = (await res.json().catch(() => ({}))) as {
              instance?: { state?: string };
              state?: string;
            };
            const liveStatus = j.instance?.state ?? j.state ?? null;
            providerReady = ["connected", "open"].includes(liveStatus ?? "");
            await supabaseAdmin
              .from("profiles")
              .update({
                uazapi_instance_status: liveStatus ?? "unknown",
                uazapi_ultimo_ping: new Date().toISOString(),
              })
              .eq("id", userId);
          } else {
            providerReady = false;
          }
        } catch {
          providerReady = false;
        }
      }
    } else if (p.wa_method === "apikey" && p.wa_provider === "meta") {
      providerReady = !!p.wa_meta_phone_id && !!p.wa_meta_token;
    }

    if (!providerReady) {
      throw new Error(
        "WhatsApp desconectado. Reconecte ou verifique a API Key em /app/whatsapp antes de enviar novas mensagens.",
      );
    }

    const filaAtiva = (p as { fila_envio_ativa?: boolean }).fila_envio_ativa === true;
    const numeroLimpo = data.numero.replace(/\D+/g, "");
    const numero55 = numeroLimpo.startsWith("55") ? numeroLimpo : `55${numeroLimpo}`;
    const nowIso = new Date().toISOString();
    const now = Date.now();

    // ============= MODO DIRETO (padrão): dispara agora via provedor =============
    if (!filaAtiva && !data.agendadoPara) {
      try {
        const { messageId } = await dispatchWhatsAppServer(p, numero55, data.texto);
        const finishedAt = new Date();

        await supabaseAdmin.from("mensagens_enviadas").insert({
          user_id: userId,
          lead_id: data.leadId ?? null,
          campanha_id: data.campanhaId ?? null,
          texto: data.texto,
          step: data.step ?? null,
          status: "enviado",
          uazapi_message_id: messageId,
        });

        if (data.leadId) {
          try {
            const { registrarMensagemEnviadaNaConversa } = await import("@/lib/ia.server");
            await registrarMensagemEnviadaNaConversa(userId, data.leadId, data.texto);
          } catch (e) {
            console.error("[sendNow] falha ao registrar mensagem em ia_conversas:", e);
          }
        }

        // Atualiza lead → contatado se for "novo"
        if (data.leadId) {
          const { data: leadRow } = await supabaseAdmin
            .from("leads")
            .select("status, history")
            .eq("id", data.leadId)
            .maybeSingle();
          if (leadRow) {
            const historyArr = Array.isArray(leadRow.history) ? leadRow.history : [];
            const novoHist = [
              ...historyArr,
              { text: "Mensagem WhatsApp enviada (envio direto)", at: finishedAt.toISOString() },
            ];
            const patch: { history: unknown; status?: string } = { history: novoHist };
            if (leadRow.status === "novo") patch.status = "contatado";
            await supabaseAdmin
              .from("leads")
              .update(patch as never)
              .eq("id", data.leadId);
          }
        }

        await registrarEnvioSucesso(userId);

        return {
          ok: true,
          enfileirado: false,
          modoDireto: true,
          messageId,
          agendadoPara: finishedAt.toISOString(),
          esperaSegundos: 0,
          requestedAt: nowIso,
        };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await registrarEnvioFalha(userId, msg);
        throw new Error(
          msg === "WA_NAO_CONECTADO"
            ? "WhatsApp desconectado no provedor — reconecte em /app/whatsapp."
            : `Falha no envio: ${msg}`,
        );
      }
    }

    // ============= MODO FILA (opt-in): enfileira em envios_manuais_fila =============
    // Enforce limite de fila por plano
    const planoId = (p.plano ?? "free") as PlanoId;
    const plano = PLANOS[planoId] ?? PLANOS.free;
    const filaMax = plano.fila_max;
    const { count: pendentesCount } = await supabaseAdmin
      .from("envios_manuais_fila" as never)
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "pendente");
    if ((pendentesCount ?? 0) >= filaMax) {
      const motivo = `Limite da fila atingido no plano ${plano.nome} (${pendentesCount}/${filaMax} pendentes).`;
      await supabaseAdmin.from("envios_manuais_fila" as never).insert({
        user_id: userId,
        lead_id: data.leadId ?? null,
        campanha_id: data.campanhaId ?? null,
        numero: numero55,
        texto: data.texto,
        step: data.step ?? null,
        agendado_para: new Date().toISOString(),
        status: "recusada_limite",
        ultimo_erro: motivo,
      } as never);
      throw new Error(`${motivo} Aguarde os envios saírem ou faça upgrade do plano em /planos.`);
    }

    // Intervalo entre envios desativado por decisão do produto.
    const intervaloMs = 0;
    let agendadoPara: string;

    if (data.agendadoPara) {
      const ts = Math.max(new Date(data.agendadoPara).getTime(), now);
      agendadoPara = new Date(ts).toISOString();
    } else {
      // Fila ativa: respeita intervalo desde o último pendente/enviado deste user.
      const { data: ultPend } = await supabaseAdmin
        .from("envios_manuais_fila" as never)
        .select("agendado_para")
        .eq("user_id", userId)
        .eq("status", "pendente")
        .order("agendado_para", { ascending: false })
        .limit(1)
        .maybeSingle();
      const ultPendRow = ultPend as unknown as { agendado_para?: string } | null;
      const ultPendTs = ultPendRow?.agendado_para
        ? new Date(ultPendRow.agendado_para).getTime()
        : 0;

      const { data: ultEnv } = await supabaseAdmin
        .from("envios_manuais_fila" as never)
        .select("enviado_em")
        .eq("user_id", userId)
        .eq("status", "enviado")
        .not("enviado_em", "is", null)
        .order("enviado_em", { ascending: false })
        .limit(1)
        .maybeSingle();
      const ultEnvRow = ultEnv as unknown as { enviado_em?: string } | null;
      const ultEnvTs = ultEnvRow?.enviado_em ? new Date(ultEnvRow.enviado_em).getTime() : 0;

      const base = Math.max(ultPendTs, ultEnvTs);
      const agendadoTs = base > 0 ? base + intervaloMs : now;
      agendadoPara = new Date(Math.max(agendadoTs, now)).toISOString();
    }

    const { data: inserted, error } = await supabaseAdmin
      .from("envios_manuais_fila" as never)
      .insert({
        user_id: userId,
        lead_id: data.leadId ?? null,
        campanha_id: data.campanhaId ?? null,
        numero: numero55,
        texto: data.texto,
        step: data.step ?? null,
        agendado_para: agendadoPara,
      } as never)
      .select("id, agendado_para")
      .single();

    if (error) throw new Error(`Falha ao enfileirar: ${error.message}`);

    const row = inserted as { id: string; agendado_para: string };
    return {
      ok: true,
      enfileirado: true,
      modoDireto: false,
      id: row.id,
      agendadoPara: row.agendado_para,
      esperaSegundos: Math.max(0, Math.ceil((new Date(row.agendado_para).getTime() - now) / 1000)),
      requestedAt: nowIso,
    };
  });

// ============================================================================
// LISTAR fila de envios manuais do usuário (para UI)
// ============================================================================
export const listEnviosManuaisFila = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    // Pendentes (ordem cronológica de envio)
    const { data: pendentes } = await supabaseAdmin
      .from("envios_manuais_fila" as never)
      .select(
        "id, numero, texto, agendado_para, tentativas, ultimo_erro, lead_id, campanha_id, created_at",
      )
      .eq("user_id", userId)
      .eq("status", "pendente")
      .order("agendado_para", { ascending: true })
      .limit(100);

    // Últimos processados (24h)
    const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { data: recentes } = await supabaseAdmin
      .from("envios_manuais_fila" as never)
      .select(
        "id, numero, texto, status, enviado_em, agendado_para, ultimo_erro, tentativas, lead_id",
      )
      .eq("user_id", userId)
      .in("status", ["enviado", "falha", "recusada_limite"])
      .gte("created_at", desde)
      .order("enviado_em", { ascending: false, nullsFirst: false })
      .limit(30);

    // Nomes dos leads envolvidos
    const leadIds = [
      ...new Set(
        [...(pendentes ?? []), ...(recentes ?? [])]
          .map((r) => (r as { lead_id?: string | null }).lead_id)
          .filter((v): v is string => !!v),
      ),
    ];
    let leadMap = new Map<string, string>();
    if (leadIds.length > 0) {
      const { data: leads } = await supabaseAdmin
        .from("leads")
        .select("id, nome_empresa")
        .in("id", leadIds)
        .eq("user_id", userId);
      leadMap = new Map((leads ?? []).map((l) => [l.id, l.nome_empresa ?? ""]));
    }

    const enrich = <T extends { lead_id?: string | null }>(rows: T[] | null) =>
      (rows ?? []).map((r) => ({
        ...r,
        lead_nome: r.lead_id ? (leadMap.get(r.lead_id) ?? null) : null,
      }));

    return {
      pendentes: enrich(pendentes as never as Array<{ lead_id?: string | null }>),
      recentes: enrich(recentes as never as Array<{ lead_id?: string | null }>),
      geradoEm: new Date().toISOString(),
    };
  });

// ============================================================================
// CANCELAR itens pendentes da fila (individual ou em lote)
// ============================================================================
export const cancelEnviosManuais = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        ids: z.array(z.string().uuid()).max(500).optional(),
        all: z.boolean().optional(),
      })
      .refine((v) => v.all || (v.ids && v.ids.length > 0), {
        message: "Informe ids ou all=true",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    let q = supabaseAdmin
      .from("envios_manuais_fila" as never)
      .delete()
      .eq("user_id", userId)
      .eq("status", "pendente");

    if (!data.all && data.ids && data.ids.length > 0) {
      q = q.in("id", data.ids);
    }

    const { data: deleted, error } = await q.select("id");
    if (error) throw new Error(`Falha ao cancelar: ${error.message}`);
    return { ok: true, cancelados: (deleted ?? []).length };
  });

// ============================================================================
// LISTAR fila com paginação + filtro por status (para a página completa)
// ============================================================================
const STATUS_FILA = ["todos", "pendente", "enviado", "falha", "recusada_limite"] as const;

export const listFilaPaginada = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        status: z.enum(STATUS_FILA).default("todos"),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(5).max(100).default(20),
        busca: z.string().optional().default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;
    const from = (data.page - 1) * data.pageSize;
    const to = from + data.pageSize - 1;

    let q = supabaseAdmin
      .from("envios_manuais_fila" as never)
      .select(
        "id, numero, texto, status, agendado_para, enviado_em, tentativas, ultimo_erro, lead_id, campanha_id, created_at",
        { count: "exact" },
      )
      .eq("user_id", userId);

    if (data.status !== "todos") q = q.eq("status", data.status);

    const busca = data.busca.trim();
    if (busca) {
      const digits = busca.replace(/\D/g, "");
      const like = `%${busca}%`;
      if (digits.length >= 3) {
        q = q.or(`numero.ilike.%${digits}%,texto.ilike.${like}`);
      } else {
        q = q.ilike("texto", like);
      }
    }

    q = q
      .order("agendado_para", { ascending: data.status === "pendente" || data.status === "todos" })
      .range(from, to);

    const { data: rows, count, error } = await q;
    if (error) throw new Error(`Falha ao listar fila: ${error.message}`);

    const list = (rows ?? []) as Array<{ lead_id?: string | null }>;
    const leadIds = [...new Set(list.map((r) => r.lead_id).filter((v): v is string => !!v))];
    let leadMap = new Map<string, string>();
    if (leadIds.length > 0) {
      const { data: leads } = await supabaseAdmin
        .from("leads")
        .select("id, nome_empresa")
        .in("id", leadIds)
        .eq("user_id", userId);
      leadMap = new Map((leads ?? []).map((l) => [l.id, l.nome_empresa ?? ""]));
    }

    const items = list.map((r) => ({
      ...(r as Record<string, unknown>),
      lead_nome: r.lead_id ? (leadMap.get(r.lead_id) ?? null) : null,
    }));

    return {
      items,
      total: count ?? 0,
      page: data.page,
      pageSize: data.pageSize,
      totalPages: Math.max(1, Math.ceil((count ?? 0) / data.pageSize)),
    };
  });

// ============================================================================
// DETALHES de um item da fila + lead vinculado
// ============================================================================
export const getFilaItemDetalhes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    const { data: item, error } = await supabaseAdmin
      .from("envios_manuais_fila" as never)
      .select(
        "id, numero, texto, status, agendado_para, enviado_em, tentativas, ultimo_erro, lead_id, campanha_id, created_at",
      )
      .eq("user_id", userId)
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(`Falha ao carregar item: ${error.message}`);
    if (!item) throw new Error("Item da fila não encontrado");

    const leadId = (item as { lead_id?: string | null }).lead_id ?? null;
    type LeadDet = {
      id: string;
      nome_empresa: string;
      telefone: string | null;
      whatsapp: string | null;
      cidade: string | null;
      estado: string | null;
      endereco: string | null;
      categoria: string | null;
      nicho: string | null;
      avaliacao: number | null;
      total_avaliacoes: number | null;
      site_url: string | null;
      status: string | null;
      score: number | null;
      observacoes: string | null;
    };
    let lead: LeadDet | null = null;
    if (leadId) {
      const { data: l } = await supabaseAdmin
        .from("leads")
        .select(
          "id, nome_empresa, telefone, whatsapp, cidade, estado, endereco, categoria, nicho, avaliacao, total_avaliacoes, site_url, status, score, observacoes",
        )
        .eq("user_id", userId)
        .eq("id", leadId)
        .maybeSingle();
      lead = (l ?? null) as LeadDet | null;
    }

    return { item, lead };
  });

// ============================================================================
// REAGENDAR um envio pendente da fila (adiciona N dias/horas/minutos)
// ============================================================================
export const reagendarEnvioFila = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        id: z.string().uuid(),
        dias: z.number().int().min(0).max(365).default(0),
        horas: z.number().int().min(0).max(23).default(0),
        minutos: z.number().int().min(0).max(59).default(0),
        base: z.enum(["agora", "atual"]).default("agora"),
      })
      .refine((v) => v.dias + v.horas + v.minutos > 0, {
        message: "Informe pelo menos 1 minuto de espera",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    const { data: atual, error: readErr } = await supabaseAdmin
      .from("envios_manuais_fila" as never)
      .select("id, agendado_para, status")
      .eq("user_id", userId)
      .eq("id", data.id)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!atual) throw new Error("Envio não encontrado");
    const row = atual as { id: string; agendado_para: string; status: string };
    if (row.status !== "pendente") {
      throw new Error("Só é possível reagendar envios pendentes");
    }

    const baseMs = data.base === "atual" ? new Date(row.agendado_para).getTime() : Date.now();
    const deltaMs = data.dias * 86_400_000 + data.horas * 3_600_000 + data.minutos * 60_000;
    const novaData = new Date(baseMs + deltaMs).toISOString();

    const { error: updErr } = await supabaseAdmin
      .from("envios_manuais_fila" as never)
      .update({ agendado_para: novaData, tentativas: 0, ultimo_erro: null } as never)
      .eq("user_id", userId)
      .eq("id", data.id)
      .eq("status", "pendente");
    if (updErr) throw new Error(updErr.message);

    return { ok: true, agendadoPara: novaData };
  });

// ============================================================================
// RETENTAR envios em falha (individual ou em lote) — reabre para o cron
// ============================================================================
export const retentarEnvioFila = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        ids: z.array(z.string().uuid()).max(500).optional(),
        all: z.boolean().optional(),
      })
      .refine((v) => v.all || (v.ids && v.ids.length > 0), {
        message: "Informe ids ou all=true",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    let q = supabaseAdmin
      .from("envios_manuais_fila" as never)
      .update({
        status: "pendente",
        agendado_para: new Date().toISOString(),
        tentativas: 0,
        ultimo_erro: null,
        enviado_em: null,
      } as never)
      .eq("user_id", userId)
      .eq("status", "falha");

    if (!data.all && data.ids && data.ids.length > 0) {
      q = q.in("id", data.ids);
    }

    const { data: updated, error } = await q.select("id");
    if (error) throw new Error(`Falha ao reenviar: ${error.message}`);
    return { ok: true, reenviados: (updated ?? []).length };
  });

// ============================================================================
// EXPORTAR fila para CSV (respeita filtro por status + busca)
// ============================================================================
export const exportarFilaCsv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        status: z.enum(STATUS_FILA).default("todos"),
        busca: z.string().optional().default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    let q = supabaseAdmin
      .from("envios_manuais_fila" as never)
      .select(
        "id, numero, texto, status, agendado_para, enviado_em, tentativas, ultimo_erro, lead_id, created_at",
      )
      .eq("user_id", userId);

    if (data.status !== "todos") q = q.eq("status", data.status);

    const busca = data.busca.trim();
    if (busca) {
      const digits = busca.replace(/\D/g, "");
      const like = `%${busca}%`;
      if (digits.length >= 3) {
        q = q.or(`numero.ilike.%${digits}%,texto.ilike.${like}`);
      } else {
        q = q.ilike("texto", like);
      }
    }

    q = q.order("agendado_para", { ascending: true }).limit(10000);

    const { data: rows, error } = await q;
    if (error) throw new Error(`Falha ao exportar fila: ${error.message}`);

    const list = (rows ?? []) as Array<{
      id: string;
      numero: string;
      texto: string;
      status: string;
      agendado_para: string | null;
      enviado_em: string | null;
      tentativas: number | null;
      ultimo_erro: string | null;
      lead_id: string | null;
      created_at: string | null;
    }>;

    const leadIds = [...new Set(list.map((r) => r.lead_id).filter((v): v is string => !!v))];
    let leadMap = new Map<
      string,
      { nome: string; whatsapp: string | null; telefone: string | null }
    >();
    if (leadIds.length > 0) {
      const { data: leads } = await supabaseAdmin
        .from("leads")
        .select("id, nome_empresa, whatsapp, telefone")
        .in("id", leadIds)
        .eq("user_id", userId);
      leadMap = new Map(
        (leads ?? []).map((l) => [
          l.id,
          {
            nome: l.nome_empresa ?? "",
            whatsapp: l.whatsapp ?? null,
            telefone: l.telefone ?? null,
          },
        ]),
      );
    }

    const items = list.map((r) => {
      const lead = r.lead_id ? (leadMap.get(r.lead_id) ?? null) : null;
      const isPendente = r.status === "pendente";
      return {
        nome: lead?.nome ?? "",
        whatsapp: lead?.whatsapp ?? r.numero,
        numero: r.numero,
        status: r.status,
        tentativas: r.tentativas ?? 0,
        ultima_tentativa: r.enviado_em,
        proxima_tentativa: isPendente ? r.agendado_para : null,
        agendado_para: r.agendado_para,
        texto: r.texto,
        ultimo_erro: r.ultimo_erro,
        criado_em: r.created_at,
      };
    });

    return { items, total: items.length };
  });

// ============================================================================
// HISTÓRICO de tentativas de envio por lead (fila + mensagens_enviadas)
// ============================================================================
export const getHistoricoLead = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ leadId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    const [{ data: mensagens }, { data: fila }] = await Promise.all([
      supabaseAdmin
        .from("mensagens_enviadas")
        .select(
          "id, texto, status, enviado_em, respondeu, resposta, respondido_em, step, uazapi_message_id",
        )
        .eq("user_id", userId)
        .eq("lead_id", data.leadId)
        .order("enviado_em", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("envios_manuais_fila" as never)
        .select("id, texto, status, agendado_para, enviado_em, tentativas, ultimo_erro, created_at")
        .eq("user_id", userId)
        .eq("lead_id", data.leadId)
        .order("created_at", { ascending: false })
        .limit(200),
    ]);

    type Evento = {
      id: string;
      tipo: "enviado" | "falha" | "resposta" | "pendente";
      quando: string; // ISO
      texto: string | null;
      erro: string | null;
      resposta: string | null;
      step: number | null;
      tentativas: number | null;
      messageId: string | null;
    };

    const eventos: Evento[] = [];

    for (const m of (mensagens ?? []) as Array<{
      id: string;
      texto: string | null;
      status: string | null;
      enviado_em: string | null;
      respondeu: boolean | null;
      resposta: string | null;
      respondido_em: string | null;
      step: number | null;
      uazapi_message_id: string | null;
    }>) {
      if (m.enviado_em) {
        eventos.push({
          id: `m:${m.id}`,
          tipo: m.status === "falha" ? "falha" : "enviado",
          quando: m.enviado_em,
          texto: m.texto,
          erro: m.status === "falha" ? m.texto : null,
          resposta: null,
          step: m.step,
          tentativas: null,
          messageId: m.uazapi_message_id,
        });
      }
      if (m.respondeu && m.respondido_em) {
        eventos.push({
          id: `r:${m.id}`,
          tipo: "resposta",
          quando: m.respondido_em,
          texto: null,
          erro: null,
          resposta: m.resposta,
          step: m.step,
          tentativas: null,
          messageId: m.uazapi_message_id,
        });
      }
    }

    for (const f of (fila ?? []) as unknown as Array<{
      id: string;
      texto: string;
      status: string;
      agendado_para: string | null;
      enviado_em: string | null;
      tentativas: number | null;
      ultimo_erro: string | null;
      created_at: string | null;
    }>) {
      // Só o "pendente" da fila aparece como evento futuro extra — os
      // enviados/falhas já viraram linha em mensagens_enviadas.
      if (f.status === "pendente" && f.agendado_para) {
        eventos.push({
          id: `f:${f.id}`,
          tipo: "pendente",
          quando: f.agendado_para,
          texto: f.texto,
          erro: f.ultimo_erro,
          resposta: null,
          step: null,
          tentativas: f.tentativas,
          messageId: null,
        });
      }
    }

    eventos.sort((a, b) => new Date(b.quando).getTime() - new Date(a.quando).getTime());

    return { eventos: eventos.slice(0, 200), total: eventos.length };
  });
