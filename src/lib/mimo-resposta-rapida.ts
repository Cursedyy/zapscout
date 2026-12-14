// Keep the existing shared wording; personalize only from the selected CRM record.
export const RESPOSTA_RAPIDA_MIMO =
  "Posso te ajudar com o catálogo, as opções de produtos e as condições para o primeiro pedido.";

export function respostaRapidaMimo(contexto: {
  nomeContato?: string | null;
  nomeEmpresa?: string | null;
}) {
  const primeiroNome = contexto.nomeContato?.trim().split(/\s+/)[0];
  const nomeSeguro =
    primeiroNome && /^[\p{L}][\p{L}\p{M}'’.-]{0,39}$/u.test(primeiroNome) ? primeiroNome : null;
  const empresa = contexto.nomeEmpresa
    ?.replace(/\p{Cc}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const empresaSegura = empresa && empresa.length <= 200 ? empresa : null;
  const saudacao = nomeSeguro ? `Olá, ${nomeSeguro}!` : "Olá!";
  const corpo = empresaSegura
    ? `${RESPOSTA_RAPIDA_MIMO.slice(0, -1)} de ${empresaSegura}.`
    : RESPOSTA_RAPIDA_MIMO;
  const faltantes = [
    !nomeSeguro && "Nome do contato não informado ou inválido: usada saudação neutra.",
    !empresaSegura && "Empresa não informada: mantido o texto padrão.",
  ];
  return {
    texto: `${saudacao} ${corpo}`,
    aviso: [
      "Prévia editável deste contato. Revise antes de enviar.",
      ...faltantes.filter(Boolean),
    ].join(" "),
  };
}

/** Último dia da condição por volume aprovada em 14/12/2026; depois dele o modelo da loja some da lista. */
const FIM_CONDICAO_VOLUME = "2026-12-29";

/** Textos aprovados em 14/12/2026 para retomar leads e clientes. Entram na caixa para revisar; nada é enviado sozinho. */
export function modelosMensagemMimo(nomeContato?: string | null, agora = new Date()) {
  const primeiroNome = nomeContato?.trim().split(/\s+/)[0] ?? "";
  const oi = /^[\p{L}][\p{L}\p{M}'’.-]{0,39}$/u.test(primeiroNome) ? `Oi, ${primeiroNome}!` : "Oi!";
  const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(agora);
  const condicaoVale = hoje <= FIM_CONDICAO_VOLUME;
  return [
    ...(condicaoVale
      ? [
          {
            id: "loja",
            nome: "Loja: condição por volume",
            texto: `${oi} Aqui é da MiMo. Você falou com a gente sobre revender. Até 29/12 tenho condição por volume: 5% a partir de R$ 1.500, 10% a partir de R$ 3.000 e 15% a partir de R$ 5.000, com Air Fryer de brinde acima de R$ 1.500 e mais 5% no Pix. Posso montar uma sugestão de primeiro pedido para você ver?`,
          },
        ]
      : []),
    {
      id: "distribuidor",
      nome: "Distribuidor: marcar conversa",
      texto: `${oi} Aqui é da MiMo. Vi seu interesse em distribuir. Queria entender sua região e os canais que atende para montar uma proposta. Consegue falar 10 minutos hoje ou amanhã? Que horário é melhor?`,
    },
    {
      id: "recompra",
      nome: "Cliente: reposição",
      texto: `${oi} Aqui é da MiMo. Como foi a saída dos produtos do último pedido? Quer que eu monte a reposição com o que você levou da última vez?`,
    },
    {
      id: "retorno",
      nome: "Retorno sem resposta",
      texto: `${oi} Conseguiu ver minha mensagem? Se fizer sentido, monto o pedido e calculo o frete sem compromisso. Se não for o momento, me avisa que eu não insisto.`,
    },
  ];
}
