import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { exigirArteMensal } from "./mimo-campanhas-arte.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { exigirMimo } from "./mimo-leads.server";
import { tokenVinculoComercial } from "./mimo-recuperacao-remetente.server";
import { relogioSP, validarAte } from "./mimo-aquecimento";
import { esperaEquipeDesde } from "./mimo-redes-agente";
import {
  BUCKET_IMAGEM_DISPARO,
  finalNumero,
  imagemValida,
  riscoChip,
  type EstadoEnvioChip,
  type Janela,
  type Risco,
  type StatusChip,
} from "./mimo-central-disparos";

/* As tabelas das migrações 0073, 0091, 0092, 0094 e 0097 não estão nos tipos gerados. */
const banco = () => supabaseAdmin as unknown as SupabaseClient;
const AUSENTE = ["42P01", "PGRST205", "PGRST202", "42883", "42703"];
const PAGINA = 1000;
type Contexto = { supabase: SupabaseClient<Database>; userId: string };
type Erro = { code?: string; message?: string } | null;

async function acesso(c: Contexto, escrever: boolean) {
  const a = await exigirMimo(c.supabase, c.userId);
  if (escrever ? a.papel !== "administrador" : !["administrador", "gestor"].includes(a.papel))
    throw Error(
      escrever
        ? "Só o administrador altera os disparos."
        : "Acesso exclusivo à administração e gestão.",
    );
  return a;
}

export async function todas<R>(
  pagina: (de: number, ate: number) => PromiseLike<{ data: R[] | null; error: Erro }>,
) {
  const linhas: R[] = [];
  for (let i = 0; i < 20; i++) {
    const r = await pagina(i * PAGINA, (i + 1) * PAGINA - 1);
    if (r.error) throw r.error;
    linhas.push(...(r.data ?? []));
    if ((r.data ?? []).length < PAGINA) return linhas;
  }
  return linhas;
}

type Vinculo = {
  id: string;
  numero_comercial: string;
  instancia_id: string | null;
  finalidade: string | null;
  ativo: boolean;
  confirmado_em: string;
};
type ConfigChip = {
  vinculo_id: string;
  apelido: string;
  pausado: boolean;
  janela: Janela | null;
  aposentado_em: string | null;
  redes_agente?: boolean;
  aquecimento?: boolean;
};
type Campanha = {
  id: string;
  nome: string;
  mensagem: string;
  vinculo_id: string;
  limite_diario: number;
  estado: "pausada" | "ativa" | "concluida";
  aviso: string;
  janela: Janela | null;
  created_at: string;
  imagem_path?: string | null;
  /** Migração 0102: dia em que a campanha do mês começa. */
  inicio?: string | null;
};
/** Campanha na central, com a contagem da fila (para editar, mover e dividir). */
export type CampanhaCentral = Campanha & {
  /** Link temporário da imagem; null = só texto. */
  imagemUrl: string | null;
  fila: number;
  enviadas: number;
  falhas: number;
  puladas: number;
  sair: number;
};
type Envio = EstadoEnvioChip & { campanha_id: string; ordem: number };

/** Chips de disparo da empresa (ativos e aposentados), sem o número do agente. */
export async function chipsDaEmpresa(empresa: string) {
  const db = banco();
  const [v, ia] = await Promise.all([
    db
      .from("mimo_whatsapp_vinculos")
      .select("id,numero_comercial,instancia_id,finalidade,ativo,confirmado_em")
      .eq("empresa_id", empresa)
      .eq("finalidade", "entrada")
      .not("instancia_id", "is", null)
      .order("confirmado_em"),
    db.rpc("mimo_recuperacao_vinculo_ia", { _empresa: empresa }),
  ]);
  if (v.error || ia.error) throw Error("Não foi possível consultar os chips.");
  return ((v.data ?? []) as Vinculo[]).filter((l) => l.id !== ia.data);
}

export type ChipCentral = {
  id: string;
  numero: string;
  final: string;
  apelido: string;
  ativo: boolean;
  aposentadoEm: string | null;
  pausado: boolean;
  janela: Janela | null;
  aquecendo: boolean;
  /** Agente das redes responde por este chip (0099). */
  redesAgente: boolean;
  /** Chip participa do aquecimento (0099). */
  noAquecimento: boolean;
  campanhas: { id: string; nome: string; estado: Campanha["estado"]; limite: number }[];
  enviadosHoje: number;
  limiteHoje: number;
  fila: number;
  respostas: number;
  /** Conversas das redes com a equipe, ainda sem resposta nossa. */
  conversasEquipe: number;
  /** Desde quando espera a mais antiga delas. */
  esperaEquipe: string | null;
  sair: number;
  recusas: number;
  ultimoErro: string;
  risco: Risco;
};
export type AuditoriaCentral = {
  id: string;
  acao: string;
  resumo: string;
  quem: string;
  quando: string;
  /** Estado antes e depois, em JSON (para a tela mostrar). */
  antes: string;
  depois: string;
};
export type PainelCentral =
  | { disponivel: false; motivo: string }
  | {
      disponivel: true;
      podeEditar: boolean;
      /** Migração 0099 aplicada: agente e aquecimento por chip, lista de SAIR. */
      porChip: boolean;
      /** Migração 0100 aplicada: imagem por campanha. */
      comImagem: boolean;
      aquecimento: { ativo: boolean; ate: string | null };
      chips: ChipCentral[];
      campanhas: CampanhaCentral[];
      auditoria: AuditoriaCentral[];
    };

const CONTA_NO_DIA = new Set(["enviando", "enviada", "incerta", "falha"]);

export async function painelCentral(c: Contexto): Promise<PainelCentral> {
  const a = await acesso(c, false);
  const db = banco();
  const empresa = a.empresaId;
  const agora = new Date();
  const { data: hoje, inicioDia } = relogioSP(agora);
  const ontem = new Date(agora.getTime() - 86_400_000).toISOString();
  const [config, campanhas, aq, aqFalhas, auditoria] = await Promise.all([
    (async () => {
      const base = "vinculo_id,apelido,pausado,janela,aposentado_em";
      const r = await db
        .from("mimo_disparo_chips")
        .select(`${base},redes_agente,aquecimento`)
        .eq("empresa_id", empresa);
      // Sem a 0099 ainda: lê o resto e esconde os controles por chip.
      if (r.error?.code !== "42703") return { ...r, porChip: !r.error };
      return {
        ...(await db.from("mimo_disparo_chips").select(base).eq("empresa_id", empresa)),
        porChip: false,
      };
    })(),
    (async () => {
      const base = "id,nome,mensagem,vinculo_id,limite_diario,estado,aviso,janela,created_at";
      const ler = (colunas: string) =>
        db
          .from("mimo_prospeccao_campanhas")
          .select(colunas)
          .eq("empresa_id", empresa)
          .order("created_at", { ascending: false })
          .limit(500);
      const completa = await ler(`${base},imagem_path,inicio`);
      if (completa.error?.code !== "42703") return { ...completa, comImagem: !completa.error };
      // Sem a 0102 ainda: lê sem o início da campanha do mês.
      const r = await ler(`${base},imagem_path`);
      // Sem a 0100 ainda: lê o resto e esconde a imagem.
      if (r.error?.code !== "42703") return { ...r, comImagem: !r.error };
      return { ...(await ler(base)), comImagem: false };
    })(),
    db.from("mimo_aquecimento_disparo").select("ativo,ate").eq("empresa_id", empresa).maybeSingle(),
    db
      .from("mimo_aquecimento_mensagens")
      .select("de_vinculo")
      .eq("empresa_id", empresa)
      .eq("estado", "falha")
      .gte("created_at", ontem)
      .limit(1000),
    db
      .from("mimo_disparo_auditoria")
      .select("id,acao,resumo,usuario_id,antes,depois,created_at")
      .eq("empresa_id", empresa)
      .order("created_at", { ascending: false })
      .limit(40),
  ]);
  const erro = config.error ?? campanhas.error ?? auditoria.error;
  if (erro && AUSENTE.includes(erro.code ?? ""))
    return {
      disponivel: false,
      motivo: "A Central de disparos ainda não foi ativada no banco (migração 0097).",
    };
  if (erro) throw Error("Não foi possível consultar a Central de disparos.");
  const [vinculos, envios, saidas, conversas, perfis] = await Promise.all([
    chipsDaEmpresa(empresa),
    todas<Envio>((de, ate) =>
      db
        .from("mimo_prospeccao_envios")
        .select("campanha_id,estado,motivo,reservado_em,saiu_em,ordem")
        .eq("empresa_id", empresa)
        .order("ordem", { ascending: false })
        .range(de, ate),
    ),
    db.from("mimo_prospeccao_saidas").select("vinculo_id").eq("empresa_id", empresa).limit(5000),
    todas<{ id: string; vinculo_id: string; estado: string }>((de, ate) =>
      db
        .from("mimo_redes_conversas")
        .select("id,vinculo_id,estado")
        .eq("empresa_id", empresa)
        .order("id")
        .range(de, ate),
    ),
    (async () => {
      const ids = [
        ...new Set(
          ((auditoria.data ?? []) as { usuario_id: string | null }[])
            .map((x) => x.usuario_id)
            .filter((x): x is string => !!x),
        ),
      ];
      if (!ids.length) return new Map<string, string>();
      const p = await db.from("profiles").select("id,nome").in("id", ids);
      return new Map(
        ((p.data ?? []) as { id: string; nome: string | null }[]).map((x) => [x.id, x.nome ?? ""]),
      );
    })(),
  ]);
  const listaCampanhas = (campanhas.data ?? []) as unknown as Campanha[];
  const caminhos = listaCampanhas
    .filter((k) => k.estado !== "concluida")
    .flatMap((k) => (k.imagem_path ? [k.imagem_path] : []));
  const links = new Map<string, string>();
  if (caminhos.length) {
    const s = await db.storage.from(BUCKET_IMAGEM_DISPARO).createSignedUrls(caminhos, 3600);
    for (const x of s.data ?? []) if (x.path && x.signedUrl) links.set(x.path, x.signedUrl);
  }
  const campanhaDoChip = new Map(listaCampanhas.map((k) => [k.id, k.vinculo_id]));
  const porChip = new Map<string, Envio[]>();
  for (const e of envios) {
    const v = campanhaDoChip.get(e.campanha_id);
    if (!v) continue;
    porChip.set(v, [...(porChip.get(v) ?? []), e]);
  }
  const contar = (linhas: { vinculo_id?: string; de_vinculo?: string }[] | null, campo: string) => {
    const m = new Map<string, number>();
    for (const l of linhas ?? []) {
      const k = (l as Record<string, string>)[campo];
      if (k) m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  };
  const sairPorChip = contar(saidas.data, "vinculo_id");
  const respostasPorChip = contar(conversas, "vinculo_id");
  const comEquipe = conversas.filter((x) => x.estado === "equipe");
  const mensagensEquipe = new Map<string, { direcao: string; em: string }[]>();
  for (let i = 0; i < comEquipe.length; i += 100) {
    const ids = comEquipe.slice(i, i + 100).map((x) => x.id);
    const lidas = await todas<{ conversa_id: string; direcao: string; created_at: string }>(
      (de, ate) =>
        db
          .from("mimo_redes_mensagens")
          .select("conversa_id,direcao,created_at")
          .in("conversa_id", ids)
          .order("id")
          .range(de, ate),
    );
    for (const m of lidas)
      mensagensEquipe.set(m.conversa_id, [
        ...(mensagensEquipe.get(m.conversa_id) ?? []),
        { direcao: m.direcao, em: m.created_at },
      ]);
  }
  const esperas = new Map<string, string[]>();
  for (const x of comEquipe) {
    const desde = esperaEquipeDesde(mensagensEquipe.get(x.id) ?? []);
    if (desde) esperas.set(x.vinculo_id, [...(esperas.get(x.vinculo_id) ?? []), desde].sort());
  }
  const falhasAq = contar(aqFalhas.data, "de_vinculo");
  const cfgAq = aq.data as { ativo: boolean; ate: string } | null;
  const aquecimentoLigado = !!cfgAq?.ativo && cfgAq.ate >= hoje;
  const configs = new Map(((config.data ?? []) as ConfigChip[]).map((x) => [x.vinculo_id, x]));

  const chips = vinculos.map((v): ChipCentral => {
    const cfg = configs.get(v.id);
    const meus = porChip.get(v.id) ?? [];
    const campanhasChip = listaCampanhas.filter((k) => k.vinculo_id === v.id);
    const ativas = campanhasChip.filter((k) => k.estado === "ativa");
    const limiteHoje = Math.max(
      0,
      ...(ativas.length ? ativas : campanhasChip).map((k) => k.limite_diario),
    );
    const falha = meus.find((e) => e.estado === "falha");
    const aviso = campanhasChip.find((k) => k.aviso)?.aviso ?? "";
    return {
      id: v.id,
      numero: v.numero_comercial,
      final: finalNumero(v.numero_comercial),
      apelido: cfg?.apelido ?? "",
      ativo: v.ativo && !cfg?.aposentado_em,
      aposentadoEm: cfg?.aposentado_em ?? null,
      pausado: !!cfg?.pausado,
      janela: cfg?.janela ?? null,
      aquecendo: aquecimentoLigado && v.ativo && cfg?.aquecimento !== false,
      redesAgente: cfg?.redes_agente !== false,
      noAquecimento: cfg?.aquecimento !== false,
      campanhas: campanhasChip.map((k) => ({
        id: k.id,
        nome: k.nome,
        estado: k.estado,
        limite: k.limite_diario,
      })),
      enviadosHoje: meus.filter(
        (e) =>
          CONTA_NO_DIA.has(e.estado) && e.reservado_em && new Date(e.reservado_em) >= inicioDia,
      ).length,
      limiteHoje,
      fila: meus.filter((e) => e.estado === "pendente").length,
      respostas: respostasPorChip.get(v.id) ?? 0,
      conversasEquipe: esperas.get(v.id)?.length ?? 0,
      esperaEquipe: esperas.get(v.id)?.[0] ?? null,
      sair: sairPorChip.get(v.id) ?? 0,
      recusas: meus.filter((e) => e.estado === "falha").length,
      ultimoErro: falha?.motivo || aviso,
      // O status ao vivo vem de statusChipsCentral; aqui o risco considera só o banco.
      risco: riscoChip({
        status: "desconhecido",
        envios: meus,
        falhasAquecimento24h: falhasAq.get(v.id) ?? 0,
        limite: limiteHoje,
        agora,
      }),
    };
  });
  return {
    disponivel: true,
    podeEditar: a.papel === "administrador",
    porChip: config.porChip,
    comImagem: campanhas.comImagem,
    aquecimento: { ativo: !!cfgAq?.ativo, ate: cfgAq?.ate ?? null },
    chips,
    campanhas: listaCampanhas.map((k) => {
      const meus = envios.filter((e) => e.campanha_id === k.id);
      const conta = (f: (e: Envio) => boolean) => meus.filter(f).length;
      return {
        ...k,
        imagemUrl: (k.imagem_path && links.get(k.imagem_path)) || null,
        fila: conta((e) => e.estado === "pendente"),
        enviadas: conta((e) => e.estado === "enviada" || e.estado === "incerta"),
        falhas: conta((e) => e.estado === "falha"),
        puladas: conta((e) => e.estado === "pulada"),
        sair: conta((e) => !!e.saiu_em),
      };
    }),
    auditoria: (
      (auditoria.data ?? []) as {
        id: string;
        acao: string;
        resumo: string;
        usuario_id: string | null;
        antes: unknown;
        depois: unknown;
        created_at: string;
      }[]
    ).map((x) => ({
      id: x.id,
      acao: x.acao,
      resumo: x.resumo,
      quem: (x.usuario_id && perfis.get(x.usuario_id)) || "Sistema",
      quando: x.created_at,
      antes: x.antes == null ? "" : JSON.stringify(x.antes),
      depois: x.depois == null ? "" : JSON.stringify(x.depois),
    })),
  };
}

/** Status ao vivo na UAZAPI de cada chip ativo (separado do painel: pode levar alguns segundos). */
export async function statusChipsCentral(
  c: Contexto,
): Promise<Record<string, { status: StatusChip; detalhe: string }>> {
  const a = await acesso(c, false);
  const chips = (await chipsDaEmpresa(a.empresaId)).filter((v) => v.ativo);
  return Object.fromEntries(
    await Promise.all(
      chips.map(async (v) => [v.id, await statusVinculo(a.empresaId, v.id)] as const),
    ),
  );
}

/** Conexão de um chip agora, na UAZAPI. Falha na consulta é "desconhecido", nunca "desconectado". */
export async function statusVinculo(
  empresa: string,
  id: string,
): Promise<{ status: StatusChip; detalhe: string }> {
  try {
    await tokenVinculoComercial(supabaseAdmin as unknown as SupabaseClient<Database>, empresa, id);
    return { status: "conectado", detalhe: "" };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    return msg.includes("precisa estar conectado")
      ? { status: "desconectado", detalhe: "WhatsApp desconectado" }
      : { status: "desconhecido", detalhe: msg || "Não foi possível consultar." };
  }
}

export async function configurarChipCentral(
  c: Contexto,
  d: {
    vinculoId: string;
    apelido?: string;
    pausado?: boolean;
    janela?: Janela | null;
    redesAgente?: boolean;
    aquecimento?: boolean;
  },
) {
  const a = await acesso(c, true);
  const dados: Record<string, unknown> = {};
  if (d.apelido !== undefined) dados.apelido = d.apelido;
  if (d.pausado !== undefined) dados.pausado = d.pausado;
  if (d.janela !== undefined) dados.janela = d.janela;
  if (d.redesAgente !== undefined) dados.redes_agente = d.redesAgente;
  if (d.aquecimento !== undefined) dados.aquecimento = d.aquecimento;
  const r = await banco().rpc("mimo_disparo_chip_configurar", {
    _empresa: a.empresaId,
    _usuario: c.userId,
    _vinculo: d.vinculoId,
    _dados: dados,
  });
  if (r.error)
    throw Error(
      mensagem(
        r.error,
        "Não foi possível salvar o chip.",
        d.redesAgente !== undefined || d.aquecimento !== undefined ? "0099" : "0097",
      ),
    );
  return r.data as { apelido: string; pausado: boolean; janela: Janela | null; alterado: boolean };
}

export async function aposentarChipCentral(
  c: Contexto,
  d: { vinculoId: string; confirmacao: string },
) {
  const a = await acesso(c, true);
  const chip = (await chipsDaEmpresa(a.empresaId)).find((v) => v.id === d.vinculoId);
  if (!chip) throw Error("Chip de disparo não encontrado.");
  if (d.confirmacao.replace(/\D/g, "") !== finalNumero(chip.numero_comercial))
    throw Error("Para aposentar, digite os 4 últimos números do chip.");
  const r = await banco().rpc("mimo_disparo_chip_aposentar", {
    _empresa: a.empresaId,
    _usuario: c.userId,
    _vinculo: d.vinculoId,
  });
  if (r.error) throw Error(mensagem(r.error, "Não foi possível aposentar o chip."));
  return r.data as { aposentado: boolean; campanhas_pausadas: number };
}

/* ---------- Campanhas (migração 0098) ---------- */

async function rpcCampanha<T>(
  fn: string,
  args: Record<string, unknown>,
  padrao: string,
  migracao = "0098",
) {
  const r = await banco().rpc(fn, args);
  if (r.error) throw Error(mensagem(r.error, padrao, migracao));
  return r.data as T;
}

export async function estadoCampanhaCentral(
  c: Contexto,
  d: { campanhaId: string; estado: "ativa" | "pausada" },
) {
  const a = await acesso(c, true);
  if (d.estado === "ativa") {
    const k = await banco()
      .from("mimo_prospeccao_campanhas")
      .select("*")
      .eq("empresa_id", a.empresaId)
      .eq("id", d.campanhaId)
      .maybeSingle();
    if (k.error || !k.data) throw Error("Campanha não encontrada.");
    const { inicio } = k.data as { inicio?: string | null };
    if (inicio) await exigirArteMensal(a.empresaId, d.campanhaId, inicio);
    // Confere agora que o chip está conectado, para não ligar uma campanha que pausaria sozinha.
    const { tokenRemetenteProspeccao } = await import("./mimo-prospeccao-remetente.server");
    try {
      await tokenRemetenteProspeccao(
        supabaseAdmin as unknown as SupabaseClient<Database>,
        a.empresaId,
        (k.data as { vinculo_id: string }).vinculo_id,
      );
    } catch (e) {
      throw Error(
        `Não dá para iniciar: ${e instanceof Error && e.message ? e.message : "o chip está indisponível."}`,
      );
    }
  }
  return rpcCampanha<{ estado: string; alterado: boolean }>(
    "mimo_disparo_campanha_estado",
    { _empresa: a.empresaId, _usuario: c.userId, _campanha: d.campanhaId, _estado: d.estado },
    "Não foi possível alterar a campanha.",
  );
}

export async function editarCampanhaCentral(
  c: Contexto,
  d: {
    campanhaId: string;
    nome?: string;
    mensagem?: string;
    limiteDiario?: number;
    janela?: Janela | null;
    confirmado: boolean;
  },
) {
  const a = await acesso(c, true);
  if (d.limiteDiario !== undefined && !d.confirmado)
    throw Error("Confirme a mudança do limite diário.");
  const dados: Record<string, unknown> = {};
  if (d.nome !== undefined) dados.nome = d.nome;
  if (d.mensagem !== undefined) dados.mensagem = d.mensagem;
  if (d.limiteDiario !== undefined) dados.limite_diario = d.limiteDiario;
  if (d.janela !== undefined) dados.janela = d.janela;
  return rpcCampanha<{ alterado: boolean; limite_diario: number }>(
    "mimo_disparo_campanha_editar",
    { _empresa: a.empresaId, _usuario: c.userId, _campanha: d.campanhaId, _dados: dados },
    "Não foi possível salvar a campanha.",
  );
}

/** Abre o envio da imagem para a pasta da própria campanha (pausada). Nada muda até confirmar. */
export async function prepararImagemCampanha(
  c: Contexto,
  d: { campanhaId: string; mime: "image/jpeg" | "image/png"; tamanho: number },
) {
  const a = await acesso(c, true);
  const k = await banco()
    .from("mimo_prospeccao_campanhas")
    .select("estado")
    .eq("empresa_id", a.empresaId)
    .eq("id", d.campanhaId)
    .maybeSingle();
  if (k.error || !k.data) throw Error("Campanha não encontrada.");
  if ((k.data as { estado: string }).estado !== "pausada")
    throw Error("Pause a campanha antes de mudar a imagem.");
  const arquivo = `${crypto.randomUUID()}.${d.mime === "image/png" ? "png" : "jpg"}`;
  const r = await banco()
    .storage.from(BUCKET_IMAGEM_DISPARO)
    .createSignedUploadUrl(`${a.empresaId}/${d.campanhaId}/${arquivo}`);
  if (r.error || !r.data?.token)
    throw Error("Não foi possível preparar o envio da imagem (confira a migração 0100).");
  return { arquivo, path: r.data.path, token: r.data.token };
}

/** Grava a imagem já enviada (conferida pelos bytes) ou tira a atual (arquivo null). */
export async function imagemCampanha(
  c: Contexto,
  d: { campanhaId: string; arquivo: string | null },
) {
  const a = await acesso(c, true);
  const path = d.arquivo ? `${a.empresaId}/${d.campanhaId}/${d.arquivo}` : null;
  if (path) {
    const bucket = banco().storage.from(BUCKET_IMAGEM_DISPARO);
    const f = await bucket.download(path);
    if (f.error || !f.data) throw Error("A imagem não chegou. Envie de novo.");
    if (!imagemValida(new Uint8Array(await f.data.slice(0, 8).arrayBuffer()))) {
      await bucket.remove([path]);
      throw Error("O arquivo não é uma imagem JPG ou PNG.");
    }
  }
  return rpcCampanha<{ alterado: boolean }>(
    "mimo_disparo_campanha_imagem",
    { _empresa: a.empresaId, _usuario: c.userId, _campanha: d.campanhaId, _path: path },
    "Não foi possível salvar a imagem.",
    "0100",
  );
}

/** Campanha do mês só sai pelo chip que recebeu as respostas: a fila não vai para outro chip. */
async function exigirMesmoChip(empresa: string, campanhaId: string, vinculos: string[]) {
  const k = await banco()
    .from("mimo_prospeccao_campanhas")
    .select("*")
    .eq("empresa_id", empresa)
    .eq("id", campanhaId)
    .maybeSingle();
  if (k.error || !k.data) throw Error("Campanha não encontrada.");
  const c = k.data as { vinculo_id: string; inicio?: string | null };
  if (c.inicio && vinculos.some((v) => v !== c.vinculo_id))
    throw Error(
      "A campanha do mês só sai pelo chip que recebeu as respostas. Crie uma campanha para cada chip.",
    );
}

export async function trocarChipCampanhaCentral(
  c: Contexto,
  d: { campanhaId: string; vinculoId: string },
) {
  const a = await acesso(c, true);
  await exigirMesmoChip(a.empresaId, d.campanhaId, [d.vinculoId]);
  return rpcCampanha<{ vinculo_id: string }>(
    "mimo_disparo_campanha_chip",
    { _empresa: a.empresaId, _usuario: c.userId, _campanha: d.campanhaId, _vinculo: d.vinculoId },
    "Não foi possível trocar o chip.",
  );
}

export async function moverFilaCentral(
  c: Contexto,
  d: { origemId: string; destinoId: string; quantidade: number },
) {
  const a = await acesso(c, true);
  const destino = await banco()
    .from("mimo_prospeccao_campanhas")
    .select("vinculo_id")
    .eq("empresa_id", a.empresaId)
    .eq("id", d.destinoId)
    .maybeSingle();
  if (destino.error || !destino.data) throw Error("Campanha não encontrada.");
  await exigirMesmoChip(a.empresaId, d.origemId, [destino.data.vinculo_id as string]);
  return rpcCampanha<{ movidos: number }>(
    "mimo_disparo_fila_mover",
    {
      _empresa: a.empresaId,
      _usuario: c.userId,
      _origem: d.origemId,
      _destino: d.destinoId,
      _quantidade: d.quantidade,
    },
    "Não foi possível mover a fila.",
  );
}

export async function dividirFilaCentral(
  c: Contexto,
  d: { campanhaId: string; vinculos: string[]; confirmado: boolean },
) {
  const a = await acesso(c, true);
  if (!d.confirmado) throw Error("Confirme a divisão da fila.");
  await exigirMesmoChip(a.empresaId, d.campanhaId, d.vinculos);
  return rpcCampanha<{ partes: { campanha: string; na_fila: number }[] }>(
    "mimo_disparo_fila_dividir",
    { _empresa: a.empresaId, _usuario: c.userId, _campanha: d.campanhaId, _vinculos: d.vinculos },
    "Não foi possível dividir a fila.",
  );
}

export async function encerrarCampanhaCentral(
  c: Contexto,
  d: { campanhaId: string; confirmado: boolean },
) {
  const a = await acesso(c, true);
  if (!d.confirmado) throw Error("Confirme o encerramento da campanha.");
  return rpcCampanha<{ liberados: number }>(
    "mimo_disparo_campanha_encerrar",
    { _empresa: a.empresaId, _usuario: c.userId, _campanha: d.campanhaId },
    "Não foi possível encerrar a campanha.",
  );
}

/* ---------- Lista de SAIR e aquecimento (migração 0099) ---------- */

export type SaidaCentral = {
  telefone: string;
  nome: string;
  unidade: string;
  vinculoId: string | null;
  texto: string;
  quando: string;
};

/** Quem pediu para sair (mais recentes primeiro). Administrador e gestor veem. */
export async function listaSairCentral(c: Contexto): Promise<SaidaCentral[]> {
  const a = await acesso(c, false);
  const db = banco();
  const s = await db
    .from("mimo_prospeccao_saidas")
    .select("telefone,vinculo_id,envio_id,texto,created_at")
    .eq("empresa_id", a.empresaId)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (s.error) throw Error("Não foi possível consultar a lista de SAIR.");
  const linhas = (s.data ?? []) as {
    telefone: string;
    vinculo_id: string | null;
    envio_id: string | null;
    texto: string;
    created_at: string;
  }[];
  const ids = [...new Set(linhas.map((l) => l.envio_id).filter((x): x is string => !!x))];
  const envios = new Map<string, { nome: string; unidade: string }>();
  for (let i = 0; i < ids.length; i += 200) {
    const e = await db
      .from("mimo_prospeccao_envios")
      .select("id,nome,unidade")
      .eq("empresa_id", a.empresaId)
      .in("id", ids.slice(i, i + 200));
    for (const x of (e.data ?? []) as { id: string; nome: string; unidade: string }[])
      envios.set(x.id, { nome: x.nome, unidade: x.unidade });
  }
  return linhas.map((l) => ({
    telefone: l.telefone,
    nome: envios.get(l.envio_id ?? "")?.nome ?? "",
    unidade: envios.get(l.envio_id ?? "")?.unidade ?? "",
    vinculoId: l.vinculo_id,
    texto: l.texto,
    quando: l.created_at,
  }));
}

export async function removerSairCentral(
  c: Contexto,
  d: { telefone: string; justificativa: string; confirmacao: string },
) {
  const a = await acesso(c, true);
  if (d.confirmacao.replace(/\D/g, "") !== d.telefone.slice(-4))
    throw Error("Para confirmar, digite os 4 últimos números do contato.");
  return rpcCampanha<{ removido: boolean; final: string }>(
    "mimo_disparo_sair_remover",
    {
      _empresa: a.empresaId,
      _usuario: c.userId,
      _telefone: d.telefone,
      _justificativa: d.justificativa,
    },
    "Não foi possível tirar o número da lista de SAIR.",
    "0099",
  );
}

/** Muda só a data final do aquecimento (liga/desliga fica na seção do aquecimento). */
export async function aquecimentoAteCentral(c: Contexto, d: { ate: string }) {
  const a = await acesso(c, true);
  const problema = validarAte(d.ate, relogioSP(new Date()).data);
  if (problema) throw Error(problema);
  const atual = await banco()
    .from("mimo_aquecimento_disparo")
    .select("ativo,ate")
    .eq("empresa_id", a.empresaId)
    .maybeSingle();
  if (atual.error) throw Error("Não foi possível consultar o aquecimento.");
  const antes = atual.data as { ativo: boolean; ate: string } | null;
  if (!antes) throw Error("Ligue o aquecimento na seção Números de disparo primeiro.");
  if (antes.ate === d.ate) return { ate: d.ate, alterado: false };
  const { configurarAquecimento } = await import("./mimo-aquecimento.server");
  await configurarAquecimento(c, { ativo: antes.ativo, ate: d.ate });
  const r = await banco().rpc("mimo_disparo_auditar", {
    _empresa: a.empresaId,
    _usuario: c.userId,
    _acao: "aquecimento_ate",
    _alvo: null,
    _resumo: `Aquecimento até ${d.ate.split("-").reverse().join("/")}`,
    _antes: { ate: antes.ate },
    _depois: { ate: d.ate },
  });
  if (r.error) console.error("central: auditoria do aquecimento falhou", r.error.code);
  return { ate: d.ate, alterado: true };
}

/** Erros das funções do banco são frases para a tela; o resto vira mensagem genérica. */
const CONHECIDOS = [
  "Só o administrador",
  "Chip de disparo não encontrado",
  "Chip aposentado",
  "Chip já aposentado",
  "Ajuste inválido",
  "Apelido com até 40",
  "Janela fora da regra",
  "Campanha não encontrada",
  "Campanha encerrada",
  "Nome com 2 a 120",
  "Mensagem com 20 a 1.500",
  "A mensagem precisa dizer como sair",
  "A mensagem não pode ter preço",
  "Limite diário de 1 a 40",
  "Pause a campanha antes",
  "Imagem inválida",
  "A campanha já usa esse chip",
  "Escolha outra campanha",
  "A campanha do mês só troca",
  "Quantidade inválida",
  "A fila tem só",
  "Escolha de 2 a 10 chips",
  "Estado inválido",
  "Escreva quem pediu",
  "Número fora da lista de SAIR",
];
function mensagem(e: Erro, padrao: string, migracao = "0097") {
  const m = e?.message ?? "";
  if (AUSENTE.includes(e?.code ?? ""))
    return `A Central de disparos ainda não foi ativada no banco (migração ${migracao}).`;
  return CONHECIDOS.some((k) => m.startsWith(k)) ? `${m}.` : padrao;
}
