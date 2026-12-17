import { timingSafeEqual } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const protocolo = "2025-03-26";
const ferramenta = "respostas_aprovadas_mimo";

async function respostasAprovadas(vault) {
  const pasta = resolve(vault, "2 Respostas");
  if (!(await lstat(pasta)).isDirectory()) throw new Error("Pasta de respostas indisponível.");
  const notas = await readdir(pasta, { withFileTypes: true });
  const respostas = new Set();
  for (const nota of notas) {
    if (!nota.isFile() || !nota.name.endsWith(".md")) continue;
    const texto = await readFile(resolve(pasta, nota.name), "utf8");
    const metadados = /^---\r?\n([\s\S]*?)\r?\n---/.exec(texto)?.[1] ?? "";
    if (!/^tipo:\s*"?resposta"?\s*$/m.test(metadados) ||
        !/^confere_codigo:\s*"?sim"?\s*$/m.test(metadados)) continue;
    for (const bloco of texto.matchAll(/^> \[!resposta\][^\r\n]*\r?\n((?:^> [^\r\n]+(?:\r?\n|$))+)/gm)) {
      const resposta = bloco[1].replace(/^> /gm, "").trim();
      if (resposta.length <= 800 && resposta.length > 0 && !/https?:|\[\[|\{\w+\}/i.test(resposta))
        respostas.add(resposta);
    }
  }
  const lista = [];
  for (const resposta of respostas) {
    if (lista.length >= 250 || JSON.stringify([...lista, resposta]).length > 49_000) break;
    lista.push(resposta);
  }
  return lista;
}

export function criarServidorCerebro(vault, token) {
  if (!vault || !token || token.length < 32) throw new Error("Configure MIMO_CEREBRO_VAULT e MIMO_CEREBRO_MCP_TOKEN (32+ caracteres).");
  const esperado = Buffer.from(`Bearer ${token}`);
  return createServer(async (req, res) => {
    if (req.headers.origin) {
      res.writeHead(403).end();
      return;
    }
    const recebido = Buffer.from(req.headers.authorization ?? "");
    if (recebido.length !== esperado.length || !timingSafeEqual(recebido, esperado)) {
      res.writeHead(401).end();
      return;
    }
    if (req.url !== "/mcp" || req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    let id = null;
    const json = (value) => res.writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ jsonrpc: "2.0", id, ...value }));
    try {
      let corpo = "";
      for await (const fragmento of req) {
        corpo += fragmento;
        if (corpo.length > 16_384) {
          res.writeHead(413).end();
          return;
        }
      }
      const chamada = JSON.parse(corpo);
      id = chamada.id ?? null;
      switch (chamada.method) {
        case "initialize":
          return json({ result: { protocolVersion: protocolo, capabilities: { tools: {} }, serverInfo: { name: "mimo-obsidian", version: "1.0.0" } } });
        case "notifications/initialized":
          return res.writeHead(202).end();
        case "tools/list":
          return json({ result: { tools: [{ name: ferramenta, description: "Lê as respostas publicáveis da MiMo no vault Obsidian", inputSchema: { type: "object", properties: {}, additionalProperties: false } }] } });
        case "tools/call":
          if (chamada.params?.name !== ferramenta) break;
          return json({ result: { content: [{ type: "text", text: JSON.stringify(await respostasAprovadas(vault)) }] } });
      }
      return json({ error: { code: -32601, message: "Método ou ferramenta indisponível" } });
    } catch {
      return json({ error: { code: -32603, message: "Consulta ao vault indisponível" } });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  criarServidorCerebro(process.env.MIMO_CEREBRO_VAULT, process.env.MIMO_CEREBRO_MCP_TOKEN)
    .listen(Number(process.env.MIMO_CEREBRO_MCP_PORT ?? 3926), "127.0.0.1");
}
