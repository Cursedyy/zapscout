import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { chamarGemini } from "./gemini.server";
import {
  CONCORRENCIA_AUDITORIA_AGENTE,
  ERRO_RESPOSTA_INVALIDA_AUDITORIA,
  INTERVALO_IA_AUDITORIA_MS,
  MENSAGENS_AUDITORIA_AGENTE,
  PROMPT_AUDITORIA_AGENTE,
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
  resumoAuditoria,
  retryAfterAuditoria,
  sinaisAuditoriaAgente,
  type ConversaAuditoria,
  type EventoAuditoria,
  type ItemAuditoria,
  type OportunidadeAuditoria,
  type RespostaLoteAuditoria,
  type SemIaPorAuditoria,
  type SinalAuditoria,
} from "./mimo-agente-auditoria";

/**
 * Agent conversation audit. Read-only over conversations, leads, queue and messages: the only write
 * is the append-only audit record (migration 0079), and its absence never blocks the audit.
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

type Modelo = (prompt: string, conteudo: string) => Promise<string>;
const modeloPadrao: Modelo = (prompt, conteudo) =>
  // Same provider, key and default model as the attendance agent.
  chamarGemini(prompt, [{ role: "user", content: conteudo }], undefined, { timeoutMs: 25_000 });

export type OpcoesLoteAuditoria = {
  /** Model calls allowed in this request; 0 records every pending item with `semIaPor`. */
  iaMaximo: number;
  semIaPor?: SemIaPorAuditoria;
  modelo?: Modelo;
  /** Minimum gap between the starts of two model calls (the audit's pace). */
  intervaloMs?: number;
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
 * Signals for every conversation first; then the model, one call at a time at the audit's pace.
 * On a 429 the batch stops calling the model: the rest goes back to the client as `adiadas`
 * (not recorded) together with the suggested wait, so the run can resume later.
 */
export async function auditarLoteAgente(
  leitor: SupabaseClient,
  empresa: string,
  ids: string[],
  opcoes: OpcoesLoteAuditoria,
): Promise<Omit<RespostaLoteAuditoria, "salvo">> {
  const vazio = { itens: [], adiadas: [], chamadasModelo: 0, limite: null };
  if (!ids.length) return vazio;
  const modelo = opcoes.modelo ?? modeloPadrao;
  const intervalo = opcoes.intervaloMs ?? INTERVALO_IA_AUDITORIA_MS;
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

  // Database reads may run in parallel; the model never does.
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
  const adiadas: string[] = [];
  let chamadasModelo = 0,
    ultimaChamada = Number.NEGATIVE_INFINITY;
  let limite: RespostaLoteAuditoria["limite"] = null;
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
    if (limite || chamadasModelo >= opcoes.iaMaximo) {
      adiadas.push(p.base.conversaId);
      continue;
    }
    const falta = ultimaChamada + intervalo - agora();
    if (falta > 0) await esperar(falta);
    ultimaChamada = agora();
    chamadasModelo++;
    try {
      const avaliacao = lerAvaliacaoAuditoria(
        await modelo(PROMPT_AUDITORIA_AGENTE, mensagemModeloAuditoria(p.conversa, p.base.sinais)),
      );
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
        limite = { esperarS: retryAfterAuditoria(e) };
        adiadas.push(p.base.conversaId);
        continue;
      }
      itens.set(p.base.conversaId, semIa(p, categoria));
    }
  }
  return {
    itens: conversas.flatMap((c) => itens.get(c.id) ?? []),
    adiadas,
    chamadasModelo,
    limite,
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
