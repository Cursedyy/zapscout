import { esperaEquipeDesde, respondeuPessoaRedes } from "./mimo-redes-agente";
import { trechoDoAviso } from "./mimo-agente-quentes";

/**
 * O que acontece depois da resposta do agente das redes (dono, 23/12/2026, caso da loja que pediu
 * tabela e condições e ninguém foi avisado): a loja que espera a equipe vai para o grupo de vendas,
 * e quem recebeu o catálogo e ficou quieto recebe um único lembrete.
 */
const HORA = 3_600_000;
const DIA = 24 * HORA;

export type LinhaRedes = {
  id: string;
  empresa_id: string;
  vinculo_id: string;
  unidade_id: string;
  telefone: string;
  estado: string;
  motivo: string;
  catalogo_enviado: boolean;
  contato_compras: unknown;
  compras_chamado_em: string | null;
  proxima_em: string | null;
  reserva: string | null;
  origem_id: string | null;
  updated_at: string;
};
export type MensagemRedes = { direcao: string; texto: string; em: string };
export type UnidadeRedes = { nome: string; rede: string; cidade: string; uf: string };

/** Mesmo horário do agente das redes: segunda a sábado, das 8h às 20h de Brasília (UTC-3). */
export function dentroDoHorarioRedes(agora: Date) {
  const local = new Date(agora.getTime() - 3 * HORA);
  return local.getUTCDay() !== 0 && local.getUTCHours() >= 8 && local.getUTCHours() < 20;
}

const LEMBRETE_PESSOA =
  "Oi! Conseguiu ver o nosso catálogo? Se quiser, já peço para a nossa equipe comercial te enviar a tabela e as condições para a sua loja. Pode ser?";
const LEMBRETE_LOJA =
  "Olá! Conseguiram ver o nosso catálogo? É com você que falo sobre as compras da loja ou pode me passar o contato de quem cuida?";

/**
 * Lembrete de 2 horas depois do catálogo, uma vez por conversa, só se a última mensagem é nossa.
 * Depois de 2 dias não sai mais: o fim de semana cabe no prazo e conversa antiga não é reaberta.
 * Motivo preenchido = o lembrete já falhou uma vez; não tenta de novo para não duplicar.
 */
export function lembreteCatalogoRedes(c: LinhaRedes, mensagens: MensagemRedes[], agora: Date) {
  if (c.estado !== "agente" || !c.catalogo_enviado || c.contato_compras) return null;
  if (c.reserva || c.proxima_em || c.motivo) return null;
  const ultima = [...mensagens].sort((a, b) => a.em.localeCompare(b.em)).at(-1);
  if (ultima?.direcao !== "enviada") return null;
  const quieta = agora.getTime() - Date.parse(ultima.em);
  if (quieta < 2 * HORA || quieta > 2 * DIA) return null;
  if (mensagens.some((m) => m.texto === LEMBRETE_PESSOA || m.texto === LEMBRETE_LOJA)) return null;
  const recebidas = mensagens.filter((m) => m.direcao === "recebida").map((m) => m.texto);
  return respondeuPessoaRedes(recebidas) ? LEMBRETE_PESSOA : LEMBRETE_LOJA;
}

/**
 * Desde quando a loja espera a equipe sem que ninguém tenha falado com ela; null se não há o que
 * avisar. Com contato de compras indicado, o chip chama essa pessoa sozinho: só avisa se em 10 min
 * a chamada não saiu (mesmo número da loja, saída ou falha).
 */
export function esperaSemEquipeRedes(c: LinhaRedes, mensagens: MensagemRedes[], agora: Date) {
  if (c.estado !== "equipe" || mensagens.some((m) => m.direcao === "equipe")) return null;
  if (
    c.contato_compras &&
    (!c.compras_chamado_em || agora.getTime() - Date.parse(c.compras_chamado_em) < 10 * 60_000)
  )
    return null;
  const desde = esperaEquipeDesde(mensagens);
  return desde && agora.getTime() - Date.parse(desde) <= 7 * DIA ? desde : null;
}

const nomeLoja = (c: LinhaRedes, u: UnidadeRedes | undefined) =>
  (u?.nome.trim() || "Loja") + (c.origem_id ? " (contato de compras)" : "");

/** O título é o registro de "já avisado": o final do telefone separa lojas de mesmo nome. */
export const tituloEsperaRedes = (c: LinhaRedes, u: UnidadeRedes | undefined, noGrupo: boolean) =>
  `Loja espera a equipe: ${nomeLoja(c, u)}, final ${c.telefone.slice(-4)}${noGrupo ? "" : " (grupo não avisado)"}`;

export function textoEsperaRedes(
  c: LinhaRedes,
  u: UnidadeRedes | undefined,
  mensagens: MensagemRedes[],
) {
  const pedido = [...mensagens]
    .sort((a, b) => a.em.localeCompare(b.em))
    .filter((m) => m.direcao === "recebida")
    .slice(-3)
    .map((m) => m.texto)
    .join(" / ");
  const local = [u?.cidade, u?.uf].filter(Boolean).join("/");
  return [
    "*MiMo · Franqueado esperando o comercial*",
    `*👤 Loja*\n${nomeLoja(c, u)}\nRede: ${u?.rede || "não informada"}${local ? `\nLocal: ${local}` : ""}`,
    `*🎯 O que a loja disse*\n“${trechoDoAviso(pedido, 300)}”${c.motivo ? `\n${trechoDoAviso(c.motivo, 220)}` : ""}`,
    "*👉 O que fazer*\nResponder agora: o agente já avisou que a equipe vai chamar.",
    `📲 Conversar: https://wa.me/${c.telefone}\n📋 Responder pelo chip: https://zapscout.com.br/mimo/carteira#prospeccao`,
  ].join("\n\n");
}
