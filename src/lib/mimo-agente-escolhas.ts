import type { DadosAgente, MensagemAgente, ResultadoAgente } from "./mimo-agente";
import { PERGUNTA_ASSUNTO_AGENTE, escolhaPerfilAgente, respondeOutroMenuAgente } from "./mimo-agente-opcoes";

/**
 * The lead tapped two different options of the profile menu ("Revendedor(a)" and then
 * "Influenciador(a)"). Following either flow is a guess, and mixing them sent the influencer
 * form right after the lead agreed to the resale minimum. Ask again for a single choice.
 *
 * Only fires on the turn a profile button arrives, so conversations already under way are not
 * reopened; the repeated menu becomes the new starting point for counting choices.
 */
export function escolhasDuplasAgente(mensagens: MensagemAgente[], dados: DadosAgente): ResultadoAgente | null {
  const doAgente = mensagens.map((m) => m.role === "assistant");
  const menu = mensagens
    .map((m) => m.role === "assistant" && m.content.trim().endsWith(PERGUNTA_ASSUNTO_AGENTE))
    .lastIndexOf(true);
  if (menu < 0) return null;
  const ultimaResposta = doAgente.lastIndexOf(true);
  const escolhas: string[] = [];
  let chegouAgora = false;
  let perguntaAnterior = mensagens[menu].content;
  for (let i = menu + 1; i < mensagens.length; i++) {
    const m = mensagens[i];
    if (m.role === "assistant") {
      perguntaAnterior = m.content;
      continue;
    }
    for (const linha of m.content.split("\n")) {
      const rotulo = escolhaPerfilAgente(linha);
      // "Quero revender" also answers the resale-interest buttons: that is not a second choice.
      if (!rotulo || respondeOutroMenuAgente(perguntaAnterior, linha)) continue;
      if (!escolhas.includes(rotulo)) escolhas.push(rotulo);
      if (i > ultimaResposta) chegouAgora = true;
    }
  }
  if (escolhas.length < 2 || !chegouAgora) return null;
  const lista = `${escolhas.slice(0, -1).join(", ")} e ${escolhas.at(-1)}`;
  return {
    resposta: `Recebi mais de uma resposta sua: ${lista}. Para eu te atender do jeito certo, escolha só uma opção.\n\n${PERGUNTA_ASSUNTO_AGENTE}`,
    dados,
    estado: "agente",
    encaminhar: false,
    motivo: "",
    resumo: `Lead marcou mais de uma opção no menu de perfil (${lista}); pedida uma única escolha.`,
  };
}
