import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  EVENTOS_META,
  MAX_TENTATIVAS_META,
  erroMeta,
  eventoCasavel,
  lerConfigConversoesMeta,
  montarEventoMeta,
  qualificadosPorEscalacao,
  type EventoMeta,
  type LinhaConversaoMeta,
} from "./mimo-meta-conversoes";

const API = "https://graph.facebook.com/v27.0";
const TEMPO_LIMITE_MS = 15_000;
const POR_RODADA = 40;
const PAPEIS = ["administrador", "gestor", "marketing", "lider_marketing"];

type Conversao = LinhaConversaoMeta & {
  empresa_id: string;
  pedido_id: string | null;
  chave: string;
  anuncio_id: string | null;
  status: "pendente" | "enviado" | "erro" | "expirado";
  tentativas: number;
  erro: string | null;
  enviado_em: string | null;
  created_at: string;
  updated_at: string;
};
type Tabela<R> = { Row: R; Insert: Partial<R>; Update: Partial<R>; Relationships: [] };
/** Contrato do SQL preparado (docs/migracoes-preparadas/mimo-meta-conversoes.sql); não altera os tipos gerados. */
type Db = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & { mimo_meta_conversoes: Tabela<Conversao> };
    Functions: Database["public"]["Functions"] & {
      mimo_meta_conversoes_preparar: {
        Args: { _empresa: string; _final8: string | null };
        Returns: number;
      };
    };
  };
};
const cliente = (db: SupabaseClient<Database>) => db as unknown as SupabaseClient<Db>;
const faltaMigracao = (e: { code?: string } | null) =>
  ["42P01", "PGRST205", "PGRST202", "42883"].includes(e?.code ?? "");

async function enviarUm(
  evento: unknown,
  cfg: NonNullable<ReturnType<typeof lerConfigConversoesMeta>>,
) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TEMPO_LIMITE_MS);
  try {
    // redirect "manual": o Workers recusa "error" antes de ir à rede.
    const r = await fetch(`${API}/${cfg.dataset}/events`, {
      method: "POST",
      redirect: "manual",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.token}` },
      body: JSON.stringify({
        data: [evento],
        ...(cfg.teste ? { test_event_code: cfg.teste } : {}),
      }),
    });
    const corpo = await r.json().catch(() => null);
    if (r.ok && Number((corpo as { events_received?: unknown } | null)?.events_received) >= 1)
      return null;
    return erroMeta(corpo, r.status);
  } catch (e) {
    return (e as Error)?.name === "AbortError"
      ? "O Meta não respondeu a tempo."
      : "Falha de rede ao falar com o Meta.";
  } finally {
    clearTimeout(t);
  }
}

/** QualifiedLead de quem foi escalado ao grupo de vendas nos últimos 7 dias (regra em qualificadosPorEscalacao). */
async function qualificarEscalados(db: SupabaseClient<Db>, empresaId: string) {
  const { escalacoesQualificadasMimo } = await import("./mimo-agente-escalacoes.server");
  // Mesma janela do SQL (6 dias e 20 horas): o Meta recusa event_time com mais de 7 dias.
  const desde = new Date(Date.now() - (6 * 24 + 20) * 3_600_000).toISOString();
  const escalacoes = await escalacoesQualificadasMimo(db as unknown as SupabaseClient<Database>, empresaId, desde);
  const ids = [...new Set(escalacoes.map((e) => e.lead_id))];
  const fila: { lead_id: string; evento: string; ctwa_clid: string | null; anuncio_id: string | null }[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const r = await db.from("mimo_meta_conversoes").select("lead_id,evento,ctwa_clid,anuncio_id")
      .eq("empresa_id", empresaId).in("evento", ["LeadSubmitted", "QualifiedLead"]).in("lead_id", ids.slice(i, i + 100));
    if (r.error) throw Error("fila_meta_indisponivel");
    fila.push(...(r.data ?? []));
  }
  const novas = qualificadosPorEscalacao(escalacoes, fila);
  if (!novas.length) return 0;
  const r = await db.from("mimo_meta_conversoes")
    .upsert(novas.map((n) => ({ empresa_id: empresaId, ...n })), { onConflict: "empresa_id,chave", ignoreDuplicates: true })
    .select("id");
  if (r.error) throw Error("fila_meta_indisponivel");
  return r.data?.length ?? 0;
}

/**
 * Monta a fila com os fatos dos últimos 7 dias e envia o que estiver pendente.
 * Roda no job agendado (process-mimo-quentes) e no botão "Enviar agora".
 */
export async function processarConversoesMetaMimo(
  env: Record<string, string | undefined> = process.env,
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = cliente(supabaseAdmin);
  const { data: empresa } = await db
    .from("empresas")
    .select("id,ativa")
    .eq("slug", "mimo")
    .maybeSingle();
  if (!empresa?.ativa) return { situacao: "sem_empresa" as const };
  const cfg = lerConfigConversoesMeta(env);
  const prep = await db.rpc("mimo_meta_conversoes_preparar", {
    _empresa: empresa.id,
    _final8: cfg?.final8 ?? null,
  });
  if (prep.error)
    return {
      situacao: faltaMigracao(prep.error) ? ("falta_migracao" as const) : ("erro_fila" as const),
    };
  // Uma falha aqui não segura o resto da fila; a próxima rodada tenta de novo.
  const novas = (prep.data ?? 0) + (await qualificarEscalados(db, empresa.id).catch(() => 0));
  if (!cfg) return { situacao: "nao_configurado" as const, novas };

  const limite = new Date(Date.now() - 7 * 86_400_000 + 10 * 60_000).toISOString();
  const { data: fila, error } = await db
    .from("mimo_meta_conversoes")
    .select("id,lead_id,evento,ocorrido_em,valor,ctwa_clid,status,tentativas")
    .eq("empresa_id", empresa.id)
    .in("status", ["pendente", "erro"])
    .lt("tentativas", MAX_TENTATIVAS_META)
    .gte("ocorrido_em", limite)
    .order("ocorrido_em")
    .limit(POR_RODADA);
  if (error) return { situacao: "erro_fila" as const };
  if (!fila?.length)
    return { situacao: "ok" as const, novas, enviadas: 0, falhas: 0 };

  const ids = [...new Set(fila.map((f) => f.lead_id))];
  const { data: leads } = await db
    .from("mimo_leads")
    .select("id,telefone_normalizado,nome_contato,email,estado")
    .eq("empresa_id", empresa.id)
    .in("id", ids);
  const porId = new Map((leads ?? []).map((l) => [l.id, l]));
  let enviadas = 0,
    falhas = 0;
  for (const linha of fila) {
    const lead = porId.get(linha.lead_id);
    const agora = new Date().toISOString();
    // Sem telefone nem código do clique o Meta não casa: não adianta tentar de novo.
    const sem = !lead || !eventoCasavel(linha, lead);
    const erro = sem
      ? "Lead sem telefone nem código do clique: o Meta não tem como casar."
      : await enviarUm(
          await montarEventoMeta(
            { ...linha, valor: linha.valor === null ? null : Number(linha.valor) },
            lead,
            cfg,
          ),
          cfg,
        );
    const upd = erro
      ? {
          status: "erro" as const,
          erro,
          tentativas: sem ? MAX_TENTATIVAS_META : linha.tentativas + 1,
          updated_at: agora,
        }
      : {
          status: "enviado" as const,
          erro: null,
          enviado_em: agora,
          tentativas: linha.tentativas + 1,
          updated_at: agora,
        };
    await db
      .from("mimo_meta_conversoes")
      .update(upd)
      .eq("id", linha.id)
      .eq("empresa_id", empresa.id)
      .eq("status", linha.status);
    if (erro) falhas++;
    else enviadas++;
  }
  return { situacao: "ok" as const, novas, enviadas, falhas };
}

/** Quadro do painel: leitura com a sessão de quem pediu (RLS), papéis de marketing e gestão. */
export async function situacaoConversoesMetaMimo(
  db: SupabaseClient<Database>,
  userId: string,
  env: Record<string, string | undefined> = process.env,
) {
  const { exigirMimo } = await import("@/lib/mimo-leads.server");
  const acesso = await exigirMimo(db, userId);
  if (!PAPEIS.includes(acesso.papel)) throw new Error("Acesso negado.");
  const cfg = lerConfigConversoesMeta(env);
  const configuracao = {
    configurada: !!cfg,
    numeroDosAnuncios: !!cfg?.final8,
    modoTeste: !!cfg?.teste,
    tokenProprio: !!env.MIMO_META_CAPI_TOKEN?.trim(),
  };
  const desde = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data, error } = await cliente(db)
    .from("mimo_meta_conversoes")
    .select("evento,status,valor,ctwa_clid,erro,ocorrido_em,enviado_em")
    .eq("empresa_id", acesso.empresaId)
    .gte("ocorrido_em", desde)
    .order("ocorrido_em", { ascending: false })
    .limit(2000);
  if (error)
    return {
      ...configuracao,
      faltaMigracao: faltaMigracao(error),
      eventos: [],
      erros: [],
      comClique: 0,
      ultimoEnvio: null,
    };
  const linhas = data ?? [];
  const eventos = EVENTOS_META.map((evento: EventoMeta) => {
    const d = linhas.filter((l) => l.evento === evento);
    return {
      evento,
      total: d.length,
      enviados: d.filter((l) => l.status === "enviado").length,
      pendentes: d.filter((l) => l.status === "pendente").length,
      erros: d.filter((l) => l.status === "erro").length,
      valorEnviado: d
        .filter((l) => l.status === "enviado")
        .reduce((s, l) => s + Number(l.valor ?? 0), 0),
    };
  });
  const erros = [
    ...new Set(linhas.filter((l) => l.status === "erro" && l.erro).map((l) => l.erro as string)),
  ].slice(0, 5);
  const ultimoEnvio =
    linhas
      .map((l) => l.enviado_em)
      .filter((v): v is string => !!v)
      .sort()
      .at(-1) ?? null;
  return {
    ...configuracao,
    faltaMigracao: false,
    eventos,
    erros,
    comClique: linhas.filter((l) => l.ctwa_clid).length,
    ultimoEnvio,
  };
}
