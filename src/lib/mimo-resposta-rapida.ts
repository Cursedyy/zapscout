import { transicaoPilotoBNoTexto } from "./mimo-agente-opcoes";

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

/** Roteiro da fase humana do piloto A×B (16 a 18/12/2026); fica na lista até o fim do mês para as conversas em curso. */
const FIM_MODELOS_PILOTO = "2026-12-31";

/**
 * Os 6 passos do consultor no piloto A×B (material da diretoria comercial). Ficam de fora, até a validação interna,
 * "maior portfólio", "até 50% de economia" e os benefícios do Top 100. Passos 3 e 4: mandar as fotos dos lançamentos à parte.
 */
function modelosPilotoMimo(nome: string) {
  const vocativo = nome ? `, ${nome}` : "";
  return [
    { id: "piloto1", nome: "Piloto 1 · Apresentação", quando: "Logo após o catálogo, sem esperar resposta. Troque para bom dia ou boa tarde.", texto: `Bom dia/boa tarde${vocativo}! Sou o Matheus, consultor de vendas da MiMo. Vou acompanhar pessoalmente o teu atendimento. Vocês já trabalham com alimentação infantil nutritiva e saudável?` },
    { id: "piloto2", nome: "Piloto 2 · Diferenciais", quando: "Quando o cliente responder se já trabalha com alimentação infantil.", texto: "Bacana! Este é um mercado em forte crescimento. Além disso, vou te atender direto de fábrica, uma forma de rentabilizar a nossa parceria, contando também com suporte em degustações e treinamentos." },
    { id: "piloto3", nome: "Piloto 3 · Inovação (mandar fotos)", quando: "Em seguida. Mande também as fotos das geleias e dos temperos.", texto: "A inovação é uma das principais características da nossa empresa. Lançamos a linha de geleias premium, sem adição de açúcares e adoçantes, feita especialmente para crianças, com prebióticos e mais fibras na sua composição! Temperos Mágicos sem lupas! Zero adição de sal e muito sabor. Nossos produtos já consolidados também fazem muito sucesso: barras de frutas e misturas para bolos e panquecas." },
    { id: "piloto4", nome: "Piloto 4 · Oportunidades (mandar fotos)", quando: "Depois das novidades. Mande também as fotos dos macarrões e snacks.", texto: "Estamos recebendo também a nossa linha exclusiva de macarrões instantâneos, sem glutamato monossódico e com vitaminas, além da linha de snacks assados, com muito sabor. Qual dessas categorias acreditas ter maior potencial no teu negócio?" },
    { id: "piloto5", nome: "Piloto 5 · Proposta", quando: "Quando o cliente disser qual categoria tem mais potencial.", texto: "Montei uma sugestão para iniciarmos a nossa parceria. Vocês passam a fazer parte de um grupo de clientes que acompanho pessoalmente. Vou te apresentar a proposta que preparei para o teu negócio." },
    { id: "piloto6", nome: "Piloto 6 · Pagamento", quando: "Depois de enviar a proposta.", texto: "Para viabilizarmos essa proposta de parceria, temos condições especiais de pagamento: Pix com 5% de desconto ou cartão de crédito em até 3x sem juros. Qual dessas condições fica melhor para iniciarmos a nossa parceria?" },
  ];
}

const diaBrasilia = (data: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(data);
const primeiroNomeValido = (nomeContato?: string | null) => {
  const nome = nomeContato?.trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}][\p{L}\p{M}'’.-]{0,39}$/u.test(nome) ? nome : "";
};

/** Os passos do roteiro do piloto B para a faixa da conversa: título curto, quando usar e texto. */
export function passosPilotoB(nomeContato?: string | null) {
  return modelosPilotoMimo(primeiroNomeValido(nomeContato)).map((m) => ({
    titulo: m.nome.replace(/^Piloto \d · /, "").replace(/ \(.*\)$/, ""), quando: m.quando, texto: m.texto,
  }));
}

const palavras = (texto: string) =>
  new Set(texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z]{5,}/g) ?? []);

/**
 * Quantos passos do roteiro já saíram (0 a 6), ou null quando a conversa não é do piloto B ou o roteiro venceu.
 * Lê o histórico: conta só o que foi enviado depois da passagem ao consultor e reconhece o passo mesmo com o texto
 * editado (metade das palavras longas do modelo). Vale o passo mais avançado; os pulados não voltam.
 */
export function passosFeitosPilotoB(
  mensagens: { texto: string | null; direcao: string; contato_em: string }[],
  agora = new Date(),
) {
  if (diaBrasilia(agora) > FIM_MODELOS_PILOTO) return null;
  const enviadas = mensagens.filter((m) => m.direcao === "enviada");
  const passagem = enviadas.find((m) => transicaoPilotoBNoTexto(m.texto));
  if (!passagem) return null;
  const inicio = Date.parse(passagem.contato_em);
  const depois = enviadas.filter((m) => m !== passagem && Date.parse(m.contato_em) >= inicio).map((m) => palavras(m.texto ?? ""));
  return passosPilotoB().reduce((feitos, passo, i) => {
    const modelo = [...palavras(passo.texto)];
    return depois.some((msg) => modelo.filter((p) => msg.has(p)).length >= modelo.length / 2) ? i + 1 : feitos;
  }, 0);
}

/** Textos aprovados em 14/12/2026 para retomar leads e clientes. Entram na caixa para revisar; nada é enviado sozinho. */
export function modelosMensagemMimo(nomeContato?: string | null, agora = new Date()) {
  const primeiroNome = primeiroNomeValido(nomeContato);
  const oi = primeiroNome ? `Oi, ${primeiroNome}!` : "Oi!";
  const hoje = diaBrasilia(agora);
  const condicaoVale = hoje <= FIM_CONDICAO_VOLUME;
  return [
    ...(hoje <= FIM_MODELOS_PILOTO ? modelosPilotoMimo(primeiroNome) : []),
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
