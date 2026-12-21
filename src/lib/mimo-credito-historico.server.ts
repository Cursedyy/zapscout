import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { decideAnaliseCredito, type PapelMimo } from "./mimo-acesso";
import {
  BUCKET_ANALISE_CREDITO,
  EXTENSAO_MIME,
  MIGRACAO_CREDITO_PENDENTE,
  comAprovadoresVigentes,
  etapasCopiaSchema,
  eventoAnaliseSchema,
  mensagemErroCredito,
  migracaoCreditoAusente,
  migracaoEtapasAusente,
  mimePorAssinatura,
  resumirClientes,
  situacaoAnaliseSchema,
  type AnaliseComEventos,
  type ClienteCredito,
  type EventoAnalise,
  anularAnaliseSchema,
  decidirAnaliseSchema,
  decidirEtapaSchema,
  prepararAnexoSchema,
  registrarAnaliseSchema,
  salvarFluxoSchema,
} from "./mimo-credito-historico";

/**
 * Regras de servidor do histórico de análise de crédito. Toda chamada já chega com o acesso MiMo
 * verificado (empresa fixa e vínculo ativo); aqui reconferimos o papel de cada ação antes de tocar
 * no banco. Leituras usam o cliente do próprio usuário (RLS); escritas usam o service_role só para
 * chamar as RPCs da 0077, que repetem a checagem de papel no banco. Tabelas fora dos tipos gerados.
 */
export type AcessoCredito = { empresaId: string; papel: PapelMimo; usuarioId: string };
// Clientes sem tipos: as tabelas da 0077 não estão em types.ts.
type Db = SupabaseClient;

export class MigracaoCreditoPendente extends Error {
  constructor() {
    super(MIGRACAO_CREDITO_PENDENTE);
  }
}

export function exigirVerCredito(a: AcessoCredito) {
  // Consulta, validação e decisão são do financeiro; o vendedor só pede a análise.
  if (!decideAnaliseCredito(a.papel))
    throw Error("A análise de crédito é do financeiro. Vendedores só enviam o pedido de análise.");
}
export function exigirDecidirCredito(a: AcessoCredito) {
  exigirVerCredito(a);
  if (!decideAnaliseCredito(a.papel))
    throw Error("Só administração, gestão e administrativo registram a decisão de crédito.");
}

const COLUNAS_SITUACAO =
  "id,documento,cliente_nome,arquivo_nome,arquivo_mime,arquivo_tamanho,observacao,registrado_por_nome,registrado_em,versao,decisao,limite_centavos,condicao,decidido_por_nome,decidido_em,anulada_motivo,anulada_por_nome,anulada_em";
const COLUNAS_ETAPAS = ",etapas,etapa_atual";
const COLUNAS_EVENTO =
  "analise_id,versao,tipo,decisao,limite_centavos,condicao,motivo,ator_nome,ator_papel,criado_em";

type Resposta = { data: unknown; error: { code?: string; message?: string } | null };
/** Lê com as colunas das etapas; sem a migração das etapas, repete a leitura sem elas. */
async function comEtapas(ler: (extra: string) => PromiseLike<Resposta>): Promise<Resposta> {
  const r = await ler(COLUNAS_ETAPAS);
  if (r.error && !migracaoCreditoAusente(r.error) && migracaoEtapasAusente(r.error)) return ler("");
  return r;
}

/** Fluxo de etapas vigente (RLS de quem lê); null sem fluxo ou antes da migração das etapas. */
export type FluxoSalvo = { versao: number; etapas: { nome: string; aprovadores: string[] }[] };
const fluxoSalvoSchema = z.object({
  versao: z.number(),
  etapas: z.array(z.object({ nome: z.string(), aprovadores: z.array(z.string()) })),
});
async function lerFluxo(db: Db, empresaId: string): Promise<FluxoSalvo | null | "ausente"> {
  const r = await db
    .from("mimo_credito_fluxo")
    .select("versao,etapas")
    .eq("empresa_id", empresaId)
    .maybeSingle();
  if (r.error) {
    if (migracaoEtapasAusente(r.error)) return "ausente";
    throw Error("Não foi possível carregar as etapas de aprovação.");
  }
  return r.data ? fluxoSalvoSchema.parse(r.data) : null;
}
/** Nomes das etapas do fluxo vigente, para avisar quem anexa; null sem etapas. */
async function nomesEtapas(db: Db, empresaId: string) {
  const f = await lerFluxo(db, empresaId);
  return f && f !== "ausente" && f.etapas.length ? f.etapas.map((e) => e.nome) : null;
}
/** Fluxo atual com os nomes (service_role, depois do acesso conferido); null sem fluxo ou sem admin. */
async function fluxoComNomes(admin: Db | undefined, empresaId: string) {
  if (!admin) return null;
  const r = await admin.rpc("mimo_credito_fluxo_copia", { _empresa: empresaId });
  // Falha só na exibição: a análise mostra a cópia gravada; a decisão é conferida no banco.
  return r.error ? null : etapasCopiaSchema.parse(r.data ?? null);
}

export type ListaCredito =
  | { pendente: true; mensagem: string }
  | {
      pendente: false;
      podeDecidir: boolean;
      /** Etapas do fluxo vigente: análises novas seguem por elas (null = decisão única). */
      etapasFluxo: string[] | null;
      clientes: ClienteCredito[];
    };

export async function listarClientesCredito(
  db: Db,
  a: AcessoCredito,
  admin?: Db,
): Promise<ListaCredito> {
  exigirVerCredito(a);
  const r = await comEtapas((extra) =>
    db
      .from("mimo_analises_credito_situacao")
      .select(COLUNAS_SITUACAO + extra)
      .eq("empresa_id", a.empresaId)
      .order("registrado_em", { ascending: false })
      .limit(5000),
  );
  if (r.error) {
    if (migracaoCreditoAusente(r.error))
      return { pendente: true, mensagem: MIGRACAO_CREDITO_PENDENTE };
    throw Error("Não foi possível carregar as análises de crédito.");
  }
  const analises = comAprovadoresVigentes(
    z.array(situacaoAnaliseSchema).parse(r.data ?? []),
    await fluxoComNomes(admin, a.empresaId),
  );
  return {
    pendente: false,
    podeDecidir: decideAnaliseCredito(a.papel),
    etapasFluxo: await nomesEtapas(db, a.empresaId),
    clientes: resumirClientes(analises),
  };
}

export type HistoricoCredito =
  | { pendente: true; mensagem: string }
  | {
      pendente: false;
      podeDecidir: boolean;
      /** Quem consulta: decide a etapa se for aprovador dela. */
      usuarioId: string;
      etapasFluxo: string[] | null;
      documento: string;
      analises: AnaliseComEventos[];
    };

export async function historicoCliente(
  db: Db,
  a: AcessoCredito,
  documento: string,
  admin?: Db,
): Promise<HistoricoCredito> {
  exigirVerCredito(a);
  const r = await comEtapas((extra) =>
    db
      .from("mimo_analises_credito_situacao")
      .select(COLUNAS_SITUACAO + extra)
      .eq("empresa_id", a.empresaId)
      .eq("documento", documento)
      .order("registrado_em", { ascending: false })
      .limit(500),
  );
  if (r.error) {
    if (migracaoCreditoAusente(r.error))
      return { pendente: true, mensagem: MIGRACAO_CREDITO_PENDENTE };
    throw Error("Não foi possível carregar o histórico do cliente.");
  }
  const analises = comAprovadoresVigentes(
    z.array(situacaoAnaliseSchema).parse(r.data ?? []),
    await fluxoComNomes(admin, a.empresaId),
  );
  const eventos: EventoAnalise[] = [];
  if (analises.length) {
    const e = await comEtapas((extra) =>
      db
        .from("mimo_analises_credito_eventos")
        .select(COLUNAS_EVENTO + (extra ? ",etapa,etapa_resultado" : ""))
        .eq("empresa_id", a.empresaId)
        .in(
          "analise_id",
          analises.map((x) => x.id),
        )
        .order("versao", { ascending: true }),
    );
    if (e.error) throw Error("Não foi possível carregar o histórico do cliente.");
    eventos.push(...z.array(eventoAnaliseSchema).parse(e.data ?? []));
  }
  return {
    pendente: false,
    podeDecidir: decideAnaliseCredito(a.papel),
    usuarioId: a.usuarioId,
    etapasFluxo: await nomesEtapas(db, a.empresaId),
    documento,
    analises: analises.map((x) => ({
      ...x,
      eventos: eventos.filter((ev) => ev.analise_id === x.id),
    })),
  };
}

const caminhoArquivo = (
  empresa: string,
  documento: string,
  id: string,
  mime: keyof typeof EXTENSAO_MIME,
) => `${empresa}/${documento}/${id}.${EXTENSAO_MIME[mime]}`;

/** URL assinada de upload para o bucket privado; o arquivo só vale depois do registro. */
export async function prepararAnexo(
  admin: Db,
  a: AcessoCredito,
  entrada: z.input<typeof prepararAnexoSchema>,
) {
  exigirVerCredito(a);
  const d = prepararAnexoSchema.parse(entrada);
  const id = crypto.randomUUID();
  const path = caminhoArquivo(a.empresaId, d.documento, id, d.mime);
  const s = await admin.storage.from(BUCKET_ANALISE_CREDITO).createSignedUploadUrl(path);
  if (s.error || !s.data?.token) {
    if (migracaoCreditoAusente({ message: s.error?.message })) throw new MigracaoCreditoPendente();
    throw Error("Não foi possível preparar o envio do arquivo.");
  }
  return { id, path, token: s.data.token };
}

export async function registrarAnalise(
  admin: Db,
  a: AcessoCredito,
  entrada: z.input<typeof registrarAnaliseSchema>,
) {
  exigirVerCredito(a);
  const d = registrarAnaliseSchema.parse(entrada);
  if (
    !decideAnaliseCredito(a.papel) &&
    (d.decisao !== "aguardando_decisao" || d.limite !== null || d.condicao !== null)
  )
    throw Error("Só administração, gestão e administrativo registram a decisão de crédito.");
  const path = caminhoArquivo(a.empresaId, d.documento, d.id, d.mime);
  const storage = admin.storage.from(BUCKET_ANALISE_CREDITO);
  const ja = async () =>
    !!(
      await admin
        .from("mimo_analises_credito")
        .select("id")
        .eq("id", d.id)
        .eq("empresa_id", a.empresaId)
        .maybeSingle()
    ).data;
  const descartar = async () => {
    // Nunca apaga o arquivo de uma análise já registrada (repetição depois de sucesso).
    if (!(await ja())) await storage.remove([path]);
  };
  // Confere os bytes enviados: tipo real e tamanho declarados precisam bater.
  const baixado = await storage.download(path);
  if (baixado.error || !baixado.data) {
    if (migracaoCreditoAusente({ message: baixado.error?.message }))
      throw new MigracaoCreditoPendente();
    throw Error("Arquivo não encontrado. Envie de novo.");
  }
  const bytes = new Uint8Array(await baixado.data.arrayBuffer());
  if (bytes.length !== d.tamanho || mimePorAssinatura(bytes) !== d.mime) {
    await descartar();
    throw Error("O arquivo precisa ser um PDF, JPG ou PNG de verdade (até 10 MB).");
  }
  const r = await admin.rpc("mimo_credito_registrar", {
    _empresa: a.empresaId,
    _ator: a.usuarioId,
    _id: d.id,
    _documento: d.documento,
    _cliente_nome: d.clienteNome,
    _arquivo_nome: d.arquivoNome,
    _mime: d.mime,
    _tamanho: d.tamanho,
    _observacao: d.observacao,
    _decisao: d.decisao,
    _limite: d.limite,
    _condicao: d.condicao,
  });
  if (r.error) {
    await descartar();
    if (migracaoCreditoAusente(r.error)) throw new MigracaoCreditoPendente();
    if (r.error.code === "23505") throw Error("Esta análise já foi registrada.");
    throw Error(mensagemErroCredito(r.error.message, "Não foi possível registrar a análise."));
  }
  return { id: d.id };
}

export async function decidirAnalise(
  admin: Db,
  a: AcessoCredito,
  entrada: z.input<typeof decidirAnaliseSchema>,
) {
  exigirDecidirCredito(a);
  const d = decidirAnaliseSchema.parse(entrada);
  const r = await admin.rpc("mimo_credito_decidir", {
    _empresa: a.empresaId,
    _ator: a.usuarioId,
    _id: d.id,
    _versao: d.versao,
    _decisao: d.decisao,
    _limite: d.limite,
    _condicao: d.condicao,
  });
  if (r.error) {
    if (migracaoCreditoAusente(r.error)) throw new MigracaoCreditoPendente();
    throw Error(mensagemErroCredito(r.error.message, "Não foi possível registrar a decisão."));
  }
  return { ok: true };
}

export async function decidirEtapa(
  admin: Db,
  a: AcessoCredito,
  entrada: z.input<typeof decidirEtapaSchema>,
) {
  exigirDecidirCredito(a);
  const d = decidirEtapaSchema.parse(entrada);
  const r = await admin.rpc("mimo_credito_decidir_etapa", {
    _empresa: a.empresaId,
    _ator: a.usuarioId,
    _id: d.id,
    _versao: d.versao,
    _etapa: d.etapa,
    _resultado: d.resultado,
    _limite: d.limite,
    _condicao: d.condicao,
  });
  if (r.error) {
    if (migracaoEtapasAusente(r.error)) throw Error(MIGRACAO_ETAPAS_PENDENTE);
    throw Error(mensagemErroCredito(r.error.message, "Não foi possível registrar a decisão."));
  }
  return { ok: true };
}

export const MIGRACAO_ETAPAS_PENDENTE =
  "As etapas de aprovação ainda não foram ativadas no banco (migração das etapas pendente). Avise a administração.";
const PAPEIS_APROVADORES = ["administrador", "gestor", "administrativo"] as const;
const editaFluxo = (papel: string) => papel === "administrador" || papel === "gestor";

export type FluxoCredito =
  | { disponivel: false; podeEditar: boolean; mensagem: string }
  | {
      disponivel: true;
      podeEditar: boolean;
      versao: number;
      etapas: { nome: string; aprovadores: { id: string; nome: string }[] }[];
      /** Quem pode ser aprovador (só para quem edita). */
      candidatos: { id: string; nome: string; papel: string }[];
    };

/** Fluxo de etapas com os nomes. Os nomes vêm pelo service_role depois do acesso conferido. */
export async function fluxoCredito(db: Db, admin: Db, a: AcessoCredito): Promise<FluxoCredito> {
  exigirVerCredito(a);
  const f = await lerFluxo(db, a.empresaId);
  const podeEditar = editaFluxo(a.papel);
  if (f === "ausente") return { disponivel: false, podeEditar, mensagem: MIGRACAO_ETAPAS_PENDENTE };
  const membros = podeEditar
    ? await admin
        .from("empresa_membros")
        .select("user_id,papel")
        .eq("empresa_id", a.empresaId)
        .eq("ativo", true)
        .in("papel", [...PAPEIS_APROVADORES])
    : { data: [], error: null };
  if (membros.error) throw Error("Não foi possível carregar os aprovadores.");
  const lista = z.array(z.object({ user_id: z.string(), papel: z.string() })).parse(membros.data);
  const ids = [
    ...new Set([
      ...lista.map((m) => m.user_id),
      ...(f?.etapas ?? []).flatMap((e) => e.aprovadores),
    ]),
  ];
  const perfis = ids.length
    ? await admin.from("profiles").select("id,nome").in("id", ids)
    : { data: [], error: null };
  if (perfis.error) throw Error("Não foi possível carregar os aprovadores.");
  const nomes = new Map(
    z
      .array(z.object({ id: z.string(), nome: z.string().nullable() }))
      .parse(perfis.data)
      .map((p) => [p.id, p.nome?.trim() || "Membro MiMo"]),
  );
  const nome = (id: string) => nomes.get(id) ?? "Membro MiMo";
  return {
    disponivel: true,
    podeEditar,
    versao: f?.versao ?? 0,
    etapas: (f?.etapas ?? []).map((e) => ({
      nome: e.nome,
      aprovadores: e.aprovadores.map((id) => ({ id, nome: nome(id) })),
    })),
    candidatos: lista
      .map((m) => ({ id: m.user_id, nome: nome(m.user_id), papel: m.papel }))
      .sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR")),
  };
}

export async function salvarFluxo(
  admin: Db,
  a: AcessoCredito,
  entrada: z.input<typeof salvarFluxoSchema>,
) {
  exigirVerCredito(a);
  if (!editaFluxo(a.papel))
    throw Error("Só administração e gestão definem as etapas de aprovação.");
  const d = salvarFluxoSchema.parse(entrada);
  const r = await admin.rpc("mimo_credito_fluxo_salvar", {
    _empresa: a.empresaId,
    _ator: a.usuarioId,
    _versao: d.versao,
    _etapas: d.etapas,
  });
  if (r.error) {
    if (migracaoEtapasAusente(r.error)) throw Error(MIGRACAO_ETAPAS_PENDENTE);
    if (r.error.message?.includes("CONFLITO_VERSAO"))
      throw Error(
        "Outra pessoa alterou as etapas agora. A tela foi atualizada; confira e salve de novo.",
      );
    throw Error(mensagemErroCredito(r.error.message, "Não foi possível salvar as etapas."));
  }
  return { ok: true };
}

export async function anularAnalise(
  admin: Db,
  a: AcessoCredito,
  entrada: z.input<typeof anularAnaliseSchema>,
) {
  exigirDecidirCredito(a);
  const d = anularAnaliseSchema.parse(entrada);
  const r = await admin.rpc("mimo_credito_anular", {
    _empresa: a.empresaId,
    _ator: a.usuarioId,
    _id: d.id,
    _versao: d.versao,
    _motivo: d.motivo,
  });
  if (r.error) {
    if (migracaoCreditoAusente(r.error)) throw new MigracaoCreditoPendente();
    throw Error(mensagemErroCredito(r.error.message, "Não foi possível anular a análise."));
  }
  return { ok: true };
}

/** Download: a análise precisa ser visível pela RLS de quem pede; a URL assinada dura 60 s. */
export async function urlArquivoAnalise(db: Db, admin: Db, a: AcessoCredito, id: string) {
  exigirVerCredito(a);
  const r = await db
    .from("mimo_analises_credito")
    .select("arquivo_path,arquivo_nome")
    .eq("empresa_id", a.empresaId)
    .eq("id", id)
    .maybeSingle();
  if (r.error) {
    if (migracaoCreditoAusente(r.error)) throw new MigracaoCreditoPendente();
    throw Error("Não foi possível abrir o arquivo.");
  }
  const linha = z
    .object({ arquivo_path: z.string(), arquivo_nome: z.string() })
    .nullable()
    .parse(r.data);
  if (!linha || !linha.arquivo_path.startsWith(`${a.empresaId}/`))
    throw Error("Arquivo não encontrado.");
  const s = await admin.storage
    .from(BUCKET_ANALISE_CREDITO)
    .createSignedUrl(linha.arquivo_path, 60, { download: linha.arquivo_nome });
  if (s.error || !s.data?.signedUrl) throw Error("Não foi possível gerar o link do arquivo.");
  return { url: s.data.signedUrl };
}
