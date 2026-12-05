import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import {
  detectarLeadQuente,
  textoAlertaQuente,
  type MensagemObservada,
  type SinalQuente,
} from "./mimo-agente-quentes";
import { obterRemetenteAgente } from "./mimo-agente-worker.server";
import { dadosAgenteSchema, recusaMinimoParaConsumoAgente } from "./mimo-agente";
import { lerFichaRevendaAgente } from "./mimo-agente-revenda.server";
import { resumoFichaRevendaAgente } from "./mimo-agente-revenda";
import { processarAvisoInterno } from "./mimo-follow-aviso-processador";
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
/**
 * The live (non-pilot) agent conversation of this lead, read only. `qualificando` means the agent is
 * still collecting name, state and branch: it worked this conversation in the last day and has not
 * handed it off. Any read failure yields null, so a missing detail never blocks a notice.
 */
async function conversaAgenteDoLead(db: SupabaseClient<Db>, empresa: string, lead: string) {
  try {
    const c = await db.from("mimo_agente_conversas").select("id,estado,dados").eq("empresa_id", empresa)
      .eq("lead_id", lead).eq("piloto", false).order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (c.error || !c.data) return null;
    const f = await db.from("mimo_agente_fila").select("id").eq("empresa_id", empresa).eq("conversa_id", c.data.id)
      .gte("updated_at", new Date(Date.now() - DIA_MS).toISOString()).limit(1);
    return {
      qualificando: c.data.estado === "agente" && !f.error && (f.data?.length ?? 0) > 0,
      dados: dadosAgenteSchema.safeParse(c.data.dados).data,
    };
  } catch {
    return null;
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
    // While the agent is still qualifying, the team hears from its own handoff, which carries name,
    // state and branch. A text-only hot signal reached the sales group first without them, and that
    // notice then held back the complete one for 24 hours (#81, 05/12/2026).
    const qualificando = !recusouMinimo && (await conversaAgenteDoLead(db, a.empresa_id, a.lead_id))?.qualificando;
    await op("registrar_sinal", {
      empresa_id: a.empresa_id,
      lead_id: a.lead_id,
      reserva: a.reserva,
      sequencia: a.sequencia,
      ...(recusouMinimo || qualificando ? { quente: false, motivos: [], evidencias: [] } : detectarLeadQuente(a.mensagens)),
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
  }>("reservar_alerta");
  if (!q) return "sem_alertas";
  const chave = { id: q.id, reserva: q.reserva };
  let grupo: Awaited<ReturnType<typeof uazConfirmarGrupoQuentes>> | null = null;
  const resultado = await processarAvisoInterno({
    preparar: async () => {
      const token = await obterRemetenteAgente(q.empresa_id, q.vinculo_id);
      if (!token) return null;
      if (q.destino.endsWith("@g.us")) grupo = await uazConfirmarGrupoQuentes(token, q.destino);
      const ficha = q.tipo === "lead" ? await lerFichaRevendaAgente(q.empresa_id, q.telefone) : null;
      // A hot-signal notice has no handoff context: use what the agent already confirmed, if any.
      const dados = dadosAgenteSchema.safeParse(q.dados_encaminhamento).data ??
        (q.tipo === "lead" && q.lead_id ? (await conversaAgenteDoLead(db, q.empresa_id, q.lead_id))?.dados : undefined);
      return {
        token,
        numero: q.destino,
        texto:
          q.tipo === "teste"
            ? "MiMo · avisos de leads quentes\nEste destino receberá nome, contato e sinal de interesse dos novos leads qualificados. Nenhum lead antigo foi encaminhado neste teste."
            : textoAlertaQuente(q.nome, q.telefone, q.sinal, { dados, lead: q.lead_id }) +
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
