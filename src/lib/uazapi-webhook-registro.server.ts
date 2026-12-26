import { createHmac, timingSafeEqual } from "node:crypto";
import { uazUpdateWebhook } from "./uazapi.server";
import { publicWebhookUrl } from "./whatsapp.functions";

/** Dados do profile que dizem em qual servidor UAZAPI a instância principal vive. */
export type PerfilWebhook = {
  id: string;
  wa_provider: string | null;
  wa_method: string | null;
  wa_server_url: string | null;
  uazapi_instance_token: string | null;
};

const FORMATO_SEGREDO_INSTANCIA = /^i[0-9a-f]{64}$/;

/**
 * Segredo exclusivo de uma instância de um usuário. O servidor de quem usa API Key própria recebe este valor,
 * nunca o UAZAPI_WEBHOOK_SECRET: com o segredo global, o dono daquele servidor poderia
 * forjar mensagens de qualquer outra conta.
 */
export function segredoDaInstancia(userId: string, token: string): string {
  const global = process.env.UAZAPI_WEBHOOK_SECRET;
  if (!global) throw new Error("Recebimento de mensagens não configurado no servidor.");
  return `i${createHmac("sha256", global).update(`uazapi-webhook:${userId}:${token}`).digest("hex")}`;
}

export function temFormatoDeSegredoDaInstancia(segredo: string | null): segredo is string {
  return !!segredo && FORMATO_SEGREDO_INSTANCIA.test(segredo);
}

/** O segredo só vale para o token do evento e para a conta dona dele. */
export function segredoDaInstanciaConfere(segredo: string, userId: string, token: string): boolean {
  if (!process.env.UAZAPI_WEBHOOK_SECRET || !temFormatoDeSegredoDaInstancia(segredo)) return false;
  return timingSafeEqual(Buffer.from(segredo), Buffer.from(segredoDaInstancia(userId, token)));
}

/**
 * Registra o recebimento de mensagens da instância principal no servidor onde ela existe.
 * Inclui os ecos da API porque a MiMo depende deles; o CRM pessoal já os descarta.
 */
export async function registrarWebhookPerfil(perfil: PerfilWebhook): Promise<void> {
  const token = perfil.uazapi_instance_token;
  if (!token || (perfil.wa_provider && perfil.wa_provider !== "uazapi")) {
    throw new Error("Nenhuma conexão UAZAPI para sincronizar.");
  }
  if (perfil.wa_method !== "apikey") {
    await uazUpdateWebhook(token, publicWebhookUrl(), ["messages"], { incluirEnviosApi: true });
    return;
  }
  if (!perfil.wa_server_url) throw new Error("Endereço do servidor UAZAPI não informado.");
  await uazUpdateWebhook(
    token,
    publicWebhookUrl(segredoDaInstancia(perfil.id, token)),
    ["messages"],
    {
      incluirEnviosApi: true,
      servidor: perfil.wa_server_url,
    },
  );
}
