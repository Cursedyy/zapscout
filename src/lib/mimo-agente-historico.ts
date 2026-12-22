/**
 * The flow texts (opening, name/profile/state/branch/minimum questions, reminders) are edited by the
 * management in the agent's knowledge vault. The agent recognizes these texts in the conversation history
 * (which question is pending, which reminder went out, which menu gets buttons), so when one changes, its
 * previous wording is appended here as [previous, current]. Before any rule reads a history,
 * canonizarHistoricoAgente rewrites the agent's own messages to the current wording, so conversations
 * already in progress keep being read as before.
 *
 * Pairs apply in order, so a text changed twice chains (A→B, then B→C). A pair with "{valor}" is a
 * template: the amount between its fixed parts is kept. Append-only: never remove a pair while a
 * conversation may still hold the old text. Lead messages are never touched.
 */
export const TEXTOS_ANTERIORES_AGENTE: readonly (readonly [string, string])[] = [
  [
    "Você quer tirar alguma dúvida sobre a MiMo ou prefere que um consultor fale com você sobre as condições comerciais?",
    "O que você procura na MiMo?",
  ],
  [
    "Pode sim! Aceitamos revendedores sem CNPJ, inclusive quem está começando.",
    "Pode sim! Aceitamos revendedores sem CNPJ, desde que já vendam ou tenham um negócio.",
  ],
  // cérebro: novos pares entram acima desta linha
];

const VALOR = String.raw`R\$ \d{1,3}(?:\.\d{3})*,\d{2}`;
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function trocaAgente([antes, depois]: readonly [string, string]) {
  if (!antes.includes("{valor}"))
    return (t: string) => (t.includes(antes) ? t.split(antes).join(depois) : t);
  const [inicio, fim] = antes.split("{valor}");
  const padrao = new RegExp(`${escapar(inicio)}(${VALOR})${escapar(fim)}`, "gu");
  return (t: string) => t.replace(padrao, (_, valor: string) => depois.replace("{valor}", valor));
}

/** The history with the agent's old flow texts rewritten to the current ones (lead messages untouched). */
export function canonizarHistoricoAgente<T extends { role: string; content: string }>(
  mensagens: T[],
  pares: readonly (readonly [string, string])[] = TEXTOS_ANTERIORES_AGENTE,
): T[] {
  if (!pares.length) return mensagens;
  const trocas = pares.map(trocaAgente);
  return mensagens.map((m) => {
    if (m.role !== "assistant") return m;
    const content = trocas.reduce((t, troca) => troca(t), m.content);
    return content === m.content ? m : { ...m, content };
  });
}
