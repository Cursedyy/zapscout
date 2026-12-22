import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { chamarGemini } from "./gemini.server";
import {
  chamarClaude,
  chamarClaudeComFallback,
  erroComFallbackClaude,
  MODELO_CLAUDE_AGENTE,
} from "./claude.server";
import {
  CONCORRENCIA_AUDITORIA_AGENTE,
  ERRO_RESPOSTA_INVALIDA_AUDITORIA,
  MENSAGENS_AUDITORIA_AGENTE,
  PROMPT_AUDITORIA_AGENTE,
  RITMOS_IA_AUDITORIA,
  SCHEMA_AVALIACAO_AUDITORIA,
  TETO_AUDITORIA_AGENTE,
  categoriaFalhaIaAuditoria,
  classificarMensagensAuditoria,
  comLimiteAuditoria,
  decisaoModeloAuditoria,
  inicioJanelaAuditoria,
  lerAvaliacaoAuditoria,
  mascararTelefoneAuditoria,
  mensagemModeloAuditoria,
  oportunidadeSemModeloAuditoria,
  podeRetomarAuditoria,
  resumoAuditoria,
  retryAfterAuditoria,
  sinaisAuditoriaAgente,
  type ConversaAuditoria,
  type EventoAuditoria,
  type ItemAuditoria,
  type OportunidadeAuditoria,
  type ProvedorIaAuditoria,
  type RespostaLoteAuditoria,
  type SemIaPorAuditoria,
  type SinalAuditoria,
} from "./mimo-agente-auditoria";

/**
 * Agent conversation audit. The evaluation only reads; the writes are the append-only audit record
 * (migration 0079) and the queue of undecided leads the agent resumes (migration 0112). The absence
 * of either never blocks the audit.
 */
// Tables and RPCs of 0079 are not in the generated types until the migration is applied.
const db = supabaseAdmin as unknown as SupabaseClient;
const schemaAusente = (e: { code?: string } | null) =>
  !!e && ["42P01", "42883", "PGRST202", "PGRST205"].includes(e.code ?? "");

const PAGINA_EVENTOS = 1000;
const MAX_PAGINAS_EVENTOS = 40;
const MENSAGENS_TELA = 12;
/** Items per call of mimo_agente_auditoria_itens_registrar (the RPC refuses more than 20). */
const ITENS_POR_REGISTRO = 20;

const pedacos = <T>(lista: T[], n: number) =>
  Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

/** Every non-pilot agent conversation whose lead exchanged a message in the window, newest first. */
export async function candidatasAuditoriaAgente(
  leitor: SupabaseClient,
  empresa: string,
  agora = new Date(),
) {
  const inicio = inicioJanelaAuditoria(agora);
  const ultimaPorLead = new Map<string, string>();
  let completo = true;
  for (let pagina = 0; ; pagina++) {
    if (pagina >= MAX_PAGINAS_EVENTOS) {
      completo = false;
      break;
    }
    const r = await leitor
      .from("mimo_whatsapp_eventos")
      .select("lead_id,contato_em")
      .eq("empresa_id", empresa)
      .gte("contato_em", inicio.toISOString())
      .not("lead_id", "is", null)
      .order("contato_em", { ascending: false })
      .range(pagina * PAGINA_EVENTOS, pagina * PAGINA_EVENTOS + PAGINA_EVENTOS - 1);
    if (r.error) throw Error("Não foi possível ler as mensagens do período.");
    const linhas = (r.data ?? []) as { lead_id: string; contato_em: string }[];
    for (const l of linhas)
      if (!ultimaPorLead.has(l.lead_id)) ultimaPorLead.set(l.lead_id, l.contato_em);
    if (linhas.length < PAGINA_EVENTOS) break;
  }
  const conversas: { id: string; ultima: string }[] = [];
  for (const leads of pedacos([...ultimaPorLead.keys()], 100)) {
    const r = await leitor
      .from("mimo_agente_conversas")
      .select("id,lead_id")
      .eq("empresa_id", empresa)
      .eq("piloto", false)
      .in("lead_id", leads);
    if (r.error) throw Error("Não foi possível ler as conversas do agente.");
    for (const c of (r.data ?? []) as { id: string; lead_id: string }[])
      conversas.push({ id: c.id, ultima: ultimaPorLead.get(c.lead_id) ?? "" });
  }
  conversas.sort((a, b) => b.ultima.localeCompare(a.ultima));
  return {
    inicio: inicio.toISOString(),
    fim: agora.toISOString(),
    total: conversas.length,
    conversas: conversas.slice(0, TETO_AUDITORIA_AGENTE).map((c) => c.id),
    // Only when the period had more messages than the read limit.
    leituraCompleta: completo,
  };
}

/** For "Reavaliar com IA": keeps only the company's non-pilot conversations, in the given order. */
export async function conversasDaEmpresaAuditoria(
  leitor: SupabaseClient,
  empresa: string,
  ids: string[],
) {
  const existentes = new Set<string>();
  for (const parte of pedacos([...new Set(ids)], 100)) {
    const r = await leitor
      .from("mimo_agente_conversas")
      .select("id")
      .eq("empresa_id", empresa)
      .eq("piloto", false)
      .in("id", parte);
    if (r.error) throw Error("Não foi possível ler as conversas do agente.");
    for (const c of (r.data ?? []) as { id: string }[]) existentes.add(c.id);
  }
  return [...new Set(ids)].filter((id) => existentes.has(id));
}

/**
 * Provider of the audit's model calls: Claude Haiku 5.5 when ANTHROPIC_API_KEY exists (as the
 * attendance agent), unless the client already moved the run to Gemini after a fallback.
 */
export function provedorIaAuditoria(pedido?: ProvedorIaAuditoria): ProvedorIaAuditoria {
  return pedido !== "gemini" && process.env.ANTHROPIC_API_KEY ? "claude" : "gemini";
}

const TEMPO_MODELO_AUDITORIA_MS = 25_000;

type RespostaModeloAuditoria = { texto: string; provedor: ProvedorIaAuditoria };
type Modelo = (
  prompt: string,
  conteudo: string,
  contexto: {
    provedor: ProvedorIaAuditoria;
    /**
     * Asked before falling back from Claude to Gemini: true only for the first fallback of the
     * batch (it then moves the batch to Gemini), so concurrent Claude failures never burst the
     * agent's Gemini quota.
     */
    reservarFallback: () => boolean;
  },
) => Promise<string | RespostaModeloAuditoria>;

const geminiAuditoria = async (prompt: string, conteudo: string): Promise<RespostaModeloAuditoria> => ({
  // Same Gemini key and default model as the attendance agent.
  texto: await chamarGemini(prompt, [{ role: "user", content: conteudo }], undefined, {
    timeoutMs: TEMPO_MODELO_AUDITORIA_MS,
  }),
  provedor: "gemini",
});

/**
 * Claude: Haiku 5.5, low effort, structured output (retried once without the schema on a 400).
 * Falls back to Gemini as the agent does, except on Claude's own usage limit (429): Gemini's quota
 * is the agent's, so the audit waits instead (the 429 path stops the batch).
 */
const modeloPadrao: Modelo = async (prompt, conteudo, contexto) => {
  if (contexto.provedor === "gemini") return geminiAuditoria(prompt, conteudo);
  const mensagens = [{ role: "user" as const, content: conteudo }];
  return chamarClaudeComFallback<RespostaModeloAuditoria>({
    rotulo: "[mimo-auditoria]",
    schema: SCHEMA_AVALIACAO_AUDITORIA,
    claude: async (schema) => ({
      texto: await chamarClaude(prompt, mensagens, MODELO_CLAUDE_AGENTE, {
        timeoutMs: TEMPO_MODELO_AUDITORIA_MS,
        effort: "low",
        schema,
      }),
      provedor: "claude",
    }),
    gemini: () => geminiAuditoria(prompt, conteudo),
    permitirFallback: (falha) => falha.categoria !== "limite" && contexto.reservarFallback(),
  });
};

export type OpcoesLoteAuditoria = {
  /** Model calls allowed in this request; 0 records every pending item with `semIaPor`. */
  iaMaximo: number;
  semIaPor?: SemIaPorAuditoria;
  modelo?: Modelo;
  /** Pace the client is driving; the provider actually used is decided by provedorIaAuditoria. */
  provedor?: ProvedorIaAuditoria;
  /** Minimum gap between the starts of two model calls (default: the provider's pace). */
  intervaloMs?: number;
  /** Model calls in flight at once (default: the provider's pace). */
  concorrencia?: number;
  esperar?: (ms: number) => Promise<void>;
  agora?: () => number;
};

type Preparada = {
  base: Omit<
    ItemAuditoria,
    "avaliacao" | "semModeloPor" | "oportunidade" | "motivo" | "proximaAcao"
  >;
  conversa: ConversaAuditoria;
};

/**
 * Audits up to one batch of conversations of the company. Never writes to them.
 * Signals for every conversation first; then the model at the pace of the provider in use
 * (RITMOS_IA_AUDITORIA: Gemini one at a time; Claude a few in flight, starts spaced out).
 * On a 429 the batch stops calling the model: the rest goes back to the client as `adiadas`
 * (not recorded) together with the suggested wait, so the run can resume later.
 * When Claude falls back to Gemini the batch stops starting calls too, and the response says
 * "gemini" so the client continues the run at Gemini's pace.
 */
export async function auditarLoteAgente(
  leitor: SupabaseClient,
  empresa: string,
  ids: string[],
  opcoes: OpcoesLoteAuditoria,
): Promise<Omit<RespostaLoteAuditoria, "salvo"> & { provedor: ProvedorIaAuditoria }> {
  const provedorInicial = provedorIaAuditoria(opcoes.provedor);
  const ritmo = RITMOS_IA_AUDITORIA[provedorInicial];
  const vazio = { itens: [], adiadas: [], chamadasModelo: 0, limite: null, provedor: provedorInicial };
  if (!ids.length) return vazio;
  const modelo = opcoes.modelo ?? modeloPadrao;
  const intervalo = opcoes.intervaloMs ?? ritmo.intervaloMs;
  const concorrencia = Math.max(1, opcoes.concorrencia ?? ritmo.concorrencia);
  // The server enforces the cap of the provider it uses, whatever the client asked.
  const maximo = Math.min(opcoes.iaMaximo, ritmo.lote);
  const esperar = opcoes.esperar ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const agora = opcoes.agora ?? Date.now;
  const conv = await leitor
    .from("mimo_agente_conversas")
    .select("id,lead_id,telefone,estado,motivo")
    .eq("empresa_id", empresa)
    .eq("piloto", false)
    .in("id", ids);
  if (conv.error) throw Error("Não foi possível ler as conversas do agente.");
  const conversas = (conv.data ?? []) as {
    id: string;
    lead_id: string;
    telefone: string;
    estado: string;
    motivo: string;
  }[];
  if (!conversas.length) return vazio;
  const leadsR = await leitor
    .from("mimo_leads")
    .select("id,nome_empresa,nome_contato,etapa")
    .eq("empresa_id", empresa)
    .in(
      "id",
      conversas.map((c) => c.lead_id),
    );
  if (leadsR.error) throw Error("Não foi possível ler os leads das conversas.");
  const leads = new Map(
    (
      (leadsR.data ?? []) as {
        id: string;
        nome_empresa: string;
        nome_contato: string;
        etapa: string;
      }[]
    ).map((l) => [l.id, l]),
  );
  const filaR = await leitor
    .from("mimo_agente_fila")
    .select("conversa_id,message_id")
    .eq("empresa_id", empresa)
    .in(
      "conversa_id",
      conversas.map((c) => c.id),
    )
    .is("solicitado_por", null)
    .not("message_id", "is", null)
    .limit(5000);
  if (filaR.error) throw Error("Não foi possível ler os envios do agente.");
  const enviosAgente = new Map<string, string[]>();
  for (const f of (filaR.data ?? []) as { conversa_id: string; message_id: string }[])
    enviosAgente.set(f.conversa_id, [...(enviosAgente.get(f.conversa_id) ?? []), f.message_id]);

  // Database reads may run in parallel; the model only up to the provider's concurrency.
  const preparadas = await comLimiteAuditoria(
    conversas,
    CONCORRENCIA_AUDITORIA_AGENTE,
    async (c): Promise<Preparada> => {
      const lead = leads.get(c.lead_id);
      const ev = await leitor
        .from("mimo_whatsapp_eventos")
        .select("direcao,texto,contato_em,message_id")
        .eq("empresa_id", empresa)
        .eq("lead_id", c.lead_id)
        .order("contato_em", { ascending: false })
        .limit(MENSAGENS_AUDITORIA_AGENTE);
      if (ev.error) throw Error("Não foi possível ler as mensagens da conversa.");
      const mensagens = classificarMensagensAuditoria(
        (ev.data ?? []) as EventoAuditoria[],
        enviosAgente.get(c.id) ?? [],
      );
      const conversa = {
        estado: c.estado,
        motivo: c.motivo,
        etapa: lead?.etapa ?? null,
        mensagens,
      };
      return {
        conversa,
        base: {
          conversaId: c.id,
          leadId: c.lead_id,
          nome: lead?.nome_empresa || lead?.nome_contato || "Lead sem nome",
          telefone: mascararTelefoneAuditoria(c.telefone),
          estado: c.estado,
          motivoConversa: c.motivo,
          etapa: lead?.etapa ?? null,
          sinais: sinaisAuditoriaAgente(conversa),
          ultimaMensagemEm: mensagens.at(-1)?.em ?? null,
          mensagens: mensagens
            .slice(-MENSAGENS_TELA)
            .map((m) => ({ ...m, texto: m.texto.slice(0, 400) })),
        },
      };
    },
  );

  const semIa = (p: Preparada, por: string): ItemAuditoria => ({
    ...p.base,
    avaliacao: "falha",
    semModeloPor: por,
    // The deterministic signals still surface the lead when the model did not evaluate it.
    oportunidade: oportunidadeSemModeloAuditoria(p.base.sinais),
    motivo:
      por === "pendente_ia"
        ? "Ainda não avaliada pela IA; prioridade pelos sinais encontrados."
        : "Avaliação automática indisponível; prioridade pelos sinais encontrados.",
    proximaAcao: "",
  });

  const itens = new Map<string, ItemAuditoria>();
  const adiadas = new Set<string>();
  const paraModelo: Preparada[] = [];
  for (const p of preparadas) {
    const decisao = decisaoModeloAuditoria(p.conversa);
    if (!decisao.avaliar) {
      itens.set(p.base.conversaId, {
        ...p.base,
        avaliacao: "sem_modelo",
        semModeloPor: decisao.motivo,
        oportunidade: null,
        motivo: "",
        proximaAcao: "",
      });
      continue;
    }
    if (opcoes.iaMaximo <= 0) {
      itens.set(p.base.conversaId, semIa(p, opcoes.semIaPor ?? "pendente_ia"));
      continue;
    }
    paraModelo.push(p);
  }

  let chamadasModelo = 0,
    proximoInicio = Number.NEGATIVE_INFINITY;
  let limite: RespostaLoteAuditoria["limite"] = null;
  // Set by the first Claude -> Gemini fallback: no new calls in this batch (Gemini's pace differs).
  let rebaixado = false;
  const parado = () => !!limite || rebaixado || chamadasModelo >= maximo;
  const reservarFallback = () => {
    if (rebaixado) return false;
    rebaixado = true;
    return true;
  };
  /** Waits for this call's start slot: starts are at least `intervalo` apart, also in parallel. */
  const aguardarVez = async () => {
    const inicio = Math.max(agora(), proximoInicio);
    proximoInicio = inicio + intervalo;
    const falta = inicio - agora();
    if (falta > 0) await esperar(falta);
  };
  await comLimiteAuditoria(paraModelo, concorrencia, async (p) => {
    if (parado()) return void adiadas.add(p.base.conversaId);
    await aguardarVez();
    // The limit or a fallback may have come while this one waited for its slot.
    if (parado()) return void adiadas.add(p.base.conversaId);
    chamadasModelo++;
    try {
      const r = await modelo(
        PROMPT_AUDITORIA_AGENTE,
        mensagemModeloAuditoria(p.conversa, p.base.sinais),
        { provedor: provedorInicial, reservarFallback },
      );
      const avaliacao = lerAvaliacaoAuditoria(typeof r === "string" ? r : r.texto);
      if (!avaliacao) throw Error(ERRO_RESPOSTA_INVALIDA_AUDITORIA);
      itens.set(p.base.conversaId, {
        ...p.base,
        avaliacao: "modelo",
        oportunidade: avaliacao.oportunidade,
        motivo: avaliacao.motivo,
        proximaAcao: avaliacao.proxima_acao,
      });
    } catch (e) {
      const categoria = categoriaFalhaIaAuditoria(e);
      if (categoria === "limite_uso") {
        // Stop calling the model in this batch: this one and the rest are retried by the client.
        limite ??= { esperarS: retryAfterAuditoria(e) };
        adiadas.add(p.base.conversaId);
        return;
      }
      // Claude failed while another call of the batch already took the Gemini fallback: retried
      // by the client on Gemini instead of being recorded as a failure.
      if (rebaixado && erroComFallbackClaude(e) && process.env.GEMINI_API_KEY) {
        adiadas.add(p.base.conversaId);
        return;
      }
      itens.set(p.base.conversaId, semIa(p, categoria));
    }
  });
  return {
    itens: conversas.flatMap((c) => itens.get(c.id) ?? []),
    adiadas: preparadas.map((p) => p.base.conversaId).filter((id) => adiadas.has(id)),
    chamadasModelo,
    limite,
    provedor: rebaixado ? "gemini" : provedorInicial,
  };
}

/** Opens the run record; null while migration 0079 is not applied. */
export async function iniciarRegistroAuditoria(
  empresa: string,
  ator: string,
  janela: { inicio: string; fim: string; total: number; auditadas: number },
) {
  const r = await db.rpc("mimo_agente_auditoria_iniciar", {
    _empresa: empresa,
    _ator: ator,
    _inicio: janela.inicio,
    _fim: janela.fim,
    _candidatas: janela.total,
    _auditadas: janela.auditadas,
  });
  if (schemaAusente(r.error)) return null;
  if (r.error) throw Error("Não foi possível registrar a auditoria.");
  return r.data as string;
}

/** Appends items to the run (idempotent per conversation), in calls of at most 20 items. */
export async function registrarItensAuditoria(
  empresa: string,
  ator: string,
  auditoria: string,
  itens: ItemAuditoria[],
) {
  let ok = true;
  for (const parte of itens.length ? pedacos(itens, ITENS_POR_REGISTRO) : [[]]) {
    const r = await db.rpc("mimo_agente_auditoria_itens_registrar", {
      _empresa: empresa,
      _ator: ator,
      _auditoria: auditoria,
      _itens: parte.map((i) => ({
        conversa_id: i.conversaId,
        oportunidade: i.oportunidade ?? "",
        avaliacao: i.avaliacao,
        sem_modelo_por: (i.semModeloPor ?? "").slice(0, 40),
        motivo: i.motivo,
        proxima_acao: i.proximaAcao,
        sinais: i.sinais,
        estado: i.estado,
        motivo_conversa: i.motivoConversa,
        etapa: i.etapa ?? "",
        ultima_mensagem_em: i.ultimaMensagemEm ?? "",
      })),
    });
    if (r.error) ok = false;
  }
  return ok;
}

/**
 * Hands the undecided leads of a batch back to the agent and marks when each one goes out. The RPC
 * holds every rule (who is undecided, pace, hours) and resumes at most once per lead message.
 */
export async function retomarItensAuditoria(empresa: string, ator: string, itens: ItemAuditoria[]) {
  const conversas = itens.filter(podeRetomarAuditoria).map((i) => i.conversaId);
  const quando = new Map<string, string>();
  for (const parte of pedacos(conversas, ITENS_POR_REGISTRO)) {
    const r = await db.rpc("mimo_agente_auditoria_retomar", {
      _empresa: empresa,
      _ator: ator,
      _conversas: parte,
    });
    if (r.error) return { itens, retomada: false };
    for (const x of (r.data ?? []) as { conversa: string; em: string }[]) quando.set(x.conversa, x.em);
  }
  return {
    itens: itens.map((i) => ({ ...i, retomadaEm: quando.get(i.conversaId) })),
    retomada: true,
  };
}

type LinhaExecucao = {
  id: string;
  ator_id: string;
  created_at: string;
  periodo_inicio: string;
  periodo_fim: string;
  candidatas: number;
  auditadas: number;
};
type LinhaItem = {
  auditoria_id: string;
  conversa_id: string;
  oportunidade: OportunidadeAuditoria | null;
  avaliacao: ItemAuditoria["avaliacao"];
  sem_modelo_por: string;
  motivo: string;
  proxima_acao: string;
  sinais: SinalAuditoria[];
  estado: string;
  motivo_conversa: string;
  etapa: string | null;
  ultima_mensagem_em: string | null;
};

/** Latest runs, read with the caller's client (RLS: administrador/gestor). */
export async function historicoAuditoriasAgente(cliente: SupabaseClient, empresa: string) {
  const r = await cliente
    .from("mimo_agente_auditorias")
    .select("id,ator_id,created_at,periodo_inicio,periodo_fim,candidatas,auditadas")
    .eq("empresa_id", empresa)
    .order("created_at", { ascending: false })
    .limit(10);
  if (schemaAusente(r.error)) return { disponivel: false as const, execucoes: [] };
  if (r.error) throw Error("Não foi possível ler o histórico de auditorias.");
  const execucoes = (r.data ?? []) as LinhaExecucao[];
  // One read per run: a single read over 10 runs of up to 1000 items would hit the row cap.
  const resumos = await Promise.all(
    execucoes.map(async (e) => {
      const itens = await cliente
        .from("mimo_agente_auditoria_itens")
        .select("oportunidade,estado,avaliacao,sem_modelo_por")
        .eq("empresa_id", empresa)
        .eq("auditoria_id", e.id)
        .limit(TETO_AUDITORIA_AGENTE);
      if (itens.error) throw Error("Não foi possível ler o histórico de auditorias.");
      return resumoAuditoria(
        (
          (itens.data ?? []) as Pick<
            LinhaItem,
            "oportunidade" | "estado" | "avaliacao" | "sem_modelo_por"
          >[]
        ).map((i) => ({ ...i, semModeloPor: i.sem_modelo_por })),
      );
    }),
  );
  return {
    disponivel: true as const,
    execucoes: execucoes.map((e, k) => ({
      id: e.id,
      atorId: e.ator_id,
      criadaEm: e.created_at,
      periodoInicio: e.periodo_inicio,
      periodoFim: e.periodo_fim,
      candidatas: e.candidatas,
      auditadasPrevistas: e.auditadas,
      resumo: resumos[k],
    })),
  };
}

/** Items of one saved run, with current names (no messages are stored in the audit). */
export async function itensAuditoriaAgente(
  cliente: SupabaseClient,
  empresa: string,
  auditoria: string,
): Promise<ItemAuditoria[]> {
  const r = await cliente
    .from("mimo_agente_auditoria_itens")
    .select(
      "auditoria_id,conversa_id,oportunidade,avaliacao,sem_modelo_por,motivo,proxima_acao,sinais,estado,motivo_conversa,etapa,ultima_mensagem_em",
    )
    .eq("empresa_id", empresa)
    .eq("auditoria_id", auditoria)
    .limit(TETO_AUDITORIA_AGENTE);
  if (schemaAusente(r.error)) return [];
  if (r.error) throw Error("Não foi possível ler a auditoria.");
  const linhas = (r.data ?? []) as LinhaItem[];
  if (!linhas.length) return [];
  const conversas = new Map<string, { id: string; lead_id: string; telefone: string }>();
  for (const parte of pedacos(
    linhas.map((l) => l.conversa_id),
    100,
  )) {
    const conv = await cliente
      .from("mimo_agente_conversas")
      .select("id,lead_id,telefone")
      .eq("empresa_id", empresa)
      .in("id", parte);
    if (conv.error) throw Error("Não foi possível ler as conversas do agente.");
    for (const c of (conv.data ?? []) as { id: string; lead_id: string; telefone: string }[])
      conversas.set(c.id, c);
  }
  const leadIds = [...new Set([...conversas.values()].map((c) => c.lead_id).filter(Boolean))];
  const leads = new Map<string, { id: string; nome_empresa: string; nome_contato: string }>();
  for (const parte of pedacos(leadIds, 100)) {
    const leadsR = await cliente
      .from("mimo_leads")
      .select("id,nome_empresa,nome_contato")
      .eq("empresa_id", empresa)
      .in("id", parte);
    if (leadsR.error) throw Error("Não foi possível ler os leads das conversas.");
    for (const l of (leadsR.data ?? []) as {
      id: string;
      nome_empresa: string;
      nome_contato: string;
    }[])
      leads.set(l.id, l);
  }
  return linhas.map((l) => {
    const c = conversas.get(l.conversa_id);
    const lead = c ? leads.get(c.lead_id) : undefined;
    return {
      conversaId: l.conversa_id,
      leadId: c?.lead_id ?? null,
      nome: lead?.nome_empresa || lead?.nome_contato || "Lead sem nome",
      telefone: c ? mascararTelefoneAuditoria(c.telefone) : "•••",
      estado: l.estado,
      motivoConversa: l.motivo_conversa,
      etapa: l.etapa,
      sinais: l.sinais,
      avaliacao: l.avaliacao,
      semModeloPor: l.sem_modelo_por || undefined,
      oportunidade: l.oportunidade,
      motivo: l.motivo,
      proximaAcao: l.proxima_acao,
      ultimaMensagemEm: l.ultima_mensagem_em,
      mensagens: [],
    };
  });
}
