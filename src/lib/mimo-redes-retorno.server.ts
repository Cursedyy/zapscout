import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { todas } from "./mimo-central-disparos.server";
import { variantesTelefoneMeta } from "./mimo-meta-conversoes";
import { tokenRemetenteProspeccao } from "./mimo-prospeccao-remetente.server";
import { tempoDigitandoRedes } from "./mimo-redes-agente";
import {
  dentroDoHorarioRedes,
  esperaSemEquipeRedes,
  lembreteCatalogoRedes,
  textoEsperaRedes,
  tituloEsperaRedes,
  type LinhaRedes,
  type MensagemRedes,
  type UnidadeRedes,
} from "./mimo-redes-retorno";
import { obterRemetenteAgente } from "./mimo-whatsapp-remetente.server";
import { uazConfirmarGrupoQuentes, uazEnviarGrupoQuentes, uazSendText } from "./uazapi.server";

/** Por rodada de 5 minutos: o resto sai nas próximas, sem rajada. */
const POR_RODADA = 3;
const banco = () => supabaseAdmin as unknown as SupabaseClient;

/** Roda no job process-mimo-recuperacao. Sem migração: usa as tabelas e funções do agente das redes. */
export async function executarRetornoRedes(agora = new Date()) {
  if (!dentroDoHorarioRedes(agora)) return "fora_do_horario" as const;
  const db = banco();
  const conversas = await todas<LinhaRedes>((de, ate) =>
    db
      .from("mimo_redes_conversas")
      .select(
        "id,empresa_id,vinculo_id,unidade_id,telefone,estado,motivo,catalogo_enviado,contato_compras,compras_chamado_em,proxima_em,reserva,origem_id,updated_at",
      )
      .in("estado", ["agente", "equipe"])
      .gte("updated_at", new Date(agora.getTime() - 7 * 86_400_000).toISOString())
      .order("updated_at")
      .order("id")
      .range(de, ate),
  );
  const mensagens = new Map<string, MensagemRedes[]>();
  // Em lotes: a lista de ids vai na URL da consulta.
  for (let i = 0; i < conversas.length; i += 100) {
    const ids = conversas.slice(i, i + 100).map((c) => c.id);
    const linhas = await todas<MensagemRedes & { conversa_id: string }>((de, ate) =>
      db
        .from("mimo_redes_mensagens")
        .select("conversa_id,direcao,texto,em:created_at")
        .in("conversa_id", ids)
        .order("created_at")
        .order("id")
        .range(de, ate),
    );
    for (const m of linhas)
      mensagens.set(m.conversa_id, [...(mensagens.get(m.conversa_id) ?? []), m]);
  }
  const de = (c: LinhaRedes) => mensagens.get(c.id) ?? [];
  const [lembretes, avisos] = await Promise.allSettled([
    lembrarCatalogo(
      conversas.flatMap((c) => {
        const texto = lembreteCatalogoRedes(c, de(c), agora);
        return texto ? [{ c, texto }] : [];
      }),
    ),
    avisarEquipe(
      conversas.flatMap((c) => {
        const desde = esperaSemEquipeRedes(c, de(c), agora);
        return desde ? [{ c, desde, mensagens: de(c) }] : [];
      }),
    ),
  ]);
  if (lembretes.status === "rejected") console.error("[mimo-redes] lembrete_falhou");
  if (avisos.status === "rejected") console.error("[mimo-redes] aviso_equipe_falhou");
  return {
    lembretes: lembretes.status === "fulfilled" ? lembretes.value : "erro",
    avisos: avisos.status === "fulfilled" ? avisos.value : "erro",
  };
}

async function lembrarCatalogo(fila: { c: LinhaRedes; texto: string }[]) {
  const db = banco();
  const chips = new Set<string>();
  let enviados = 0;
  for (const { c, texto } of fila) {
    if (enviados >= POR_RODADA) break;
    if (chips.has(c.vinculo_id)) continue;
    const [ligado, saiu] = await Promise.all([
      db.rpc("mimo_redes_ligado", { _empresa: c.empresa_id, _vinculo: c.vinculo_id }),
      db
        .from("mimo_prospeccao_saidas")
        .select("telefone")
        .eq("empresa_id", c.empresa_id)
        .in("telefone", variantesTelefoneMeta(c.telefone))
        .limit(1),
    ]);
    if (ligado.error || ligado.data !== true || saiu.error || saiu.data?.length) continue;
    chips.add(c.vinculo_id);
    // Chip fora do ar: nada foi marcado, tenta na próxima rodada.
    const token = await tokenRemetenteProspeccao(supabaseAdmin, c.empresa_id, c.vinculo_id).catch(
      () => null,
    );
    if (!token) continue;
    const reserva = crypto.randomUUID();
    // Só reserva se nada mudou desde a leitura (a loja escreveu, alguém assumiu, outra rodada pegou).
    const minha = await db
      .from("mimo_redes_conversas")
      .update({ reserva, reservado_em: new Date().toISOString() })
      .eq("id", c.id)
      .eq("estado", "agente")
      .eq("updated_at", c.updated_at)
      .is("reserva", null)
      .is("proxima_em", null)
      .select("id");
    if (minha.error || !minha.data?.length) continue;
    const concluir = async (r: Record<string, unknown>) => {
      const x = await db.rpc("mimo_redes_concluir", { _id: c.id, _reserva: reserva, _r: r });
      if (x.error) throw Error("redes_conclusao_falhou");
    };
    const pronto = await db.rpc("mimo_redes_preparar", {
      _id: c.id,
      _reserva: reserva,
      _texto: texto,
    });
    if (pronto.error || pronto.data !== true) {
      await concluir({ envio: "cancelada", erro: "Lembrete do catálogo cancelado." });
      continue;
    }
    let id: string | null;
    try {
      const r = await uazSendText(token, c.telefone, texto, { delay: tempoDigitandoRedes(texto) });
      id = r.id ?? null;
    } catch {
      // O envio pode ter saído: "cancelada" não agenda nova tentativa, e o motivo impede repetir.
      await concluir({ envio: "cancelada", erro: "O lembrete do catálogo não foi confirmado." });
      continue;
    }
    await concluir({ envio: "enviada", texto, message_id: id, estado: "agente" });
    enviados++;
  }
  return enviados;
}

/** Grupo de vendas + sino da administração e gestão. O sino guarda o "já avisado" (como o saldo da Meta). */
async function avisarEquipe(fila: { c: LinhaRedes; desde: string; mensagens: MensagemRedes[] }[]) {
  if (!fila.length) return 0;
  const db = banco();
  const uni = await db
    .from("mimo_carteira_unidades")
    .select("id,nome,rede,cidade,uf")
    .in("id", [...new Set(fila.map((f) => f.c.unidade_id))]);
  if (uni.error) throw Error("redes_unidades");
  const unidades = new Map(
    ((uni.data ?? []) as (UnidadeRedes & { id: string })[]).map((u) => [u.id, u]),
  );
  let avisados = 0,
    grupoFora = false;
  for (const { c, desde, mensagens } of fila) {
    if (avisados >= POR_RODADA) break;
    const u = unidades.get(c.unidade_id);
    const m = await db
      .from("empresa_membros")
      .select("user_id")
      .eq("empresa_id", c.empresa_id)
      .eq("ativo", true)
      .in("papel", ["administrador", "gestor"]);
    if (m.error || !m.data?.length) throw Error("redes_membros");
    const usuarios = [...new Set(m.data.map((x) => x.user_id as string))];
    const avisado = tituloEsperaRedes(c, u, true),
      semGrupo = tituloEsperaRedes(c, u, false);
    const ja = await db
      .from("notificacoes")
      .select("titulo")
      .in("user_id", usuarios)
      .in("titulo", [avisado, semGrupo])
      .gte("created_at", desde);
    if (ja.error) throw Error("redes_avisos");
    const titulos = new Set((ja.data ?? []).map((n) => n.titulo as string));
    if (titulos.has(avisado)) continue;
    const enviado: boolean =
      !grupoFora && (await enviarAoGrupo(c.empresa_id, textoEsperaRedes(c, u, mensagens)));
    grupoFora ||= !enviado;
    const titulo = enviado ? avisado : semGrupo;
    if (!titulos.has(titulo)) {
      const r = await db.from("notificacoes").insert(
        usuarios.map((user_id) => ({
          user_id,
          tipo: "whatsapp",
          titulo,
          descricao: `${c.motivo || "O agente passou a conversa para a equipe."} Responda em Carteira › Prospecção em massa.`,
          link: "/mimo/carteira",
        })),
      );
      if (r.error) throw Error("redes_aviso_registro");
      avisados++;
    }
  }
  return avisados;
}

/** false = nada saiu, pode tentar de novo. Depois de chamar o envio vale como avisado: repetir encheria o grupo. */
async function enviarAoGrupo(empresa: string, texto: string) {
  let enviar: () => Promise<unknown>;
  try {
    const cfg = await banco()
      .from("mimo_agente_observacao_config")
      .select("vinculo_id,destino")
      .eq("empresa_id", empresa)
      .eq("ativo", true)
      .maybeSingle();
    const token = cfg.data && (await obterRemetenteAgente(empresa, cfg.data.vinculo_id as string));
    if (!cfg.data || !token) return false;
    const destino = cfg.data.destino as string;
    if (destino.endsWith("@g.us")) {
      const grupo = await uazConfirmarGrupoQuentes(token, destino);
      enviar = () => uazEnviarGrupoQuentes(token, grupo, texto);
    } else enviar = () => uazSendText(token, destino, texto);
  } catch {
    return false;
  }
  await enviar().catch(() => console.error("[mimo-redes] aviso_grupo_incerto"));
  return true;
}
