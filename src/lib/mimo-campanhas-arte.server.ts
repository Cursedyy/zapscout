import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  arteDaRede,
  avisoSemArte,
  BUCKET_CAMPANHAS,
  redesSemArte,
  type ArteCampanha,
  type CampanhaComArte,
} from "./mimo-campanhas";
import { imagemValida } from "./mimo-central-disparos";

/** Artes de Marketing › Campanhas e a ligação delas com a campanha do mês dos disparos. */
const banco = () => supabaseAdmin as unknown as SupabaseClient;
const hoje = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
/** Antes do início vale a arte do dia de início; depois, a do dia. */
const diaDaArte = (inicio: string) => (inicio > hoje() ? inicio : hoje());

/** Abre o envio de uma arte. Ela só passa a valer quando a campanha é salva. */
export async function prepararArte(empresaId: string, userId: string, mime: string) {
  const path = `${empresaId}/${userId}/${crypto.randomUUID()}.${mime === "image/png" ? "png" : "jpg"}`;
  const r = await banco().storage.from(BUCKET_CAMPANHAS).createSignedUploadUrl(path);
  if (r.error || !r.data?.token) throw Error("Não foi possível preparar o envio da arte.");
  return { path, token: r.data.token };
}

/** Confere pelos bytes só as artes que ainda não estavam gravadas na campanha. */
export async function conferirArtes(
  empresaId: string,
  campanhaId: string | undefined,
  artes: ArteCampanha[],
) {
  let gravadas: ArteCampanha[] = [];
  if (campanhaId) {
    const r = await banco()
      .from("mimo_campanhas_comerciais")
      .select("imagens")
      .eq("empresa_id", empresaId)
      .eq("id", campanhaId)
      .maybeSingle();
    if (r.error) throw Error("Não foi possível conferir as artes da campanha.");
    gravadas = (r.data as { imagens: ArteCampanha[] } | null)?.imagens ?? [];
  }
  for (const a of artes) {
    if (gravadas.some((g) => g.path === a.path)) continue;
    if (!a.path.startsWith(`${empresaId}/`)) throw Error("Arte inválida.");
    const f = await banco().storage.from(BUCKET_CAMPANHAS).download(a.path);
    if (f.error || !f.data) throw Error(`A arte de ${a.nome} não chegou. Envie de novo.`);
    if (!imagemValida(new Uint8Array(await f.data.slice(0, 8).arrayBuffer())))
      throw Error(`A arte de ${a.nome} não é uma imagem JPG ou PNG.`);
  }
}

/** Links temporários, por caminho. Sem link, a tela só avisa que não abriu. */
export async function linksDasArtes(paths: string[]) {
  if (!paths.length) return new Map<string, string>();
  const r = await banco().storage.from(BUCKET_CAMPANHAS).createSignedUrls(paths, 3600);
  return new Map(
    (r.data ?? []).flatMap((l) => (l.path && l.signedUrl ? [[l.path, l.signedUrl]] : [])),
  );
}

export async function redesDaCarteira(empresaId: string) {
  const redes = new Set<string>();
  for (let de = 0; ; de += 1000) {
    const r = await banco()
      .from("mimo_carteira_unidades")
      .select("rede")
      .eq("empresa_id", empresaId)
      .neq("rede", "")
      .order("id")
      .range(de, de + 999);
    if (r.error) throw Error("Não foi possível ler as redes da Carteira.");
    for (const u of r.data as { rede: string }[]) if (u.rede.trim()) redes.add(u.rede.trim());
    if (r.data.length < 1000) break;
  }
  return [...redes].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

async function campanhasPublicadas(empresaId: string) {
  const r = await banco()
    .from("mimo_campanhas_comerciais")
    .select("nome,status,inicio,fim,imagens")
    .eq("empresa_id", empresaId)
    .eq("status", "publicada")
    .gte("fim", hoje());
  if (r.error) throw Error("não foi possível ler as artes de Marketing › Campanhas.");
  return r.data as CampanhaComArte[];
}

export async function redesSemArteNoInicio(empresaId: string, redes: string[], inicio: string) {
  return redesSemArte(await campanhasPublicadas(empresaId), redes, diaDaArte(inicio));
}

/** Barra o início da campanha do mês se alguma loja da fila ficaria sem arte. */
export async function exigirArteMensal(empresaId: string, campanhaId: string, inicio: string) {
  const redes: string[] = [];
  for (let de = 0; ; de += 1000) {
    const r = await banco()
      .from("mimo_prospeccao_envios")
      .select("unidade:mimo_carteira_unidades(rede)")
      .eq("empresa_id", empresaId)
      .eq("campanha_id", campanhaId)
      .eq("estado", "pendente")
      .order("id")
      .range(de, de + 999);
    if (r.error) throw Error("Não foi possível conferir a arte da campanha.");
    const linhas = r.data as unknown as { unidade: { rede: string } | null }[];
    redes.push(...linhas.map((l) => l.unidade?.rede ?? ""));
    if (linhas.length < 1000) break;
  }
  const dia = diaDaArte(inicio);
  const faltam = redesSemArte(await campanhasPublicadas(empresaId), redes, dia);
  if (faltam.length) throw Error(`Não dá para iniciar: ${avisoSemArte(faltam, dia)}`);
}

/** Link da arte de um envio da campanha do mês. Sem arte, falha: nunca sai só o texto. */
export async function arteDoEnvio(empresaId: string, envioId: string) {
  const r = await banco()
    .from("mimo_prospeccao_envios")
    .select("unidade:mimo_carteira_unidades(rede)")
    .eq("empresa_id", empresaId)
    .eq("id", envioId)
    .maybeSingle();
  if (r.error || !r.data) throw Error("não foi possível conferir a rede da loja.");
  const rede = (r.data as unknown as { unidade: { rede: string } | null }).unidade?.rede ?? "";
  const arte = arteDaRede(await campanhasPublicadas(empresaId), rede, hoje());
  if (!arte) throw Error(avisoSemArte([rede.trim() || "lojas sem rede"], hoje()));
  const s = await banco().storage.from(BUCKET_CAMPANHAS).createSignedUrl(arte.path, 600);
  if (s.error || !s.data?.signedUrl) throw Error("não foi possível abrir a arte da campanha.");
  return s.data.signedUrl;
}
