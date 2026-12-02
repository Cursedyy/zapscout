import { z } from "zod";
import { codigoOmieSchema, pedidoOmieSchema } from "./mimo-omie";

const fetchOmie: typeof fetch = (...args) => globalThis.fetch(...args);

const envSchema = z.object({
  OMIE_APP_KEY: z.string().trim().min(1),
  OMIE_APP_SECRET: z.string().trim().min(1),
  MIMO_OMIE_EMPRESA_ID: z.string().uuid(),
  // Only simulation is available in this release. Unknown/write modes fail closed.
  MIMO_OMIE_MODO: z.literal("simulacao").default("simulacao"),
});
export function configOmie(env = process.env) {
  const r = envSchema.safeParse(env);
  return r.success
    ? {
        appKey: r.data.OMIE_APP_KEY,
        secret: r.data.OMIE_APP_SECRET,
        empresaId: r.data.MIMO_OMIE_EMPRESA_ID,
        modo: r.data.MIMO_OMIE_MODO,
      }
    : null;
}
export type ConfigOmie = NonNullable<ReturnType<typeof configOmie>>;

function canonicalizar(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalizar).join(",")}]`;
  if (v !== null && typeof v === "object")
    return `{${Object.entries(v)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, val]) => `${JSON.stringify(k)}:${canonicalizar(val)}`)
      .join(",")}}`;
  return JSON.stringify(v);
}
export async function hashOmie(valor: unknown) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalizar(valor))),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function versaoOmie(cfg: ConfigOmie, pedido: unknown) {
  return hashOmie({ empresa: cfg.empresaId, app: cfg.appKey, pedido });
}

export async function idempotenciaPreviaOmie(
  versao: string,
  mudancas: Array<{ itemId: number; anterior: string; novo: string }>,
) {
  return hashOmie({ versao, mudancas });
}

export async function consultarPedidoOmie(cfg: ConfigOmie, pedidoId: number, fetcher = fetchOmie) {
  codigoOmieSchema.parse(pedidoId);
  let credenciaisRecusadas = false;
  try {
    const resposta = await fetcher("https://app.omie.com.br/api/v1/produtos/pedido/", {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        call: "ConsultarPedido",
        app_key: cfg.appKey,
        app_secret: cfg.secret,
        param: [{ codigo_pedido: pedidoId }],
      }),
    });
    const bruto = await resposta.json().catch(() => undefined);
    credenciaisRecusadas =
      resposta.status === 401 ||
      resposta.status === 403 ||
      /app[_ -]?(key|secret)|credencia/i.test(String(bruto?.faultstring ?? ""));
    if (!resposta.ok) throw Error("http");
    if (bruto?.faultcode || bruto?.faultstring) throw Error("omie");
    // The official response wraps the document in pedido_venda_produto.
    const resultado = pedidoOmieSchema.safeParse(bruto?.pedido_venda_produto);
    if (!resultado.success || resultado.data.cabecalho.codigo_pedido !== pedidoId)
      throw Error("pedido");
    return bruto.pedido_venda_produto as z.infer<typeof pedidoOmieSchema>;
  } catch {
    // Never surface provider bodies, credentials, schema details or transport errors.
    throw Error(
      credenciaisRecusadas
        ? "Não foi possível consultar o OMIE: as credenciais configuradas foram recusadas. Solicite à administração a conferência do aplicativo Omie."
        : "Não foi possível consultar este pedido no OMIE. Confira o código e tente novamente.",
    );
  }
}

export type RespostaAlteracaoOmie =
  | { tipo: "ok" }
  | { tipo: "recusada"; mensagem: string }
  | { tipo: "incerta" };

/**
 * Única escrita desta integração: AlterarPedidoVenda. Uma tentativa, sem repetição automática.
 * "recusada" só quando o OMIE devolve uma falha de validação do cliente (nada foi gravado);
 * qualquer resposta ambígua (rede, tempo, erro do servidor, corpo inesperado) é "incerta".
 */
export async function alterarPedidoOmie(
  cfg: ConfigOmie,
  pedidoId: number,
  payload: Record<string, unknown>,
  fetcher = fetchOmie,
): Promise<RespostaAlteracaoOmie> {
  codigoOmieSchema.parse(pedidoId);
  const cabecalho = payload.cabecalho as { codigo_pedido?: unknown } | undefined;
  if (cabecalho?.codigo_pedido !== pedidoId) throw Error("Pedido divergente; nada foi enviado.");
  try {
    const resposta = await fetcher("https://app.omie.com.br/api/v1/produtos/pedido/", {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        call: "AlterarPedidoVenda",
        app_key: cfg.appKey,
        app_secret: cfg.secret,
        param: [payload],
      }),
    });
    const bruto = await resposta.json().catch(() => undefined);
    const falha = String(bruto?.faultcode ?? "");
    if (falha.startsWith("SOAP-ENV:Client")) {
      // Mensagem de validação do OMIE, sem credenciais e limitada.
      const mensagem = String(bruto?.faultstring ?? "")
        .split(cfg.appKey)
        .join("***")
        .split(cfg.secret)
        .join("***")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300);
      return { tipo: "recusada", mensagem: mensagem || "Alteração recusada pelo OMIE." };
    }
    if (
      resposta.ok &&
      !falha &&
      bruto?.codigo_pedido === pedidoId &&
      String(bruto?.codigo_status) === "0"
    )
      return { tipo: "ok" };
    return { tipo: "incerta" };
  } catch {
    return { tipo: "incerta" };
  }
}
