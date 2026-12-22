import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { exigirMimo } from "./mimo-leads.server";
import { remetentesProspeccao, tokenRemetenteProspeccao } from "./mimo-prospeccao-remetente.server";
import { uazSendText } from "./uazapi.server";
import {
  AQUECIMENTO,
  MAX_PASSOS,
  digitandoMs,
  escolherPar,
  minutosAteResposta,
  relogioSP,
  textoAquecimento,
  validarAte,
  type ChipAquecimento,
  type UsoChip,
} from "./mimo-aquecimento";

/* As tabelas da migração 0092 ainda não estão nos tipos gerados. */
const banco = () => supabaseAdmin as unknown as SupabaseClient;
const TABELA_AUSENTE = ["42P01", "PGRST205", "PGRST202"];

export type ConfigAquecimento = { empresaId: string; ativo: boolean; ate: string };
export type MensagemAgendada = {
  id: string;
  conversa: string;
  passo: number;
  de_vinculo: string;
  para_vinculo: string;
  texto: string;
  agendada_para: string;
};
export type NovaMensagem = {
  empresa_id: string;
  conversa: string;
  passo: number;
  de_vinculo: string;
  para_vinculo: string;
  texto: string;
  agendada_para: string;
};
export type ResultadoAquecimento =
  | "indisponivel"
  | "desligado"
  | "encerrado"
  | "fora_do_horario"
  | "sem_chips"
  | "aguardando"
  | "limite"
  | { enviadas: number; respostas: number; falhas: number; canceladas: number };

export type DependenciasAquecimento = {
  agora(): Date;
  sortear(): number;
  novoId(): string;
  configs(): Promise<ConfigAquecimento[] | null>;
  chips(empresa: string): Promise<ChipAquecimento[]>;
  /** Respostas vencidas, da mais antiga para a mais nova. */
  agendadas(empresa: string, agora: Date, limite: number): Promise<MensagemAgendada[]>;
  /** agendada → enviando; false quando outra execução já pegou a mensagem. */
  reservar(id: string): Promise<boolean>;
  uso(empresa: string, inicioDia: Date): Promise<Map<string, UsoChip>>;
  /** Grava a mensagem (estado "enviando" ou "agendada") e devolve o id. */
  gravar(m: NovaMensagem, estado: "enviando" | "agendada"): Promise<string>;
  enviar(
    empresa: string,
    de: ChipAquecimento,
    para: ChipAquecimento,
    texto: string,
    digitando: number,
  ): Promise<{ id?: string }>;
  concluir(
    id: string,
    estado: "enviada" | "falha" | "cancelada",
    extra?: { messageId?: string; motivo?: string },
  ): Promise<void>;
};

/** Envia uma vez. Nunca repete: uma falha fica registrada e a conversa termina ali. */
async function enviarUmaVez(
  deps: DependenciasAquecimento,
  id: string,
  empresa: string,
  de: ChipAquecimento,
  para: ChipAquecimento,
  texto: string,
) {
  let messageId: string;
  try {
    const r = await deps.enviar(empresa, de, para, texto, digitandoMs(deps.sortear));
    if (!r.id) throw Error("O WhatsApp não confirmou o envio.");
    messageId = r.id;
  } catch (erro) {
    const motivo = erro instanceof Error && erro.message ? erro.message : "Falha no envio.";
    await deps.concluir(id, "falha", { motivo: motivo.slice(0, 300) });
    return false;
  }
  await deps.concluir(id, "enviada", { messageId });
  return true;
}

async function agendarResposta(
  deps: DependenciasAquecimento,
  empresa: string,
  conversa: string,
  passo: number,
  de: ChipAquecimento,
  para: ChipAquecimento,
  textoAnterior: string,
  hora: number,
  agora: Date,
) {
  if (passo >= MAX_PASSOS || deps.sortear() >= AQUECIMENTO.chanceResposta[passo - 1]) return;
  const quando = new Date(agora.getTime() + minutosAteResposta(deps.sortear) * 60_000);
  await deps.gravar(
    {
      empresa_id: empresa,
      conversa,
      passo: passo + 1,
      // A resposta sai de quem recebeu.
      de_vinculo: para.id,
      para_vinculo: de.id,
      texto: textoAquecimento(passo + 1, hora, deps.sortear, textoAnterior),
      agendada_para: quando.toISOString(),
    },
    "agendada",
  );
}

async function aquecerEmpresa(
  deps: DependenciasAquecimento,
  cfg: ConfigAquecimento,
): Promise<ResultadoAquecimento> {
  const agora = deps.agora();
  const { data, hora, inicioDia } = relogioSP(agora);
  if (!cfg.ativo) return "desligado";
  if (data > cfg.ate) return "encerrado";
  if (hora < AQUECIMENTO.horaInicio || hora >= AQUECIMENTO.horaFim) return "fora_do_horario";
  const empresa = cfg.empresaId;
  const chips = await deps.chips(empresa);
  if (chips.length < 2) return "sem_chips";

  // Cada chip entra em no máximo uma ação por execução; as ações rodam em paralelo.
  const resumo = { enviadas: 0, respostas: 0, falhas: 0, canceladas: 0 };
  const ocupados = new Set<string>();
  const tarefas: Promise<void>[] = [];
  const cheio = () => tarefas.length >= AQUECIMENTO.maxAcoesPorExecucao;

  // 1) Respostas já combinadas de conversas em andamento.
  for (const p of await deps.agendadas(empresa, agora, AQUECIMENTO.maxAcoesPorExecucao * 2)) {
    if (cheio()) break;
    const de = chips.find((c) => c.id === p.de_vinculo);
    const para = chips.find((c) => c.id === p.para_vinculo);
    const atraso = agora.getTime() - new Date(p.agendada_para).getTime();
    if (!de || !para || atraso > AQUECIMENTO.validadeRespostaMinutos * 60_000) {
      await deps.concluir(p.id, "cancelada", {
        motivo: !de || !para ? "Chip não está mais disponível." : "Passou da hora de responder.",
      });
      resumo.canceladas += 1;
      continue;
    }
    if (ocupados.has(de.id) || ocupados.has(para.id)) continue;
    ocupados.add(de.id).add(para.id);
    tarefas.push(
      (async () => {
        if (!(await deps.reservar(p.id))) return;
        if (await enviarUmaVez(deps, p.id, empresa, de, para, p.texto)) {
          resumo.respostas += 1;
          await agendarResposta(deps, empresa, p.conversa, p.passo, de, para, p.texto, hora, agora);
        } else resumo.falhas += 1;
      })(),
    );
  }

  // 2) Conversas novas, ao acaso: uma tentativa para cada par de chips.
  let uso: Map<string, UsoChip> | null = null;
  let semPar = false;
  for (let t = 0; t < Math.max(1, Math.floor(chips.length / 2)) && !cheio(); t++) {
    if (deps.sortear() >= AQUECIMENTO.chanceConversaNova) continue;
    uso ??= await deps.uso(empresa, inicioDia);
    const par = escolherPar(
      chips.filter((c) => !ocupados.has(c.id)),
      uso,
      agora,
      deps.sortear,
    );
    if (!par) {
      semPar = true;
      break;
    }
    ocupados.add(par.de.id).add(par.para.id);
    const conversa = deps.novoId();
    const texto = textoAquecimento(1, hora, deps.sortear);
    tarefas.push(
      (async () => {
        const id = await deps.gravar(
          {
            empresa_id: empresa,
            conversa,
            passo: 1,
            de_vinculo: par.de.id,
            para_vinculo: par.para.id,
            texto,
            agendada_para: agora.toISOString(),
          },
          "enviando",
        );
        if (await enviarUmaVez(deps, id, empresa, par.de, par.para, texto)) {
          resumo.enviadas += 1;
          await agendarResposta(deps, empresa, conversa, 1, par.de, par.para, texto, hora, agora);
        } else resumo.falhas += 1;
      })(),
    );
  }

  const r = await Promise.allSettled(tarefas);
  if (r.some((x) => x.status === "rejected")) throw Error("aquecimento_registro_falhou");
  if (!tarefas.length && !resumo.canceladas) return semPar ? "limite" : "aguardando";
  return resumo;
}

/** A cada execução do cron de 5 minutos, para cada empresa com o aquecimento ligado. */
export async function processarAquecimento(
  deps: DependenciasAquecimento,
): Promise<ResultadoAquecimento> {
  const configs = await deps.configs();
  if (!configs) return "indisponivel";
  let ultimo: ResultadoAquecimento = "desligado";
  for (const cfg of configs) ultimo = await aquecerEmpresa(deps, cfg);
  return ultimo;
}

/** Chips de disparo que podem aquecer: os mesmos que a prospecção pode usar para enviar. */
async function chipsAquecimento(empresa: string): Promise<ChipAquecimento[]> {
  const admin = supabaseAdmin as unknown as SupabaseClient<Database>;
  const [permitidos, v, fora] = await Promise.all([
    remetentesProspeccao(admin, empresa),
    admin
      .from("mimo_whatsapp_vinculos")
      .select("id,numero_comercial,instancia_id,finalidade")
      .eq("empresa_id", empresa)
      .eq("ativo", true),
    // Chips tirados do aquecimento na Central de disparos (migração 0099; sem ela, nenhum).
    (admin as unknown as SupabaseClient)
      .from("mimo_disparo_chips")
      .select("vinculo_id")
      .eq("empresa_id", empresa)
      .eq("aquecimento", false),
  ]);
  if (v.error) throw Error("aquecimento_chips_falhou");
  if (fora.error && !["42703", "42P01", "PGRST205", "PGRST204"].includes(fora.error.code ?? ""))
    throw Error("aquecimento_chips_falhou");
  const ok = new Set(permitidos.filter((p) => p.permitido).map((p) => p.id));
  const excluidos = new Set(
    ((fora.data ?? []) as { vinculo_id: string }[]).map((x) => x.vinculo_id),
  );
  return (v.data ?? [])
    .filter(
      (l) =>
        l.instancia_id !== null &&
        l.finalidade === "entrada" &&
        ok.has(l.id) &&
        !excluidos.has(l.id),
    )
    .map((l) => ({ id: l.id, numero: l.numero_comercial }));
}

/** Chip caído fica fora até voltar: nem envia, nem recebe. Sem conseguir consultar, segue como está. */
async function chipsConectados(empresa: string) {
  const { statusVinculo } = await import("./mimo-central-disparos.server");
  const chips = await chipsAquecimento(empresa);
  // shortcut: uma consulta por chip a cada 5 min; gravar o status no banco se passar de ~20 chips.
  const status = await Promise.all(chips.map((c) => statusVinculo(empresa, c.id)));
  return chips.filter((_, i) => status[i].status !== "desconectado");
}

export async function executarAquecimentoMimo(): Promise<ResultadoAquecimento> {
  const db = banco();
  return processarAquecimento({
    agora: () => new Date(),
    sortear: Math.random,
    novoId: () => crypto.randomUUID(),
    configs: async () => {
      const r = await db
        .from("mimo_aquecimento_disparo")
        .select("empresa_id,ativo,ate")
        .eq("ativo", true);
      // Migração 0092 ainda não aplicada: não é erro do cron.
      if (r.error && TABELA_AUSENTE.includes(r.error.code)) return null;
      if (r.error) throw Error("aquecimento_config_falhou");
      return (r.data ?? []).map((c) => ({ empresaId: c.empresa_id, ativo: c.ativo, ate: c.ate }));
    },
    chips: chipsConectados,
    agendadas: async (empresa, agora, limite) => {
      const r = await db
        .from("mimo_aquecimento_mensagens")
        .select("id,conversa,passo,de_vinculo,para_vinculo,texto,agendada_para")
        .eq("empresa_id", empresa)
        .eq("estado", "agendada")
        .lte("agendada_para", agora.toISOString())
        .order("agendada_para")
        .limit(limite);
      if (r.error) throw Error("aquecimento_fila_falhou");
      return (r.data ?? []) as MensagemAgendada[];
    },
    reservar: async (id) => {
      const r = await db
        .from("mimo_aquecimento_mensagens")
        .update({ estado: "enviando" })
        .eq("id", id)
        .eq("estado", "agendada")
        .select("id")
        .maybeSingle();
      if (r.error) throw Error("aquecimento_reserva_falhou");
      return !!r.data;
    },
    uso: async (empresa, inicioDia) => {
      const r = await db
        .from("mimo_aquecimento_mensagens")
        .select("de_vinculo,enviada_em,created_at")
        .eq("empresa_id", empresa)
        .in("estado", ["enviando", "enviada", "falha"])
        .gte("created_at", inicioDia.toISOString());
      if (r.error) throw Error("aquecimento_uso_falhou");
      const uso = new Map<string, UsoChip>();
      for (const m of (r.data ?? []) as {
        de_vinculo: string;
        enviada_em: string | null;
        created_at: string;
      }[]) {
        const quando = new Date(m.enviada_em ?? m.created_at);
        const u = uso.get(m.de_vinculo) ?? { enviadas: 0, ultima: null };
        u.enviadas += 1;
        if (!u.ultima || quando > u.ultima) u.ultima = quando;
        uso.set(m.de_vinculo, u);
      }
      return uso;
    },
    gravar: async (m, estado) => {
      const r = await db
        .from("mimo_aquecimento_mensagens")
        .insert({ ...m, estado })
        .select("id")
        .single();
      if (r.error || !r.data) throw Error("aquecimento_gravacao_falhou");
      return (r.data as { id: string }).id;
    },
    enviar: async (empresa, de, para, texto, digitando) => {
      const token = await tokenRemetenteProspeccao(
        supabaseAdmin as unknown as SupabaseClient<Database>,
        empresa,
        de.id,
      );
      return uazSendText(token, para.numero, texto, { delay: digitando });
    },
    concluir: async (id, estado, extra = {}) => {
      const r = await db
        .from("mimo_aquecimento_mensagens")
        .update({
          estado,
          enviada_em: estado === "enviada" ? new Date().toISOString() : null,
          message_id: extra.messageId ?? null,
          motivo: extra.motivo ?? "",
        })
        .eq("id", id);
      if (r.error) throw Error("aquecimento_resultado_falhou");
    },
  });
}

type Contexto = { supabase: SupabaseClient<Database>; userId: string };
export type PainelAquecimento =
  | { disponivel: false; motivo: string }
  | {
      disponivel: true;
      ativo: boolean;
      ate: string | null;
      hoje: string;
      enviadasHoje: Record<string, number>;
      falhasHoje: number;
      ultimas: {
        id: string;
        de_vinculo: string;
        para_vinculo: string;
        texto: string;
        estado: string;
        motivo: string;
        quando: string;
      }[];
    };

export async function painelAquecimento(c: Contexto): Promise<PainelAquecimento> {
  const acesso = await exigirMimo(c.supabase, c.userId);
  if (acesso.papel !== "administrador" && acesso.papel !== "gestor") throw Error("Acesso negado.");
  const db = banco();
  const { data: hoje, inicioDia } = relogioSP(new Date());
  const [cfg, msgs] = await Promise.all([
    db
      .from("mimo_aquecimento_disparo")
      .select("ativo,ate")
      .eq("empresa_id", acesso.empresaId)
      .maybeSingle(),
    db
      .from("mimo_aquecimento_mensagens")
      .select("id,de_vinculo,para_vinculo,texto,estado,motivo,enviada_em,created_at")
      .eq("empresa_id", acesso.empresaId)
      .neq("estado", "agendada")
      .gte("created_at", new Date(inicioDia.getTime() - 86_400_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(300),
  ]);
  const erro = cfg.error ?? msgs.error;
  if (erro && TABELA_AUSENTE.includes(erro.code))
    return {
      disponivel: false,
      motivo: "O aquecimento ainda não foi ativado no banco (migração 0092).",
    };
  if (erro) throw Error("Não foi possível consultar o aquecimento.");
  const linhas = (msgs.data ?? []) as {
    id: string;
    de_vinculo: string;
    para_vinculo: string;
    texto: string;
    estado: string;
    motivo: string;
    enviada_em: string | null;
    created_at: string;
  }[];
  const enviadasHoje: Record<string, number> = {};
  let falhasHoje = 0;
  for (const m of linhas) {
    if (new Date(m.created_at) < inicioDia) continue;
    if (m.estado === "enviada") enviadasHoje[m.de_vinculo] = (enviadasHoje[m.de_vinculo] ?? 0) + 1;
    if (m.estado === "falha") falhasHoje += 1;
  }
  const c2 = cfg.data as { ativo: boolean; ate: string } | null;
  return {
    disponivel: true,
    ativo: !!c2?.ativo,
    ate: c2?.ate ?? null,
    hoje,
    enviadasHoje,
    falhasHoje,
    ultimas: linhas.slice(0, 6).map((m) => ({
      id: m.id,
      de_vinculo: m.de_vinculo,
      para_vinculo: m.para_vinculo,
      texto: m.texto,
      estado: m.estado,
      motivo: m.motivo,
      quando: m.enviada_em ?? m.created_at,
    })),
  };
}

export async function configurarAquecimento(c: Contexto, entrada: { ativo: boolean; ate: string }) {
  const acesso = await exigirMimo(c.supabase, c.userId);
  if (acesso.papel !== "administrador")
    throw Error("Só o administrador liga ou desliga o aquecimento.");
  const { data: hoje } = relogioSP(new Date());
  if (entrada.ativo) {
    const problema = validarAte(entrada.ate, hoje);
    if (problema) throw Error(problema);
    if ((await chipsAquecimento(acesso.empresaId)).length < 2)
      throw Error("Conecte pelo menos 2 números de disparo para ligar o aquecimento.");
  }
  const r = await banco().from("mimo_aquecimento_disparo").upsert(
    {
      empresa_id: acesso.empresaId,
      ativo: entrada.ativo,
      ate: entrada.ate,
      atualizado_por: c.userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "empresa_id" },
  );
  if (r.error && TABELA_AUSENTE.includes(r.error.code))
    throw Error("O aquecimento ainda não foi ativado no banco (migração 0092).");
  if (r.error) throw Error("Não foi possível salvar o aquecimento.");
  return { ativo: entrada.ativo, ate: entrada.ate };
}
