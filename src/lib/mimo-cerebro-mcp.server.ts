import { z } from "zod";

const protocolo = "2025-03-26";
const respostasSchema = z.object({
  result: z.object({
    isError: z.boolean().optional(),
    content: z.array(z.object({ type: z.literal("text"), text: z.string().max(50_000) })).length(1),
  }),
});

export async function lerCerebroMcp(): Promise<string[]> {
  const endereco = process.env.MIMO_CEREBRO_MCP_URL;
  const token = process.env.MIMO_CEREBRO_MCP_TOKEN;
  if (!endereco || !token) return [];
  try {
    const url = new URL(endereco);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) return [];
    const signal = AbortSignal.timeout(3000);
    const cabecalhos = {
      authorization: `Bearer ${token}`,
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "MCP-Protocol-Version": protocolo,
    };
    const enviar = (method: string, params: object, id?: number) => fetch(url, {
      method: "POST",
      headers: cabecalhos,
      body: JSON.stringify({ jsonrpc: "2.0", method, params, id }),
      signal,
      redirect: "error",
    });
    const inicio = await enviar("initialize", {
      protocolVersion: protocolo,
      capabilities: {},
      clientInfo: { name: "zapscout-mimo", version: "1.0.0" },
    }, 1);
    if (!inicio.ok || (await inicio.json()).result?.protocolVersion !== protocolo) return [];
    const pronto = await enviar("notifications/initialized", {});
    if (!pronto.ok) return [];
    const resposta = await enviar("tools/call", { name: "respostas_aprovadas_mimo", arguments: {} }, 2);
    if (!resposta.ok) return [];
    const resultado = respostasSchema.parse(await resposta.json()).result;
    return resultado.isError ? [] : z.array(z.string().max(800)).max(250).parse(JSON.parse(resultado.content[0].text));
  } catch {
    return [];
  }
}
