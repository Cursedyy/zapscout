import { escalacoesQualificadasMimo } from "./mimo-agente-escalacoes.server";
import { avisosSemResposta, leadEncerrado, MARCAS_SEM_RESPOSTA, respondidosPorHumano, textoSemResposta } from "./mimo-agente-sem-resposta";
import { obterRemetenteAgente } from "./mimo-agente-worker.server";
import { processarAvisoInterno } from "./mimo-follow-aviso-processador";
import { uazConfirmarGrupoQuentes, uazEnviarGrupoQuentes, uazSendText } from "./uazapi.server";

const POR_RODADA = 5;

/**
 * Segundo aviso, no mesmo grupo de vendas e com destaque, para o lead qualificado que ninguém da MiMo
 * respondeu em 1 hora útil. Não há no painel número de gestor para avisos; o grupo é onde a equipe já
 * marca o atendimento. Roda no job process-mimo-quentes.
 */
export async function avisarSemRespostaMimo(agora = new Date()) {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const cfg = await db.from("mimo_agente_observacao_config").select("empresa_id,vinculo_id,destino")
    .eq("ativo", true).limit(1).maybeSingle();
  if (cfg.error) throw Error("grupo_indisponivel");
  if (!cfg.data) return "sem_grupo";
  const { empresa_id: empresa, vinculo_id: vinculo, destino } = cfg.data;
  const escalacoes = await escalacoesQualificadasMimo(db, empresa, new Date(agora.getTime() - 7 * 86_400_000).toISOString());
  const candidatos = avisosSemResposta(escalacoes, agora);
  if (!candidatos.length) return "nenhum";

  const ids = candidatos.map((c) => c.lead_id);
  const avisoEm = new Map(candidatos.map((c) => [c.lead_id, c.criado_em]));
  // A análise de sinal quente pode sair até 24 h depois da mensagem do lead.
  const eventos = (direcao: "enviada" | "recebida") => db.from("mimo_whatsapp_eventos").select("lead_id,contato_em,message_id")
    .eq("empresa_id", empresa).eq("direcao", direcao).in("lead_id", ids)
    .gte("contato_em", new Date(Date.parse([...avisoEm.values()].sort()[0]) - 86_400_000).toISOString()).order("contato_em");
  const [marcados, leads, enviadas, recebidas, bloqueadas] = await Promise.all([
    db.from("mimo_agente_alertas").select("lead_id").eq("empresa_id", empresa).in("lead_id", ids)
      .like("erro", "sem_resposta_%"),
    db.from("mimo_leads").select("id,nome_contato,nome_empresa,estado,ramo,telefone_normalizado,etapa,qualificacao,conversao_em")
      .eq("empresa_id", empresa).in("id", ids),
    eventos("enviada"),
    eventos("recebida"),
    db.from("mimo_agente_conversas").select("lead_id").eq("empresa_id", empresa).eq("estado", "bloqueada").in("lead_id", ids),
  ]);
  if (marcados.error || leads.error || enviadas.error || recebidas.error || bloqueadas.error) throw Error("sem_resposta_indisponivel");
  // A resposta conta desde a última mensagem do lead antes do aviso: a equipe pode ter respondido antes de ele nascer.
  const desde = new Map(avisoEm);
  for (const r of recebidas.data ?? [])
    if (r.lead_id && Date.parse(r.contato_em) <= Date.parse(avisoEm.get(r.lead_id)!)) desde.set(r.lead_id, r.contato_em);
  const mids = (enviadas.data ?? []).map((e) => e.message_id);
  const doAgente = mids.length
    ? await db.from("mimo_agente_fila").select("message_id").eq("empresa_id", empresa).is("solicitado_por", null).in("message_id", mids)
    : { data: [], error: null };
  if (doAgente.error) throw Error("sem_resposta_indisponivel");

  const porId = new Map((leads.data ?? []).map((l) => [l.id, l]));
  const avisar = avisosSemResposta(escalacoes, agora, {
    avisados: new Set((marcados.data ?? []).flatMap((m) => (m.lead_id ? [m.lead_id] : []))),
    respondidos: respondidosPorHumano(enviadas.data ?? [], new Set((doAgente.data ?? []).flatMap((f) => (f.message_id ? [f.message_id] : []))), desde),
    encerrados: new Set([...(leads.data ?? []).filter((l) => leadEncerrado(l, avisoEm.get(l.id))).map((l) => l.id), ...(bloqueadas.data ?? []).flatMap((b) => b.lead_id ?? [])]),
  }).filter((c) => porId.has(c.lead_id)).slice(0, POR_RODADA);
  if (!avisar.length) return "nenhum";

  const token = await obterRemetenteAgente(empresa, vinculo);
  if (!token) return "remetente_pendente";
  const grupo = destino.endsWith("@g.us") ? await uazConfirmarGrupoQuentes(token, destino) : null;
  let enviados = 0;
  for (const c of avisar) {
    const r = await processarAvisoInterno({
      preparar: async () => ({ token, numero: destino, texto: textoSemResposta(porId.get(c.lead_id)!, c.enviado_em) }),
      // A marca entra antes do envio: no máximo um segundo aviso por lead, nunca repetido se o envio ficar incerto.
      autorizar: async () => {
        const u = await db.from("mimo_agente_alertas").update({ erro: MARCAS_SEM_RESPOSTA.enviado })
          .eq("id", c.alerta).eq("estado", "aceita").is("erro", null).select("id");
        return !u.error && u.data?.length === 1;
      },
      enviar: (t, numero, texto) => (grupo ? uazEnviarGrupoQuentes(t, grupo, texto) : uazSendText(t, numero, texto)),
      // O id do segundo aviso fica na marca: a equipe também reage nele (sincronizarReacoesMimo).
      finalizar: async (aceita, id) => {
        await db.from("mimo_agente_alertas").update({ erro: aceita ? `${MARCAS_SEM_RESPOSTA.enviado}:${id}` : MARCAS_SEM_RESPOSTA.incerto }).eq("id", c.alerta);
      },
    });
    if (r === "aceita") enviados++;
  }
  return { avisados: enviados };
}
