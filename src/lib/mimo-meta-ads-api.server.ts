import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { exigirMimo } from "@/lib/mimo-leads.server";
import { campanhasDesativadas, somenteCaptadas } from "@/lib/mimo-meta-captacao.server";
import { lerPaginasComerciais } from "@/lib/mimo-comercial-paginacao";
import { separarDoBanco } from "@/lib/mimo-meta-ads-sobreposicao.server";
import {
  chaveMeta,
  parseData,
  sha256Hex,
  META_MAX_LINHAS,
  type LinhaMeta,
} from "@/lib/mimo-meta-ads";

// https://developers.facebook.com/docs/marketing-api/insights
const API = "https://graph.facebook.com/v27.0";
const CAMPOS =
  "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,reach,inline_link_clicks,actions,account_currency,date_start,date_stop";
// O Meta revisa números recentes; reler 30 dias mantém o histórico recente correto.
const DIAS_RELIDOS = 30;
const INTERVALO_AUTOMATICO_MS = 6 * 3_600_000;
const LINHAS_POR_PAGINA = 500;
const TEMPO_LIMITE_MS = 30_000;
const INTERVALO_MINIMO_MS = 5 * 60_000;
// ponytail: trava por instância do servidor; usar registro no banco se houver várias instâncias.
let ultimaTentativa = 0;
export const NOME_IMPORTACAO_API = "Meta Ads (conexão automática)";
/** Autor das importações feitas pelo job agendado: nenhum usuário (a coluna não aceita nulo). */
export const AUTOR_AUTOMATICO_META = "00000000-0000-0000-0000-000000000000";
// Folga para o job das 6 h não cair alguns segundos antes do prazo e só rodar na hora seguinte.
const FOLGA_AUTOMATICA_MS = 10 * 60_000;
const PAPEIS = ["administrador", "gestor", "marketing", "lider_marketing"];

export type LinhaApi = Partial<
  Record<
    | "campaign_id"
    | "campaign_name"
    | "adset_id"
    | "adset_name"
    | "ad_id"
    | "ad_name"
    | "spend"
    | "impressions"
    | "reach"
    | "inline_link_clicks"
    | "account_currency"
    | "date_start"
    | "date_stop",
    string
  >
> & { actions?: { action_type: string; value: string }[] };

export function lerConfigMeta(env: Record<string, string | undefined> = process.env) {
  const token = env.MIMO_META_ADS_TOKEN?.trim();
  const conta = env.MIMO_META_ADS_CONTA?.trim().replace(/^act_/, "");
  return token && conta && /^\d+$/.test(conta) ? { token, conta } : null;
}

const numero = (v: string | undefined) => {
  if (v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0)
    throw new Error("O Meta devolveu um número inválido. Nada foi gravado.");
  return n;
};

export function converterLinhaMeta(l: LinhaApi, linha: number): LinhaMeta {
  if (l.account_currency && l.account_currency !== "BRL")
    throw new Error("A conta de anúncios não está em reais (BRL). Nada foi gravado.");
  const data_inicio = parseData(l.date_start ?? "");
  const data_fim = parseData(l.date_stop ?? "");
  if (!data_inicio || !data_fim || !l.campaign_name)
    throw new Error("O Meta devolveu uma linha incompleta. Nada foi gravado.");
  const id = (v: string | undefined) => (v && /^\d{1,40}$/.test(v) ? v : "");
  const base = {
    campanha_id: id(l.campaign_id),
    conjunto_id: id(l.adset_id),
    anuncio_id: id(l.ad_id),
    campanha: l.campaign_name.slice(0, 300),
    conjunto: (l.adset_name ?? "").slice(0, 300),
    anuncio: (l.ad_name ?? "").slice(0, 300),
    data_inicio,
    data_fim,
  };
  const leads = l.actions?.find((a) => a.action_type === "lead");
  const gasto = numero(l.spend);
  return {
    linha,
    chave: chaveMeta(base),
    ...base,
    investimento: gasto === null ? null : Math.round(gasto * 100) / 100,
    impressoes: numero(l.impressions),
    alcance: numero(l.reach),
    cliques: numero(l.inline_link_clicks),
    leads_meta: numero(leads?.value),
  };
}

function mensagemErroMeta(codigo: number | undefined) {
  if (codigo === 190)
    return "A chave de acesso do Meta é inválida ou venceu. Gere uma nova e atualize o segredo.";
  if (codigo === 4 || codigo === 17)
    return "O Meta limitou as consultas. Tente novamente mais tarde.";
  if (codigo === 10 || codigo === 100 || codigo === 200)
    return "O Meta recusou o acesso à conta de anúncios. Confira o número da conta e a permissão de leitura (ads_read).";
  return "Não foi possível consultar o Meta Ads. Tente novamente mais tarde.";
}

const diaSaoPaulo = (ms: number) =>
  new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

export async function buscarInsightsMeta(
  config: { token: string; conta: string },
  agora = Date.now(),
  requisitar: typeof fetch = fetch,
): Promise<LinhaMeta[]> {
  const parametros = new URLSearchParams({
    level: "ad",
    time_increment: "1",
    fields: CAMPOS,
    limit: String(LINHAS_POR_PAGINA),
    time_range: JSON.stringify({
      since: diaSaoPaulo(agora - (DIAS_RELIDOS - 1) * 86_400_000),
      until: diaSaoPaulo(agora),
    }),
    access_token: config.token,
  });
  const linhas: LinhaMeta[] = [];
  for (;;) {
    // A URL leva a chave: nunca registrar em log nem repassar o erro original.
    const resposta = await requisitar(`${API}/act_${config.conta}/insights?${parametros}`, {
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    }).catch(() => null);
    const corpo = (await resposta?.json().catch(() => null)) as {
      data?: LinhaApi[];
      paging?: { next?: string; cursors?: { after?: string } };
      error?: { code?: number };
    } | null;
    if (!resposta?.ok || !Array.isArray(corpo?.data)) {
      console.error("mimo meta api", resposta?.status, corpo?.error?.code);
      throw new Error(mensagemErroMeta(corpo?.error?.code));
    }
    for (const item of corpo.data) linhas.push(converterLinhaMeta(item, linhas.length + 1));
    if (linhas.length > META_MAX_LINHAS)
      throw new Error("O Meta devolveu linhas demais. Nada foi gravado.");
    if (!corpo.paging?.next) return linhas;
    const proximo = corpo.paging.cursors?.after;
    // Devolver parte dos dados como se fosse tudo esconderia investimento.
    if (!proximo || proximo === parametros.get("after"))
      throw new Error("O Meta devolveu uma paginação incompleta. Nada foi gravado.");
    parametros.set("after", proximo);
  }
}

export async function situacaoConexaoMeta(db: SupabaseClient<Database>, userId: string) {
  const acesso = await exigirMimo(db, userId);
  const { data, error } = await db
    .from("mimo_meta_ads_importacoes")
    .select("created_at")
    .eq("empresa_id", acesso.empresaId)
    .eq("arquivo_nome", NOME_IMPORTACAO_API)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Não foi possível conferir a conexão com o Meta Ads.");
  const ultima = data?.created_at ?? null;
  const podeAtualizar = PAPEIS.includes(acesso.papel);
  const configurada = lerConfigMeta() !== null;
  return {
    acesso,
    configurada,
    podeAtualizar,
    ultima,
    vencida:
      configurada &&
      podeAtualizar &&
      (!ultima || Date.now() - Date.parse(ultima) > INTERVALO_AUTOMATICO_MS),
  };
}

/** Busca no Meta só o que pode ser gravado: campanhas captadas e sem somar em dobro com planilhas. */
async function linhasParaGravar(
  db: SupabaseClient<Database>,
  empresaId: string,
  config: { token: string; conta: string },
) {
  const desativadas = await campanhasDesativadas(db, empresaId);
  const recebidas = somenteCaptadas(await buscarInsightsMeta(config), desativadas).map(
    ({ linha: _l, ...l }) => l,
  );
  const { livres: linhas, sobrepostas } = await separarDoBanco(db, empresaId, recebidas);
  // O horário entra no resumo para permitir reler os mesmos números; a chave por linha evita soma em dobro.
  const hash = await sha256Hex(JSON.stringify(linhas) + new Date().toISOString());
  return { linhas, sobrepostas, hash };
}

/**
 * Atualização sem ninguém com o painel aberto: roda no job de 5 minutos (process-mimo-recuperacao).
 * Só consulta o Meta quando a última importação passou de 6 h, e apenas no começo de cada hora, para
 * uma falha (chave vencida, limite do Meta) não virar uma consulta a cada 5 minutos.
 * Grava direto com a service_role: a RPC mimo_importar_meta_ads exige um usuário logado.
 */
export async function sincronizarMetaAdsAutomatico(
  db: SupabaseClient<Database>,
  agora = Date.now(),
  env: Record<string, string | undefined> = process.env,
) {
  const config = lerConfigMeta(env);
  if (!config) return "nao_configurado" as const;
  if (new Date(agora).getUTCMinutes() >= 5) return "aguardando" as const;
  const empresa = await db.from("empresas").select("id,ativa").eq("slug", "mimo").maybeSingle();
  if (empresa.error) throw new Error("meta_ads_empresa");
  if (!empresa.data?.ativa) return "sem_empresa" as const;
  const empresaId = empresa.data.id;
  const ultima = await db
    .from("mimo_meta_ads_importacoes")
    .select("created_at")
    .eq("empresa_id", empresaId)
    .eq("arquivo_nome", NOME_IMPORTACAO_API)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (ultima.error) throw new Error("meta_ads_ultima");
  if (
    ultima.data &&
    agora - Date.parse(ultima.data.created_at) < INTERVALO_AUTOMATICO_MS - FOLGA_AUTOMATICA_MS
  )
    return "em_dia" as const;

  const { linhas, hash } = await linhasParaGravar(db, empresaId, config);
  if (!linhas.length) return "sem_dados" as const;
  const inicio = linhas.reduce((m, l) => (l.data_inicio < m ? l.data_inicio : m), linhas[0].data_inicio);
  const fim = linhas.reduce((m, l) => (l.data_fim > m ? l.data_fim : m), linhas[0].data_fim);
  const existentes = await lerPaginasComerciais<{ chave: string }>((de, ate) =>
    db
      .from("mimo_meta_ads_metricas")
      .select("chave", { count: "exact" })
      .eq("empresa_id", empresaId)
      .gte("data_inicio", inicio)
      .lte("data_fim", fim)
      .order("id")
      .range(de, ate),
  );
  const chaves = new Set(existentes.map((e) => e.chave));
  const atualizadas = linhas.filter((l) => chaves.has(l.chave)).length;
  const importacao = await db
    .from("mimo_meta_ads_importacoes")
    .insert({
      empresa_id: empresaId,
      importado_por: AUTOR_AUTOMATICO_META,
      arquivo_nome: NOME_IMPORTACAO_API,
      arquivo_sha256: hash,
      linhas_total: linhas.length,
      linhas_novas: linhas.length - atualizadas,
      linhas_atualizadas: atualizadas,
      periodo_inicio: inicio,
      periodo_fim: fim,
    })
    .select("id")
    .single();
  if (importacao.error) throw new Error("meta_ads_importacao");
  const atualizadoEm = new Date(agora).toISOString();
  // Um único comando: ou todas as linhas entram, ou nenhuma.
  const { error } = await db.from("mimo_meta_ads_metricas").upsert(
    linhas.map((l) => ({
      ...l,
      empresa_id: empresaId,
      importacao_id: importacao.data.id,
      updated_at: atualizadoEm,
    })),
    { onConflict: "empresa_id,chave" },
  );
  if (error) {
    console.error("mimo meta automatico", error.code);
    // Sem apagar, o painel diria "atualizado agora" e o job só tentaria de novo em 6 h.
    await db.from("mimo_meta_ads_importacoes").delete().eq("id", importacao.data.id);
    throw new Error("meta_ads_gravacao");
  }
  return { novas: linhas.length - atualizadas, atualizadas };
}

export async function sincronizarMetaAds(db: SupabaseClient<Database>, userId: string) {
  const { acesso, podeAtualizar } = await situacaoConexaoMeta(db, userId);
  if (!podeAtualizar) throw new Error("Somente administração, gestão e marketing podem atualizar.");
  const config = lerConfigMeta();
  if (!config) throw new Error("A conexão com o Meta Ads ainda não foi configurada.");
  if (Date.now() - ultimaTentativa < INTERVALO_MINIMO_MS)
    throw new Error("O Meta Ads foi consultado há pouco. Aguarde alguns minutos.");
  ultimaTentativa = Date.now();
  const { linhas, sobrepostas, hash } = await linhasParaGravar(db, acesso.empresaId, config);
  if (!linhas.length) return { novas: 0, atualizadas: 0, semCodigos: false, sobrepostas };
  const { data, error } = await db.rpc("mimo_importar_meta_ads", {
    _empresa: acesso.empresaId,
    _nome: NOME_IMPORTACAO_API,
    _sha256: hash,
    _linhas: linhas as unknown as Json,
    _erros: [] as unknown as Json,
    _total: linhas.length,
  });
  if (error) {
    console.error("mimo meta sync", error.code);
    throw new Error("Não foi possível gravar os dados do Meta. Nada foi alterado.");
  }
  const resultado = data as { id: string; novas: number; atualizadas: number };
  // Banco sem a atualização dos códigos grava a linha, mas descarta o ID que liga lead e anúncio.
  const comCodigo = await db
    .from("mimo_meta_ads_metricas")
    .select("id", { count: "exact", head: true })
    .eq("empresa_id", acesso.empresaId)
    .eq("importacao_id", resultado.id)
    .neq("anuncio_id" as "anuncio", "");
  const semCodigos = linhas.some((l) => l.anuncio_id) && (!!comCodigo.error || !comCodigo.count);
  return { novas: resultado.novas, atualizadas: resultado.atualizadas, semCodigos, sobrepostas };
}
