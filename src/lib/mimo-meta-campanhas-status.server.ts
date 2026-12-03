import { lerConfigMeta } from "@/lib/mimo-meta-ads-api.server";
import type { SituacaoCampanhaMeta } from "@/lib/mimo-meta-campanhas-status";

// https://developers.facebook.com/docs/marketing-api/reference/ad-account/campaigns
const API = "https://graph.facebook.com/v27.0";
const TEMPO_LIMITE_MS = 20_000;
const MAX_PAGINAS = 20;
// O Meta só devolve campanhas arquivadas quando o filtro as pede. DELETED não pode entrar:
// desde dez/2026 o endpoint recusa o pedido inteiro (erro 100, subcódigo 1815001).
const TODOS_STATUS = ["ACTIVE", "PAUSED", "ARCHIVED", "IN_PROCESS", "WITH_ISSUES"];

type CampanhaApi = { id?: string; name?: string; effective_status?: string; stop_time?: string };
type AnuncioApi = { campaign_id?: string; adset?: { end_time?: string } };

const passou = (data: string | undefined, agora: number) => {
  if (!data) return false;
  const ms = Date.parse(data);
  return Number.isFinite(ms) && ms <= agora;
};

/**
 * "Ativa" segue a coluna Veiculação do Gerenciador: campanha ACTIVE, sem término vencido e com
 * pelo menos um anúncio ACTIVE (o status efetivo do anúncio já inclui conjunto e campanha
 * pausados) num conjunto que ainda não terminou.
 */
export function classificarCampanhaMeta(
  campanha: CampanhaApi,
  anunciosAtivos: AnuncioApi[],
  agora: number,
): SituacaoCampanhaMeta {
  switch (campanha.effective_status) {
    case "PAUSED":
      return "desativada";
    case "ARCHIVED":
      return "arquivada";
    case "DELETED":
      return "excluida";
    case "IN_PROCESS":
      return "em_analise";
    case "WITH_ISSUES":
      return "com_problemas";
    case "ACTIVE":
      break;
    default:
      return "desconhecida";
  }
  if (passou(campanha.stop_time, agora)) return "concluida";
  const daCampanha = anunciosAtivos.filter((a) => a.campaign_id === campanha.id);
  if (!daCampanha.length) return "sem_anuncio_ativo";
  return daCampanha.some((a) => !passou(a.adset?.end_time, agora)) ? "ativa" : "concluida";
}

async function lerTudo<T>(
  url: string,
  parametros: URLSearchParams,
  requisitar: typeof fetch,
): Promise<T[]> {
  const itens: T[] = [];
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    // A URL leva a chave: nunca registrar em log nem repassar o erro original.
    const resposta = await requisitar(`${url}?${parametros}`, {
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    }).catch(() => null);
    const corpo = (await resposta?.json().catch(() => null)) as {
      data?: T[];
      paging?: { next?: string; cursors?: { after?: string } };
      error?: { code?: number };
    } | null;
    if (!resposta?.ok || !Array.isArray(corpo?.data)) {
      console.error("mimo meta status", resposta?.status, corpo?.error?.code);
      if (corpo?.error?.code === 190)
        throw new Error("A chave de acesso do Meta é inválida ou venceu.");
      throw new Error("Não foi possível consultar a situação das campanhas no Meta.");
    }
    itens.push(...corpo.data);
    const proximo = corpo.paging?.cursors?.after;
    if (!corpo.paging?.next || !proximo) return itens;
    parametros.set("after", proximo);
  }
  throw new Error("O Meta devolveu campanhas demais para conferir a situação.");
}

export async function buscarSituacaoCampanhasMeta(
  config: { token: string; conta: string },
  agora = Date.now(),
  requisitar: typeof fetch = fetch,
) {
  const conta = `${API}/act_${config.conta}`;
  const [campanhas, anuncios] = await Promise.all([
    lerTudo<CampanhaApi>(
      `${conta}/campaigns`,
      new URLSearchParams({
        fields: "id,name,effective_status,stop_time",
        effective_status: JSON.stringify(TODOS_STATUS),
        limit: "500",
        access_token: config.token,
      }),
      requisitar,
    ),
    lerTudo<AnuncioApi>(
      `${conta}/ads`,
      new URLSearchParams({
        fields: "campaign_id,adset{end_time}",
        effective_status: JSON.stringify(["ACTIVE"]),
        limit: "500",
        access_token: config.token,
      }),
      requisitar,
    ),
  ]);
  return campanhas
    .filter((c) => c.id && /^\d{1,40}$/.test(c.id))
    .map((c) => ({
      id: c.id!,
      nome: (c.name ?? "").slice(0, 300),
      situacao: classificarCampanhaMeta(c, anuncios, agora),
    }));
}

export async function situacaoCampanhasMeta() {
  const config = lerConfigMeta();
  if (!config) return { configurada: false as const, campanhas: [], consultadoEm: null };
  return {
    configurada: true as const,
    campanhas: await buscarSituacaoCampanhasMeta(config),
    consultadoEm: new Date().toISOString(),
  };
}
