import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { chamarClaude, chamarClaudeComFallback, MODELO_CLAUDE_AGENTE } from "./claude.server";
import { chamarGemini, type MensagemGemini } from "./gemini.server";
import { exigirMimo } from "./mimo-leads.server";
import { tokenRemetenteProspeccao } from "./mimo-prospeccao-remetente.server";
import {
  aguardaRespostaRedes,
  apresentacaoRedes,
  automaticaRedes,
  decidirRedes,
  ESPERA_PESSOA_REDES,
  esperaEquipeDesde,
  historicoRedes,
  jaNosConhece,
  lerConversaRedes,
  promptRedes,
  respondeuPessoaRedes,
  RESPOSTA_EQUIPE_REDES,
  retornoPelaLojaRedes,
  SCHEMA_RESPOSTA_REDES,
  tempoDigitandoRedes,
  lerReservaComprasRedes,
  mensagemComprasRedes,
  telefoneRedes,
  tipoResposta,
  type ConversaPainelRedes,
  type ConversaRedes,
  type PainelRedes,
  type DecisaoRedes,
} from "./mimo-redes-agente";
import { obterRemetenteAgente } from "./mimo-whatsapp-remetente.server";
import { transcreverAudioWhatsApp } from "./mimo-agente-audio.server";
import { uazChaveAudio, uazSendMedia, uazSendText } from "./uazapi.server";

const banco = () => supabaseAdmin as unknown as SupabaseClient;
const TABELA_AUSENTE = ["42P01", "PGRST205", "PGRST202"];

export type ResultadoEnvioRedes =
  | {
      envio: "enviada";
      texto: string;
      message_id: string | null;
      estado: DecisaoRedes["estado"];
      motivo: string;
      contato_compras: DecisaoRedes["contatoCompras"];
      catalogo: boolean;
      interesse: DecisaoRedes["interesse"];
      resumo: string;
    }
  | { envio: "falha" | "cancelada"; erro: string };

export type DependenciasRedes = {
  reservar(): Promise<unknown>;
  gerar(sistema: string, mensagens: MensagemGemini[]): Promise<string>;
  token(c: ConversaRedes): Promise<string>;
  /** Texto do áudio (null se não houver chave de transcrição); grava antes de devolver. */
  transcrever(c: ConversaRedes, token: string, messageId: string): Promise<string | null>;
  urlCatalogo(path: string): Promise<string | null>;
  preparar(c: ConversaRedes, texto: string): Promise<boolean>;
  enviarTexto(
    token: string,
    telefone: string,
    texto: string,
    digitando: number,
  ): Promise<string | null>;
  enviarCatalogo(
    token: string,
    telefone: string,
    url: string,
    mime: string,
    legenda: string,
  ): Promise<string | null>;
  concluir(c: ConversaRedes, r: ResultadoEnvioRedes): Promise<void>;
};

const curto = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

/** Uma resposta por chamada: reserva, gera, envia pelo chip e registra. */
export async function processarRedes(
  d: DependenciasRedes,
): Promise<"ocioso" | "respondida" | "falha" | "cancelada"> {
  const bruto = await d.reservar();
  if (!bruto) return "ocioso";
  const c = lerConversaRedes(bruto);
  const cancelar = async (erro: string) => {
    await d.concluir(c, { envio: "cancelada", erro });
    return "cancelada" as const;
  };
  const falhar = async (erro: string) => {
    await d.concluir(c, { envio: "falha", erro });
    return "falha" as const;
  };
  if (!aguardaRespostaRedes(c)) return cancelar("Nada novo da loja para responder.");
  let token: string;
  try {
    token = await d.token(c);
  } catch (e) {
    return falhar("Chip: " + curto(e));
  }
  await transcreverAudiosRedes(d, c, token);
  // Contato de compras e campanha do mês não recebem as respostas prontas feitas para a loja.
  const conhece = jaNosConhece(c);
  const retorno = conhece ? null : retornoPelaLojaRedes(c);
  const automatica = retorno ? null : automaticaRedes(c);
  // Já nos apresentamos e só o robô da loja respondeu: a próxima mensagem dela reabre a vez.
  if (automatica === "esperar" || (conhece && automatica)) return cancelar(ESPERA_PESSOA_REDES);
  let decisao: DecisaoRedes;
  try {
    decisao =
      retorno ??
      (automatica === "apresentar"
        ? apresentacaoRedes(c)
        : decidirRedes(await d.gerar(promptRedes(c), historicoRedes(c)), c));
  } catch (e) {
    return falhar("Modelo: " + curto(e));
  }
  let url: string | null = null;
  if (decisao.catalogo && c.catalogo) url = await d.urlCatalogo(c.catalogo.path).catch(() => null);
  if (decisao.catalogo && !url)
    decisao = {
      ...decisao,
      catalogo: false,
      estado: "equipe",
      motivo: "Pediu o catálogo, que não abriu.",
      texto: RESPOSTA_EQUIPE_REDES,
    };
  if (!(await d.preparar(c, decisao.texto)))
    return cancelar("A conversa foi assumida ou o agente foi desligado.");
  let messageId: string | null;
  try {
    messageId =
      decisao.catalogo && url && c.catalogo
        ? await d.enviarCatalogo(token, c.telefone, url, c.catalogo.mime, decisao.texto)
        : await d.enviarTexto(token, c.telefone, decisao.texto, tempoDigitandoRedes(decisao.texto));
  } catch (e) {
    return falhar("Envio: " + curto(e));
  }
  await d.concluir(c, {
    envio: "enviada",
    texto: decisao.texto,
    message_id: messageId,
    estado: decisao.estado,
    motivo: decisao.motivo,
    contato_compras: decisao.contatoCompras,
    catalogo: decisao.catalogo,
    interesse: decisao.interesse,
    resumo: decisao.resumo,
  });
  return "respondida";
}

/** Áudios ("[audio]") desde a nossa última mensagem, no máximo 3; falha deixa o marcador. */
async function transcreverAudiosRedes(d: DependenciasRedes, c: ConversaRedes, token: string) {
  const ultimaSaida = c.mensagens.map((m) => m.direcao !== "recebida").lastIndexOf(true);
  const audios = c.mensagens
    .slice(ultimaSaida + 1)
    .filter((m) => m.texto.trim() === "[audio]" && m.message_id)
    .slice(-3);
  for (const m of audios) {
    const texto = await d.transcrever(c, token, m.message_id!).catch(() => null);
    if (texto === null) return;
    m.texto = texto;
  }
}

export const textoTranscricaoRedes = (t: string) =>
  `[Transcrição de áudio]\n${t.trim()}`.slice(0, 4000);

const TEMPO_MODELO_MS = 20_000;

export async function executarRedesMimo() {
  const r = await responderLojasMimo();
  if (r !== "ocioso") return r;
  const c = await executarComprasMimo();
  return c === "ocioso" ? r : `compras_${c}`;
}

async function chaveAudioRedes(empresa: string) {
  const v = await (banco() as SupabaseClient).rpc("mimo_recuperacao_vinculo_ia", {
    _empresa: empresa,
  });
  if (v.error || typeof v.data !== "string") return "";
  const token = await obterRemetenteAgente(empresa, v.data).catch(() => null);
  return (token && (await uazChaveAudio(token).catch(() => null))) || "";
}

/**
 * A campanha do mês também vai para quem só teve resposta automática. Nesse caso ninguém da loja
 * nos conhece ainda: o agente segue o roteiro normal (apresenta-se e pergunta quem compra).
 */
export async function conferirMensalRedes(
  bruto: unknown,
  textosAnteriores: (c: ConversaRedes) => Promise<string[]>,
) {
  if (!bruto) return bruto;
  const c = lerConversaRedes(bruto);
  if (!c.mensal) return bruto;
  return { ...c, mensal: respondeuPessoaRedes(await textosAnteriores(c)) };
}

async function responderLojasMimo() {
  const db = banco();
  let chave: string | undefined;
  return processarRedes({
    reservar: async () => {
      const r = await db.rpc("mimo_redes_reservar", {});
      if (r.error) {
        if (TABELA_AUSENTE.includes(r.error.code)) return null;
        throw Error("redes_reserva_falhou");
      }
      return conferirMensalRedes(r.data, async (c) => {
        const m = await db
          .from("mimo_redes_mensagens")
          .select("texto,mimo_redes_conversas!inner(telefone)")
          .eq("mimo_redes_conversas.empresa_id", c.empresa_id)
          .eq("mimo_redes_conversas.telefone", c.telefone)
          .neq("conversa_id", c.id)
          .eq("direcao", "recebida")
          .limit(200);
        // Sem a leitura, vale o roteiro normal: apresentar-se de novo é o erro menor.
        if (m.error) console.error("[mimo-redes] conversas anteriores", m.error.code);
        return (m.data ?? []).map((x) => x.texto as string);
      });
    },
    gerar: (sistema, mensagens) =>
      process.env.ANTHROPIC_API_KEY
        ? chamarClaudeComFallback<string>({
            rotulo: "[mimo-redes]",
            schema: SCHEMA_RESPOSTA_REDES,
            claude: (schema) =>
              chamarClaude(sistema, mensagens, MODELO_CLAUDE_AGENTE, {
                timeoutMs: TEMPO_MODELO_MS,
                schema,
                effort: "low",
                maxRetries: 0,
              }),
            gemini: () =>
              chamarGemini(sistema, mensagens, undefined, { timeoutMs: TEMPO_MODELO_MS }),
          })
        : chamarGemini(sistema, mensagens, undefined, { timeoutMs: TEMPO_MODELO_MS }),
    token: (c) => tokenRemetenteProspeccao(supabaseAdmin, c.empresa_id, c.vinculo_id),
    transcrever: async (c, token, messageId) => {
      // Reserva: a chave OpenAI fica só na UAZAPI, no número do agente de atendimento.
      chave ??= await chaveAudioRedes(c.empresa_id);
      const texto = textoTranscricaoRedes(await transcreverAudioWhatsApp(token, messageId, chave));
      const r = await db
        .from("mimo_redes_mensagens")
        .update({ texto })
        .eq("conversa_id", c.id)
        .eq("message_id", messageId)
        .eq("texto", "[audio]");
      if (r.error) console.error("[mimo-redes] transcrição não gravada", r.error.code);
      return texto;
    },
    urlCatalogo: async (path) => {
      const s = await db.storage.from("mimo-agente-materiais").createSignedUrl(path, 600);
      return s.error ? null : (s.data?.signedUrl ?? null);
    },
    preparar: async (c, texto) => {
      const r = await db.rpc("mimo_redes_preparar", {
        _id: c.id,
        _reserva: c.reserva,
        _texto: texto,
      });
      return !r.error && r.data === true;
    },
    enviarTexto: async (token, telefone, texto, digitando) =>
      (await uazSendText(token, telefone, texto, { delay: digitando })).id ?? null,
    enviarCatalogo: async (token, telefone, url, mime, legenda) =>
      (
        await uazSendMedia(token, telefone, url, {
          type: mime === "application/pdf" ? "document" : "image",
          caption: legenda,
          ...(mime === "application/pdf" ? { docName: "Catálogo de produtos MiMo.pdf" } : {}),
        })
      ).id ?? null,
    concluir: async (c, r) => {
      const x = await db.rpc("mimo_redes_concluir", { _id: c.id, _reserva: c.reserva, _r: r });
      if (x.error) throw Error("redes_conclusao_falhou");
    },
  });
}

/* ---------- Painel (Carteira > Prospecção em massa) ---------- */

type Contexto = { supabase: SupabaseClient<Database>; userId: string };

export async function painelRedes(c: Contexto): Promise<PainelRedes> {
  const acesso = await exigirMimo(c.supabase, c.userId);
  if (acesso.papel !== "administrador" && acesso.papel !== "gestor") throw Error("Acesso negado.");
  const db = banco();
  const [cfg, conv] = await Promise.all([
    db.from("mimo_redes_agente").select("ativo").eq("empresa_id", acesso.empresaId).maybeSingle(),
    db
      .from("mimo_redes_conversas")
      .select("*")
      .eq("empresa_id", acesso.empresaId)
      .order("updated_at", { ascending: false })
      .limit(60),
  ]);
  const erro = cfg.error ?? conv.error;
  if (erro && TABELA_AUSENTE.includes(erro.code))
    return {
      disponivel: false,
      motivo: "O agente das redes ainda não foi ativado no banco (migração 0094).",
    };
  if (erro) throw Error("Não foi possível consultar as respostas das lojas.");
  const linhas = (conv.data ?? []) as {
    id: string;
    unidade_id: string;
    telefone: string;
    estado: ConversaPainelRedes["estado"];
    motivo: string;
    respostas: number;
    contato_compras: { nome?: string; telefone: string } | null;
    resumo: string;
    updated_at: string;
    origem_id?: string | null;
    /** Migração 0103; sem ela a coluna não vem. */
    autorizou_em?: string | null;
  }[];
  const ids = linhas.map((l) => l.id),
    unidades = [...new Set(linhas.map((l) => l.unidade_id))];
  const [msgs, uni] = await Promise.all([
    ids.length
      ? import("./mimo-central-disparos.server").then(({ todas }) =>
          todas<{ conversa_id: string; direcao: string; texto: string; created_at: string }>(
            (de, ate) =>
              db
                .from("mimo_redes_mensagens")
                .select("conversa_id,direcao,texto,created_at")
                .in("conversa_id", ids)
                .order("created_at", { ascending: false })
                .order("id")
                .range(de, ate),
          ).then(
            (data) => ({ data, error: null }),
            (error: unknown) => ({ data: [], error }),
          ),
        )
      : { data: [], error: null },
    unidades.length
      ? db.from("mimo_carteira_unidades").select("id,nome,rede").in("id", unidades)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (msgs.error || uni.error) throw Error("Não foi possível consultar as respostas das lojas.");
  const ultima = new Map<string, { direcao: string; texto: string; em: string }>();
  const porConversa = new Map<string, { direcao: string; texto: string; em: string }[]>();
  for (const m of msgs.data) {
    const linha = { direcao: m.direcao, texto: m.texto, em: m.created_at };
    if (!ultima.has(m.conversa_id)) ultima.set(m.conversa_id, linha);
    porConversa.set(m.conversa_id, [...(porConversa.get(m.conversa_id) ?? []), linha]);
  }
  const lojas = new Map(
    ((uni.data ?? []) as { id: string; nome: string; rede: string }[]).map((u) => [u.id, u]),
  );
  return {
    disponivel: true,
    ativo: (cfg.data as { ativo?: boolean } | null)?.ativo ?? true,
    podeConfigurar: acesso.papel === "administrador",
    podeAutorizar: linhas.some((l) => l.autorizou_em !== undefined),
    conversas: linhas.map((l) => ({
      id: l.id,
      loja:
        (lojas.get(l.unidade_id)?.nome ?? "Loja") + (l.origem_id ? " · contato de compras" : ""),
      rede: lojas.get(l.unidade_id)?.rede ?? "",
      telefone: l.telefone,
      estado: l.estado,
      motivo: l.motivo,
      respostas: l.respostas,
      contatoCompras: l.contato_compras
        ? { nome: l.contato_compras.nome ?? "", telefone: l.contato_compras.telefone }
        : null,
      resumo: l.resumo,
      ultima: ultima.get(l.id) ?? null,
      atualizada: l.updated_at,
      tipo: tipoResposta(
        (porConversa.get(l.id) ?? []).filter((m) => m.direcao === "recebida").map((m) => m.texto),
        l.autorizou_em,
      ),
      esperaDesde: l.estado === "equipe" ? esperaEquipeDesde(porConversa.get(l.id) ?? []) : null,
    })),
  };
}

export async function configurarRedes(c: Contexto, d: { ativo: boolean }) {
  const acesso = await exigirMimo(c.supabase, c.userId);
  if (acesso.papel !== "administrador")
    throw Error("Só o administrador liga e desliga o agente das redes.");
  const r = await banco().from("mimo_redes_agente").upsert(
    {
      empresa_id: acesso.empresaId,
      ativo: d.ativo,
      atualizado_por: c.userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "empresa_id" },
  );
  if (r.error) throw Error("Não foi possível salvar.");
  return { ativo: d.ativo };
}

/**
 * Equipe assume (o agente para) ou devolve ao agente. Na devolução, se a última mensagem é da
 * loja e ficou sem resposta (chegou com a equipe), o agente responde logo; senão, espera a próxima.
 */
export async function assumirConversaRedes(
  c: Contexto,
  d: { id: string; para: "equipe" | "agente" },
) {
  const acesso = await exigirMimo(c.supabase, c.userId);
  if (acesso.papel !== "administrador" && acesso.papel !== "gestor") throw Error("Acesso negado.");
  const r = await banco()
    .from("mimo_redes_conversas")
    .update({
      estado: d.para,
      motivo: d.para === "equipe" ? "A equipe assumiu pelo painel." : "",
      proxima_em: null,
      reserva: null,
      tentativas: 0,
      updated_at: new Date().toISOString(),
    })
    .eq("id", d.id)
    .eq("empresa_id", acesso.empresaId)
    .select("id");
  if (r.error || !r.data?.length) throw Error("Não foi possível mudar a conversa.");
  if (d.para === "agente") await agendarPendenteRedes(acesso.empresaId, d.id);
  return { id: d.id, estado: d.para };
}

/** A loja disse à equipe que quer receber as novidades (ou voltou atrás). Não envia nada. */
export async function autorizarConversaRedes(c: Contexto, d: { id: string; autorizou: boolean }) {
  const acesso = await exigirMimo(c.supabase, c.userId);
  if (acesso.papel !== "administrador" && acesso.papel !== "gestor") throw Error("Acesso negado.");
  const r = await banco()
    .from("mimo_redes_conversas")
    .update({
      autorizou_em: d.autorizou ? new Date().toISOString() : null,
      autorizou_por: d.autorizou ? c.userId : null,
    })
    .eq("id", d.id)
    .eq("empresa_id", acesso.empresaId)
    .select("id");
  if (r.error || !r.data?.length) throw Error("Não foi possível salvar a autorização.");
  return { id: d.id, autorizou: d.autorizou };
}

/** Vem depois de mudar o estado: mensagem que chegar no meio já é agendada pelo webhook. */
async function agendarPendenteRedes(empresaId: string, id: string) {
  const falha = "A conversa voltou ao agente, mas ele só responde a próxima mensagem da loja.";
  const ultima = await banco()
    .from("mimo_redes_mensagens")
    .select("direcao")
    .eq("conversa_id", id)
    .order("created_at", { ascending: false })
    .limit(1);
  if (ultima.error) throw Error(falha);
  if (ultima.data?.[0]?.direcao !== "recebida") return;
  const r = await banco()
    .from("mimo_redes_conversas")
    .update({ proxima_em: new Date().toISOString() })
    .eq("id", id)
    .eq("empresa_id", empresaId)
    .eq("estado", "agente")
    .is("proxima_em", null);
  if (r.error) throw Error(falha);
}

/**
 * A equipe responde a loja pelo próprio chip, sem pegar o celular. A conversa passa para a
 * equipe antes do envio (o agente não fala junto) e o texto fica como "pendente" para o eco do
 * webhook não registrar a mesma mensagem duas vezes.
 */
export async function responderConversaRedes(
  c: Contexto,
  d: { id: string; texto: string; para?: "loja" | "compras" },
  deps: DependenciasResposta = {},
) {
  const acesso = await exigirMimo(c.supabase, c.userId);
  if (acesso.papel !== "administrador" && acesso.papel !== "gestor") throw Error("Acesso negado.");
  const texto = d.texto.trim();
  if (!texto) throw Error("Escreva a mensagem.");
  if (d.para === "compras") return chamarCompras(acesso.empresaId, d.id, texto, deps, c.userId);
  const db = banco();
  const conv = await db
    .from("mimo_redes_conversas")
    .update({
      estado: "equipe",
      motivo: "A equipe respondeu pelo painel.",
      proxima_em: null,
      reserva: null,
      tentativas: 0,
      pendente: texto,
      updated_at: new Date().toISOString(),
    })
    .eq("id", d.id)
    .eq("empresa_id", acesso.empresaId)
    .select("id,vinculo_id,telefone");
  const linha = conv.data?.[0] as { id: string; vinculo_id: string; telefone: string } | undefined;
  if (conv.error || !linha) throw Error("Conversa não encontrada.");
  const id = await enviarPeloChip(acesso.empresaId, linha.vinculo_id, linha.telefone, texto, deps);
  const m = await db.from("mimo_redes_mensagens").insert({
    conversa_id: linha.id,
    direcao: "equipe",
    texto: texto.slice(0, 4000),
    message_id: id ? id.slice(0, 200) : null,
  });
  if (m.error && m.error.code !== "23505") console.error("[mimo-redes] registro do envio", m.error);
  return { id: linha.id, enviada: true };
}

type DependenciasResposta = {
  token?: (empresa: string, vinculo: string) => Promise<string>;
  enviar?: (token: string, telefone: string, texto: string) => Promise<string | null>;
};

async function enviarPeloChip(
  empresa: string,
  vinculo: string,
  telefone: string,
  texto: string,
  deps: DependenciasResposta,
) {
  const token = await (deps.token ?? ((e, v) => tokenRemetenteProspeccao(supabaseAdmin, e, v)))(
    empresa,
    vinculo,
  ).catch(() => {
    throw Error("O chip desta conversa não está conectado. Reconecte em Números de disparo.");
  });
  return (
    deps.enviar ?? (async (t, n, x) => (await uazSendText(t, n, x, { delay: 1500 })).id ?? null)
  )(token, telefone, texto).catch(() => {
    throw Error("O WhatsApp não aceitou o envio. Tente de novo em instantes.");
  });
}

/**
 * Chama, pelo mesmo chip, o contato de compras que a loja indicou. A resposta dele chega como
 * lead comum (não é conversa de campanha, então o agente das redes não responde).
 */
async function chamarCompras(
  empresa: string,
  id: string,
  texto: string,
  deps: DependenciasResposta,
  autor: string,
) {
  const db = banco();
  const conv = await db
    .from("mimo_redes_conversas")
    .select("id,vinculo_id,contato_compras")
    .eq("id", id)
    .eq("empresa_id", empresa)
    .maybeSingle();
  const linha = conv.data as {
    id: string;
    vinculo_id: string;
    contato_compras: { nome?: string; telefone?: string } | null;
  } | null;
  if (conv.error || !linha) throw Error("Conversa não encontrada.");
  const telefone = telefoneRedes(linha.contato_compras?.telefone);
  if (!telefone) throw Error("Esta loja não indicou um contato de compras válido.");
  const saiu = await db
    .from("mimo_prospeccao_saidas")
    .select("telefone")
    .eq("empresa_id", empresa)
    .eq("telefone", telefone)
    .maybeSingle();
  if (saiu.error) throw Error("Não foi possível conferir a lista de quem pediu para sair.");
  if (saiu.data) throw Error("Este contato pediu para não receber mensagens.");
  const msg = await enviarPeloChip(empresa, linha.vinculo_id, telefone, texto, deps);
  await registrarCompras(linha.id, texto, msg, true, autor);
  return { id: linha.id, enviada: true };
}

async function registrarCompras(
  id: string,
  texto: string,
  messageId: string | null,
  ok: boolean,
  autor?: string,
) {
  const r = await banco().rpc("mimo_redes_compras_registrar", {
    _id: id,
    _texto: texto,
    _message_id: messageId,
    _ok: ok,
    ...(autor ? { _autor: autor } : {}),
  });
  if (r.error) console.error("[mimo-redes] registro do contato de compras", r.error.code);
}

export type DependenciasCompras = {
  reservar(): Promise<unknown>;
  token(empresa: string, vinculo: string): Promise<string>;
  enviar(token: string, telefone: string, texto: string): Promise<string | null>;
  registrar(id: string, texto: string, messageId: string | null, ok: boolean): Promise<void>;
};

/**
 * A loja indicou quem compra: o mesmo chip da campanha chama essa pessoa com a mensagem padrão.
 * A resposta dela chega como lead comum, para a equipe.
 */
export async function chamarComprasRedes(
  d: DependenciasCompras,
): Promise<"ocioso" | "chamado" | "pulado" | "falha"> {
  const bruto = await d.reservar();
  if (!bruto) return "ocioso";
  const r = lerReservaComprasRedes(bruto);
  if (r.pular) return "pulado";
  const texto = mensagemComprasRedes(r);
  try {
    const token = await d.token(r.empresa_id, r.vinculo_id);
    const id = await d.enviar(token, r.telefone, texto);
    await d.registrar(r.id, texto, id, true);
    return "chamado";
  } catch (e) {
    console.error("[mimo-redes] chamar contato de compras", curto(e));
    await d.registrar(r.id, texto, null, false);
    return "falha";
  }
}

function executarComprasMimo() {
  return chamarComprasRedes({
    reservar: async () => {
      const r = await banco().rpc("mimo_redes_compras_reservar", {});
      if (r.error) {
        if (TABELA_AUSENTE.includes(r.error.code) || r.error.code === "42883") return null;
        throw Error("redes_compras_reserva_falhou");
      }
      return r.data;
    },
    token: (e, v) => tokenRemetenteProspeccao(supabaseAdmin, e, v),
    enviar: async (t, n, x) =>
      (await uazSendText(t, n, x, { delay: tempoDigitandoRedes(x) })).id ?? null,
    registrar: registrarCompras,
  });
}
