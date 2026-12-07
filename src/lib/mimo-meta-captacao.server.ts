import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { exigirMimo } from "@/lib/mimo-leads.server";
import type { SituacaoCampanhaMeta } from "@/lib/mimo-meta-campanhas-status";
import { lerPaginasComerciais } from "./mimo-comercial-paginacao";

/** Tabela de docs/migracoes-preparadas/mimo-meta-campanhas-desativadas.sql (tipos ainda não gerados). */
const TABELA = "mimo_meta_campanhas_desativadas";
const PAPEIS = ["administrador", "gestor", "marketing", "lider_marketing"];
const semTipos = (db: SupabaseClient<Database>) => db as unknown as SupabaseClient;
const faltaTabela = (e: { code?: string } | null) => ["42P01", "PGRST205"].includes(e?.code ?? "");

type Desativada = { campanha_id: string; nome: string };

/** null = atualização do banco ainda não aplicada (todas as campanhas seguem captadas). */
async function lerDesativadas(db: SupabaseClient<Database>, empresaId: string) {
  let ausente = false;
  const itens = await lerPaginasComerciais<Desativada>(async (de, ate) => {
    const r = await semTipos(db)
      .from(TABELA)
      .select("campanha_id,nome", { count: "exact" })
      .eq("empresa_id", empresaId)
      .order("campanha_id")
      .range(de, ate);
    if (!faltaTabela(r.error)) return r;
    ausente = true;
    return { data: [], count: 0, error: null };
  });
  return ausente ? null : itens;
}

export async function campanhasDesativadas(db: SupabaseClient<Database>, empresaId: string) {
  return new Set((await lerDesativadas(db, empresaId))?.map((d) => d.campanha_id));
}

/** Tira as linhas das campanhas desativadas. A chave é início|fim|campanha|conjunto|anúncio. */
export function somenteCaptadas<T extends { chave: string }>(linhas: T[], desativadas: Set<string>) {
  return desativadas.size ? linhas.filter((l) => !desativadas.has(l.chave.split("|")[2])) : linhas;
}

async function exigirGestaoMeta(db: SupabaseClient<Database>, userId: string) {
  const acesso = await exigirMimo(db, userId);
  if (!PAPEIS.includes(acesso.papel))
    throw new Error("Somente administração, gestão e marketing podem escolher as campanhas.");
  return acesso;
}

export async function listarCaptacao(db: SupabaseClient<Database>, userId: string) {
  const acesso = await exigirGestaoMeta(db, userId);
  const { situacaoCampanhasMeta } = await import("@/lib/mimo-meta-campanhas-status.server");
  const [desativadas, meta] = await Promise.all([
    lerDesativadas(db, acesso.empresaId),
    situacaoCampanhasMeta().catch(() => null),
  ]);
  const fora = new Set(desativadas?.map((d) => d.campanha_id));
  const noMeta = new Set(meta?.campanhas.map((c) => c.id));
  const campanhas = [
    ...(meta?.campanhas ?? []),
    // Continua na lista mesmo se sumir do Meta, para poder reativar.
    ...(desativadas ?? [])
      .filter((d) => !noMeta.has(d.campanha_id))
      .map((d) => ({
        id: d.campanha_id,
        nome: d.nome,
        situacao: "desconhecida" as SituacaoCampanhaMeta,
      })),
  ].map((c) => ({ ...c, captar: !fora.has(c.id) }));
  campanhas.sort(
    (a, b) =>
      Number(b.situacao === "ativa") - Number(a.situacao === "ativa") ||
      a.nome.localeCompare(b.nome, "pt-BR"),
  );
  return { campanhas, faltaBanco: desativadas === null, falhaMeta: meta === null };
}

export async function definirCaptacao(
  db: SupabaseClient<Database>,
  userId: string,
  campanha: { id: string; nome: string; captar: boolean },
) {
  const { empresaId } = await exigirGestaoMeta(db, userId);
  const tabela = semTipos(db).from(TABELA);
  const { error } = campanha.captar
    ? await tabela.delete().eq("empresa_id", empresaId).eq("campanha_id", campanha.id)
    : await tabela.insert({
        empresa_id: empresaId,
        campanha_id: campanha.id,
        nome: campanha.nome,
        desativada_por: userId,
      });
  if (!error || error.code === "23505") return; // 23505: já estava desativada
  if (faltaTabela(error)) throw new Error("Falta aplicar a atualização do banco.");
  console.error("mimo meta captacao", error.code);
  throw new Error("Não foi possível salvar a escolha da campanha.");
}
