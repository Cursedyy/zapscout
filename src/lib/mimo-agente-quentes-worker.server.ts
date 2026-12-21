import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import {
  dadosParaAvisoQuente,
  detectarLeadQuente,
  textoAlertaQuente,
  type MensagemObservada,
  type SinalQuente,
} from "./mimo-agente-quentes";
import { obterRemetenteAgente } from "./mimo-agente-worker.server";
import { dadosAgenteSchema, memoriaClienteAgente, recusaMinimoParaConsumoAgente } from "./mimo-agente";
import { lerFichaRevendaAgente } from "./mimo-agente-revenda.server";
import { dadosFichaRevendaAgente, resumoFichaRevendaAgente } from "./mimo-agente-revenda";
import { processarAvisoInterno } from "./mimo-follow-aviso-processador";
import { avisoPilotoB, transicaoPilotoBNoTexto } from "./mimo-agente-piloto-ab";
import {
  uazSendText,
  uazLocalizarGrupoQuentes,
  uazConfirmarGrupoQuentes,
  uazEnviarGrupoQuentes,
} from "./uazapi.server";
type Db = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      mimo_quentes_operar: { Args: { _acao: string; _p: Json }; Returns: Json };
      mimo_quentes_grupo: { Args: { _acao: string; _p: Json }; Returns: Json };
    };
  };
};
const DIA_MS = 24 * 60 * 60 * 1000;
/** Queue states in which the agent still answers this conversation (cancelled/uncertain ones do not). */
const FILA_EM_ATENDIMENTO = ["pendente", "reservada", "enviando", "enviada"];
/**
 * The live (non-pilot) agent conversation of this lead, read only. `atendendo` means the agent can
 * still qualify it right now: conversation in `agente`, agent in commercial mode (`ativo`) on this
 * conversation's number, and its latest queue row alive and from the last day. A pilot switch, a
 * pause or a cancelled queue all clear it. Any read failure yields null, so nothing is suppressed.
 */
async function conversaAgenteDoLead(db: SupabaseClient<Db>, empresa: string, lead: string) {
  try {
    const c = await db.from("mimo_agente_conversas").select("id,estado,dados,vinculo_id").eq("empresa_id", empresa)
      .eq("lead_id", lead).eq("piloto", false).order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (c.error || !c.data) return null;
    const dados = dadosAgenteSchema.safeParse(c.data.dados).data;
    if (c.data.estado !== "agente") return { atendendo: false, dados };
    const [cfg, f] = await Promise.all([
      db.from("mimo_agente_config").select("modo,vinculo_id").eq("empresa_id", empresa).maybeSingle(),
      db.from("mimo_agente_fila").select("estado,updated_at").eq("empresa_id", empresa).eq("conversa_id", c.data.id)
        .order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const atendendo = !cfg.error && cfg.data?.modo === "ativo" && cfg.data.vinculo_id === c.data.vinculo_id &&
      !f.error && !!f.data && FILA_EM_ATENDIMENTO.includes(f.data.estado) &&
      Date.parse(f.data.updated_at) > Date.now() - DIA_MS;
    return { atendendo, dados };
  } catch {
    return null;
  }
}
/**
 * Name, state and branch for a hot-signal notice: what the agent saved plus what the lead answered in
 * the recorded messages. The service role may lack SELECT on the agent tables (migration 0088), so the
 * messages alone must be enough (case 07/12/2026: "Hércules", "Uberaba MG" reported as not collected).
 */
/** Send time of the B-pilot handoff when it is the lead's latest sent message (A×B pilot, 16 to 18/12/2026). */
async function transicaoPilotoBDoLead(db: SupabaseClient<Db>, empresa: string, lead: string) {
  try {
    const e = await db.from("mimo_whatsapp_eventos").select("texto,contato_em").eq("empresa_id", empresa)
      .eq("lead_id", lead).eq("direcao", "enviada").order("contato_em", { ascending: false }).limit(1).maybeSingle();
    return !e.error && transicaoPilotoBNoTexto(e.data?.texto) ? Date.parse(e.data!.contato_em) : null;
  } catch {
    return null;
  }
}
async function dadosDoLead(db: SupabaseClient<Db>, empresa: string, lead: string) {
  const salvos = (await conversaAgenteDoLead(db, empresa, lead))?.dados;
  try {
    const e = await db.from("mimo_whatsapp_eventos").select("direcao,texto").eq("empresa_id", empresa)
      .eq("lead_id", lead).order("contato_em", { ascending: false }).order("id", { ascending: false }).limit(40);
    if (e.error || !e.data?.length) return salvos;
    return memoriaClienteAgente([...e.data].reverse().map(m => ({
      role: m.direcao === "recebida" ? "user" as const : "assistant" as const, content: m.texto ?? "",
    })), salvos ?? {});
  } catch {
    return salvos;
  }
}
/** The handoff reason of an agent handoff notice; undefined when unknown (a hot signal, or a read failure). */
async function motivoDoEncaminhamento(db: SupabaseClient<Db>, empresa: string, fila?: string | null) {
  if (!fila) return undefined;
  try {
    const f = await db.from("mimo_agente_fila").select("resultado").eq("empresa_id", empresa).eq("id", fila).maybeSingle();
    const r = f.data?.resultado;
    return r && typeof r === "object" && !Array.isArray(r) && typeof r.motivo === "string" ? r.motivo : undefined;
  } catch {
    return undefined;
  }
}
export async function executarObservacaoMimo() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as SupabaseClient<Db>;
  const op = async <T>(acao: string, p: unknown = {}): Promise<T> => {
    const r = await db.rpc("mimo_quentes_operar", { _acao: acao, _p: p as Json });
    if (r.error) throw Error("observacao_indisponivel");
    return r.data as T;
  };
  const grupoOp = async <T>(acao: string, p: unknown = {}): Promise<T> => {
    const r = await db.rpc("mimo_quentes_grupo", { _acao: acao, _p: p as Json });
    if (r.error) throw Error("grupo_configuracao_indisponivel");
    return r.data as T;
  };
  const pedido = await grupoOp<null | {
    empresa: string;
    vinculo: string;
    versao: number;
    status: string;
    atualizar?: boolean;
  }>("consultar");
  if (pedido?.status === "pendente") {
    const token = await obterRemetenteAgente(pedido.empresa, pedido.vinculo);
    if (!token) return "remetente_pendente";
    try {
      const jid = await uazLocalizarGrupoQuentes(token, pedido.atualizar === true);
      const grupo = await uazConfirmarGrupoQuentes(token, jid);
      await grupoOp("confirmar", {
        empresa: pedido.empresa,
        versao: pedido.versao,
        jid: grupo.jid,
        nome: grupo.nome,
      });
    } catch (erro) {
      await grupoOp("diagnostico", {
        empresa: pedido.empresa,
        versao: pedido.versao,
        erro: erro instanceof Error ? erro.message : "grupo_indisponivel",
      });
      return "grupo_pendente";
    }
  } else if (pedido?.status === "teste")
    await grupoOp("ativar", { empresa: pedido.empresa, versao: pedido.versao });
  // docs/migracoes-preparadas/mimo-quentes-adiar-analise.sql; false (or missing) means analyse now.
  const adiarAnalise = async (a: { empresa_id: string; lead_id: string; reserva: string; sequencia: number }) => {
    try {
      const r = await db.rpc("mimo_quentes_operar", { _acao: "adiar_analise", _p: {
        empresa_id: a.empresa_id, lead_id: a.lead_id, reserva: a.reserva, sequencia: a.sequencia,
      } as Json });
      return !r.error && r.data === true;
    } catch {
      return false;
    }
  };
  // Bounded batches drain bursts without delaying the internal notification indefinitely.
  for (let i = 0; i < 8; i++) {
    const a = await op<null | {
      empresa_id: string;
      lead_id: string;
      reserva: string;
      sequencia: number;
      mensagens: MensagemObservada[];
    }>("reservar_analise");
    if (!a) break;
    const recusouMinimo = recusaMinimoParaConsumoAgente(a.mensagens.map(m => ({
      role: m.direcao === "recebida" ? "user" : "assistant", content: m.texto,
    })));
    // While the agent can still qualify the lead, the team hears from its own handoff, which carries
    // name, state and branch: a text-only hot signal reached the sales group first without them and
    // then held back the complete notice for 24 hours (#81, 05/12/2026). The analysis is postponed,
    // never concluded as not hot, so it runs again once the agent stops (pause, pilot, handoff) or
    // 24 hours after the message. Without the prepared SQL the postponement fails and the detector
    // runs as before.
    if (!recusouMinimo && (await conversaAgenteDoLead(db, a.empresa_id, a.lead_id))?.atendendo &&
      await adiarAnalise(a)) continue;
    await op("registrar_sinal", {
      empresa_id: a.empresa_id,
      lead_id: a.lead_id,
      reserva: a.reserva,
      sequencia: a.sequencia,
      ...(recusouMinimo ? { quente: false, motivos: [], evidencias: [] } : detectarLeadQuente(a.mensagens)),
    });
  }
  const q = await op<null | {
    id: string;
    reserva: string;
    empresa_id: string;
    vinculo_id: string;
    config_versao: number;
    destino: string;
    tipo: "teste" | "lead";
    nome: string;
    telefone: string;
    sinal: SinalQuente;
    lead_id?: string;
    dados_encaminhamento?: unknown;
    encaminhamento_fila_id?: string | null;
  }>("reservar_alerta");
  if (!q) return "sem_alertas";
  const chave = { id: q.id, reserva: q.reserva };
  // A hot-signal notice has no handoff context: use what the agent already confirmed, if any.
  const dadosLidos = dadosAgenteSchema.safeParse(q.dados_encaminhamento).data ??
    (q.tipo === "lead" && q.lead_id ? await dadosDoLead(db, q.empresa_id, q.lead_id) : undefined);
  // The verified resale form also supplies name, state and channel (conversation answers win).
  const ficha = q.tipo === "lead" ? await lerFichaRevendaAgente(q.empresa_id, q.telefone) : null;
  const dados = q.tipo === "lead"
    ? dadosParaAvisoQuente(q.sinal, dadosFichaRevendaAgente(ficha, dadosLidos ?? {}),
      await motivoDoEncaminhamento(db, q.empresa_id, q.encaminhamento_fila_id))
    : dadosLidos;
  // No name, state and branch: the lead never reaches the sales group. Cancelled, so a later complete
  // hot signal of the same lead can still notify.
  if (q.tipo === "lead" && !dados) {
    await db.from("mimo_agente_alertas").update({ estado: "cancelada", erro: "sem_nome_estado_ramo" })
      .eq("id", q.id).eq("reserva", q.reserva).eq("estado", "reservada");
    return "sem_nome_estado_ramo";
  }
  let grupo: Awaited<ReturnType<typeof uazConfirmarGrupoQuentes>> | null = null;
  const resultado = await processarAvisoInterno({
    preparar: async () => {
      const token = await obterRemetenteAgente(q.empresa_id, q.vinculo_id);
      if (!token) return null;
      if (q.destino.endsWith("@g.us")) grupo = await uazConfirmarGrupoQuentes(token, q.destino);
      const pilotoB = q.tipo === "lead" && q.lead_id ? await transicaoPilotoBDoLead(db, q.empresa_id, q.lead_id) : null;
      return {
        token,
        numero: q.destino,
        texto:
          q.tipo === "teste"
            ? "MiMo · avisos de leads quentes\nEste destino receberá nome, contato e sinal de interesse dos novos leads qualificados. Nenhum lead antigo foi encaminhado neste teste."
            : (pilotoB !== null && Number.isFinite(pilotoB) ? avisoPilotoB(pilotoB) + "\n\n" : "") +
              textoAlertaQuente(q.nome, q.telefone, q.sinal, { dados: dados ?? undefined, lead: q.lead_id }) +
              (ficha ? `\n\n${resumoFichaRevendaAgente(ficha)}` : ""),
      };
    },
    autorizar: () => op<boolean>("autorizar_alerta", chave),
    enviar: (token, numero, texto) =>
      grupo ? uazEnviarGrupoQuentes(token, grupo, texto) : uazSendText(token, numero, texto),
    finalizar: async (aceita, id) => {
      if (!(await op<boolean>("finalizar_alerta", { ...chave, message_id: aceita ? id : null })))
        throw Error("observacao_registro_indisponivel");
    },
  });
  if (q.tipo === "teste" && grupo && resultado === "aceita")
    await grupoOp("ativar", { empresa: q.empresa_id, versao: q.config_versao });
  return resultado;
}
