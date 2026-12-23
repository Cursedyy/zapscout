import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { lerPaginasParalelas } from "./mimo-comercial-paginacao";
import { comercialClient } from "./mimo-comercial-db";
import { contaNasVendas } from "./mimo-pedido";
import { tiraClient } from "./mimo-pedido-db";
import { pedidosConfirmados, valorVendido } from "./mimo-pedidos-confirmados.server";
import { exigirMimo } from "./mimo-leads.server";
import { lerMetasIndicadores } from "./mimo-metas-indicadores.functions";
import { hojeMimo } from "./mimo-periodo";
import {
  contarPeriodo,
  intervaloDaLeitura,
  intervaloDoPeriodo,
  PREFIXO_VISITA,
  type DadosFunil,
  type PeriodoFunil,
} from "./mimo-sales-performance";

const mesDe = (dia: string) => `${dia.slice(0, 7)}-01`;

/** Uma leitura só para todos os períodos pedidos: eles dividem quase os mesmos 60 dias. null = não é gestão. */
export async function lerFunil<P extends PeriodoFunil>(
  context: { supabase: SupabaseClient<Database>; userId: string },
  nomes: readonly P[],
) {
  const { empresaId, papel } = await exigirMimo(context.supabase, context.userId);
  if (papel !== "administrador" && papel !== "gestor") return null;
  const hoje = hojeMimo();
  const intervalos = nomes.map((nome) => intervaloDoPeriodo(nome, hoje));
  const leitura = intervaloDaLeitura(intervalos);
  // No dia 1º, "Hoje" e os outros períodos caem em meses diferentes, cada um com as metas dele.
  const meses = [...new Set(intervalos.map((i) => mesDe(i.fim)))];
  const [metas, { dados, negociacao }] = await Promise.all([
    Promise.all(meses.map((mes) => lerMetasIndicadores(context, mes))),
    carregarFunil(context.supabase, empresaId, leitura.inicio, leitura.fim),
  ]);
  const montar = (i: number) => ({
    ...contarPeriodo(dados, intervalos[i]),
    metas: metas[meses.indexOf(mesDe(intervalos[i].fim))],
  });
  return {
    negociacao,
    periodos: Object.fromEntries(nomes.map((nome, i) => [nome, montar(i)])) as Record<
      P,
      ReturnType<typeof montar>
    >,
  };
}

/**
 * Lê o que o funil conta entre `inicio` e `fim` (datas de São Paulo). Chamar só depois de conferir a gestão:
 * as contagens grandes (leads, conversas) usam o acesso do servidor, sem nome, telefone nem texto das mensagens.
 * ponytail: conta em memória; se passar de 40 mil mensagens em 60 dias, trocar por uma função no banco.
 */
export async function carregarFunil(
  supabase: SupabaseClient<Database>,
  empresaId: string,
  inicio: string,
  fim: string,
) {
  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  const de = `${inicio}T00:00:00-03:00`;
  const ate = `${fim}T23:59:59.999-03:00`;
  const exato = { count: "exact" } as const;

  const [leads, marcados, prequalificados, visitas, pedidos, confirmados, conversas] =
    await Promise.all([
      lerPaginasParalelas((a, b) =>
        admin
          .from("mimo_leads")
          .select("id,entrada_em", exato)
          .eq("empresa_id", empresaId)
          .gte("entrada_em", de)
          .lte("entrada_em", ate)
          .order("id")
          .range(a, b),
      ),
      lerPaginasParalelas((a, b) =>
        admin
          .from("mimo_lead_historico")
          .select("lead_id,created_at", exato)
          .eq("empresa_id", empresaId)
          .eq("atual->>qualificacao", "qualificado")
          .or("anterior->>qualificacao.is.null,anterior->>qualificacao.neq.qualificado")
          .gte("created_at", de)
          .lte("created_at", ate)
          .order("id")
          .range(a, b),
      ),
      prequalificadosPeloAgente(admin, empresaId, de, ate),
      lerPaginasParalelas((a, b) =>
        comercialClient(admin)
          .from("mimo_lead_followups")
          .select("created_at,updated_at,estado", exato)
          .eq("empresa_id", empresaId)
          .like("observacao", `${PREFIXO_VISITA}%`)
          .gte("updated_at", de)
          .order("id")
          .range(a, b),
      ),
      lerPaginasParalelas((a, b) =>
        tiraClient(supabase)
          .from("mimo_tira_pedidos_seguros")
          .select(
            "id,total,frete,status,created_at,amostra:documento->>amostra,fretePagador:documento->>fretePagador",
            exato,
          )
          .eq("empresa_id", empresaId)
          .order("id")
          .range(a, b),
      ),
      pedidosConfirmados(supabase, empresaId, null, ate),
      Promise.all([
        contatosDaEquipe(admin, empresaId, de, ate),
        assumidosPelaEquipe(admin, empresaId, de, ate),
      ]).catch(() => null),
    ]);
  const [contatos, assumidos] = conversas ?? [null, []];

  const compradores = [...new Set(confirmados.map((p) => p.lead_id))];
  const contatados = [...new Set((contatos ?? []).map((c) => c.lead_id))];
  const [entradas, respostas] = await Promise.all([
    emLotes(compradores, (ids) =>
      lerPaginasParalelas((a, b) =>
        admin
          .from("mimo_leads")
          .select("id,entrada_em", exato)
          .eq("empresa_id", empresaId)
          .in("id", ids)
          .order("id")
          .range(a, b),
      ),
    ),
    emLotes(contatados, (ids) =>
      lerPaginasParalelas((a, b) =>
        admin
          .from("mimo_whatsapp_eventos")
          .select("lead_id,contato_em", exato)
          .eq("empresa_id", empresaId)
          .eq("direcao", "recebida")
          .in("lead_id", ids)
          .gte("contato_em", de)
          .lte("contato_em", ate)
          .order("id")
          .range(a, b),
      ),
    ),
  ]);
  const entradaDe = new Map(entradas.map((l) => [l.id, l.entrada_em]));
  const vendaveis = (
    pedidos as unknown as {
      total: number | null;
      frete: number | null;
      fretePagador: string | null;
      status: string;
      created_at: string;
      amostra: string | null;
    }[]
  ).filter((p) => contaNasVendas(p.amostra));
  const abertos = vendaveis.filter(
    (p) => p.status === "rascunho" || p.status === "aguardando_pagamento",
  );

  const dados: DadosFunil = {
    leads,
    contatos,
    assumidos,
    respostas: respostas.filter((r): r is { lead_id: string; contato_em: string } => !!r.lead_id),
    qualificacoes: [...marcados, ...prequalificados],
    visitas,
    propostas: vendaveis,
    confirmados: confirmados.map((p) => ({ ...p, entrada_em: entradaDe.get(p.lead_id) ?? null })),
  };
  return {
    dados,
    /** Retrato de agora: pedidos em rascunho ou aguardando pagamento. */
    negociacao: {
      quantidade: abertos.length,
      valor: abertos.reduce((s, p) => s + valorVendido(p), 0),
    },
  };
}

async function emLotes<T>(ids: string[], ler: (ids: string[]) => Promise<T[]>) {
  const lotes: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) lotes.push(ids.slice(i, i + 100));
  return (await Promise.all(lotes.map(ler))).flat();
}

/**
 * Leads que o agente pré-qualificou e entregou à equipe, no momento do envio. Saem os que a equipe rejeitou na
 * revisão e os que hoje estão como não qualificados.
 */
async function prequalificadosPeloAgente(
  admin: SupabaseClient<Database>,
  empresaId: string,
  de: string,
  ate: string,
) {
  const linhas = await lerPaginasParalelas((a, b) =>
    admin
      .from("mimo_agente_fila")
      .select("updated_at,conversa:mimo_agente_conversas!inner(lead_id,piloto,revisao_humana)", {
        count: "exact",
      })
      .eq("empresa_id", empresaId)
      .eq("estado", "enviada")
      .is("solicitado_por", null)
      .eq("resultado->>estado", "humano")
      .eq("resultado->>motivo", "pre_qualificacao_pendente_revisao")
      .eq("conversa.piloto", false)
      .neq("conversa.revisao_humana", "rejeitada")
      .gte("updated_at", de)
      .lte("updated_at", ate)
      .order("id")
      .range(a, b),
  );
  const entregues = (
    linhas as unknown as { updated_at: string; conversa: { lead_id: string | null } }[]
  ).flatMap((l) =>
    l.conversa.lead_id ? [{ lead_id: l.conversa.lead_id, created_at: l.updated_at }] : [],
  );
  const descartados = new Set(
    (
      await emLotes([...new Set(entregues.map((l) => l.lead_id))], (ids) =>
        lerPaginasParalelas((a, b) =>
          admin
            .from("mimo_leads")
            .select("id", { count: "exact" })
            .eq("empresa_id", empresaId)
            .eq("qualificacao", "nao_qualificado")
            .in("id", ids)
            .order("id")
            .range(a, b),
        ),
      )
    ).map((l) => l.id),
  );
  return entregues.filter((l) => !descartados.has(l.lead_id));
}

/** Avisos de lead que alguém da equipe marcou como atendidos (reação no grupo do WhatsApp). */
async function assumidosPelaEquipe(
  admin: SupabaseClient<Database>,
  empresaId: string,
  de: string,
  ate: string,
) {
  const linhas = await lerPaginasParalelas((a, b) =>
    admin
      .from("mimo_agente_alertas")
      .select("lead_id,atendido_whatsapp_em", { count: "exact" })
      .eq("empresa_id", empresaId)
      .eq("tipo", "lead")
      .gte("atendido_whatsapp_em", de)
      .lte("atendido_whatsapp_em", ate)
      .order("id")
      .range(a, b),
  );
  return linhas.flatMap((l) =>
    l.lead_id && l.atendido_whatsapp_em
      ? [{ lead_id: l.lead_id, contato_em: l.atendido_whatsapp_em }]
      : [],
  );
}

/** Mensagens enviadas a leads que não saíram do agente: na fila dele, `solicitado_por` vazio é envio automático. */
async function contatosDaEquipe(
  admin: SupabaseClient<Database>,
  empresaId: string,
  de: string,
  ate: string,
) {
  const exato = { count: "exact" } as const;
  const [enviadas, doAgente] = await Promise.all([
    lerPaginasParalelas((a, b) =>
      admin
        .from("mimo_whatsapp_eventos")
        .select("lead_id,contato_em,message_id", exato)
        .eq("empresa_id", empresaId)
        .eq("direcao", "enviada")
        .not("lead_id", "is", null)
        .gte("contato_em", de)
        .lte("contato_em", ate)
        .order("id")
        .range(a, b),
    ),
    // A linha da fila só é atualizada do envio em diante; um dia de folga cobre diferença de relógio.
    lerPaginasParalelas((a, b) =>
      (admin as unknown as SupabaseClient)
        .from("mimo_agente_fila")
        .select("message_id", exato)
        .eq("empresa_id", empresaId)
        .is("solicitado_por", null)
        .not("message_id", "is", null)
        .gte("updated_at", new Date(Date.parse(de) - 86_400_000).toISOString())
        .order("id")
        .range(a, b),
    ),
  ]);
  const automaticas = new Set((doAgente as { message_id: string }[]).map((f) => f.message_id));
  return enviadas.flatMap((e) =>
    e.lead_id && !automaticas.has(e.message_id)
      ? [{ lead_id: e.lead_id, contato_em: e.contato_em }]
      : [],
  );
}
