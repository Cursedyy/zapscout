import { lerOfertas, type OfertaMercado } from "./mimo-novos-produtos";
import { checkRateLimit } from "./rate-limit.server";

export const BUSCAS_POR_HORA = 20;

/** Busca paga por consulta: o limite por pessoa segura o gasto da SerpApi. */
export async function buscarOfertas(produto: string, usuario: string): Promise<OfertaMercado[]> {
  const chave = process.env.SERPAPI_KEY;
  if (!chave)
    throw new Error("A busca de produtos ainda não foi ativada: falta a chave da SerpApi.");
  const identificador = `mimo-novos-produtos:${usuario}`;
  const permitido = await checkRateLimit(identificador, BUSCAS_POR_HORA, 60 * 60, {
    identifier: identificador,
  });
  if (!permitido)
    throw new Error(`Você já fez ${BUSCAS_POR_HORA} buscas nesta hora. Tente mais tarde.`);

  const parametros = new URLSearchParams({
    engine: "google_shopping",
    q: produto,
    gl: "br",
    hl: "pt-br",
    google_domain: "google.com.br",
    api_key: chave,
  });
  let status = 0;
  try {
    const resposta = await fetch(`https://serpapi.com/search.json?${parametros}`, {
      signal: AbortSignal.timeout(25_000),
    });
    status = resposta.status;
    if (resposta.ok) {
      const corpo = (await resposta.json()) as { error?: unknown };
      // A SerpApi devolve "sem resultados" como erro, com status 200.
      if (!corpo.error || /hasn't returned any results/i.test(String(corpo.error)))
        return lerOfertas(corpo);
    }
  } catch (erro) {
    // Só o nome do erro: a mensagem pode trazer a URL com a chave.
    console.error("[novos-produtos] falha de rede", erro instanceof Error ? erro.name : "erro");
  }
  if (status) console.error("[novos-produtos] SerpApi respondeu", status);
  if (status === 401) throw new Error("A chave da SerpApi foi recusada. Avise a gestão.");
  if (status === 429) throw new Error("Os créditos de busca da SerpApi acabaram. Avise a gestão.");
  throw new Error("Não foi possível buscar agora. Tente de novo em instantes.");
}
