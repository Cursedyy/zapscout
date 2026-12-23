export type TelaMimus = {
  rota: string;
  nome: string;
  finalidade: string;
  comoUsar: string;
  sugestoes: string[];
};

/**
 * Mapa público e sintético do painel. Ao criar uma rota MiMo, inclua uma entrada
 * aqui para que o Mimus consiga explicá-la sem consultar dados operacionais.
 */
export const TELAS_MIMUS: TelaMimus[] = [
  {
    rota: "/mimo",
    nome: "Dashboard",
    finalidade: "acompanhar os principais indicadores comerciais",
    comoUsar: "Escolha o período e use os cartões e gráficos para entender o andamento do time.",
    sugestoes: [
      "O que este dashboard mostra?",
      "Como escolho o período?",
      "Como interpretar os indicadores?",
    ],
  },
  {
    rota: "/mimo/trafego-pago",
    nome: "Tráfego pago",
    finalidade: "acompanhar investimento, leads e retorno dos anúncios",
    comoUsar: "Escolha o período e marque as campanhas: o placar e o funil de cada campanha mostram custos e retorno.",
    sugestoes: ["O que é CPL?", "Como comparo campanhas?", "O que são leads não atribuídos?"],
  },
  {
    rota: "/mimo/dre",
    nome: "DRE",
    finalidade: "consultar o resultado gerencial do Tele-venda, orçado e realizado",
    comoUsar:
      "Escolha o mês e confira cada linha. A gestão atualiza os valores importando a planilha.",
    sugestoes: ["O que é EBITDA?", "Como atualizo a DRE?", "O que significa cobertura?"],
  },
  {
    rota: "/mimo/leads",
    nome: "Leads",
    finalidade: "organizar contatos e oportunidades comerciais",
    comoUsar:
      "Escolha um lead na lista para abrir a conversa. Na ficha ao lado, veja a próxima ação, troque a etapa, marque um retorno ou monte o pedido.",
    sugestoes: [
      "Como encontro um lead?",
      "O que significam as etapas?",
      "Como atualizo uma oportunidade?",
    ],
  },
  {
    rota: "/mimo/carteira",
    nome: "Carteira",
    finalidade: "acompanhar unidades, contatos parceiros e próximas atividades",
    comoUsar: "Filtre a carteira, abra uma unidade e registre contatos, atividades ou negociações.",
    sugestoes: [
      "Para que serve a Carteira?",
      "Como registro uma atividade?",
      "Como encontro uma unidade?",
    ],
  },
  {
    rota: "/mimo/arvore-comercial",
    nome: "Árvore Comercial",
    finalidade: "manter a estrutura comercial usada pelo painel",
    comoUsar: "Consulte e edite os cadastros disponíveis conforme seu perfil de acesso.",
    sugestoes: [
      "O que é a Árvore Comercial?",
      "Como encontro um cadastro?",
      "Quem pode alterar esta tela?",
    ],
  },
  {
    rota: "/mimo/representantes-comerciais",
    nome: "Representantes comerciais",
    finalidade: "acompanhar representantes, clientes e faturamento relacionado",
    comoUsar: "Use os filtros e abra os detalhes do representante para analisar sua atuação.",
    sugestoes: [
      "O que vejo nesta tela?",
      "Como comparar representantes?",
      "Como funciona o faturamento por cliente?",
    ],
  },
  {
    rota: "/mimo/representantes",
    nome: "Candidatos a representante",
    finalidade: "avaliar quem se inscreveu para representar a MiMo",
    comoUsar:
      "Pesquise e avalie as inscrições do formulário. Quem já representa a MiMo fica em Representantes comerciais.",
    sugestoes: [
      "Como encontro um representante?",
      "Como alguém se inscreve?",
      "Que informações ficam aqui?",
    ],
  },
  {
    rota: "/mimo/perdas",
    nome: "Perdas",
    finalidade: "entender oportunidades que não avançaram",
    comoUsar: "Filtre o período e os motivos para identificar padrões e oportunidades de melhoria.",
    sugestoes: [
      "Como analisar as perdas?",
      "O que significam os motivos?",
      "Como uso esta tela para melhorar vendas?",
    ],
  },
  {
    rota: "/mimo/tira-pedido",
    nome: "Tira-pedido",
    finalidade: "montar e revisar pedidos comerciais",
    comoUsar: "Escolha o cliente, adicione produtos e condições e revise tudo antes de salvar.",
    sugestoes: [
      "Como começo um pedido?",
      "Como escolho o cliente?",
      "O que revisar antes de salvar?",
    ],
  },
  {
    rota: "/mimo/produtos",
    nome: "Produtos",
    finalidade: "consultar os produtos disponíveis no fluxo de pedidos",
    comoUsar:
      "Use a busca e os filtros para localizar itens e conferir seus dados comerciais disponíveis.",
    sugestoes: [
      "Como encontro um produto?",
      "De onde vêm estes produtos?",
      "Por que um produto não aparece?",
    ],
  },
  {
    rota: "/mimo/pedidos",
    nome: "Pedidos",
    finalidade: "acompanhar pedidos e seus estados",
    comoUsar: "Filtre a lista, abra um pedido e use somente as ações disponíveis para seu perfil.",
    sugestoes: [
      "Como encontro um pedido?",
      "O que significam os status?",
      "Como acompanho um pedido?",
    ],
  },
  {
    rota: "/mimo/rastreamento",
    nome: "Rastreamento",
    finalidade: "acompanhar entregas e remessas",
    comoUsar: "Pesquise a entrega e consulte os eventos de rastreamento disponíveis.",
    sugestoes: [
      "Como encontro uma entrega?",
      "O que significam os eventos?",
      "Por que não há rastreamento?",
    ],
  },
  {
    rota: "/mimo/omie",
    nome: "OMIE · CFOP",
    finalidade: "consultar a integração e o teste controlado de CFOP",
    comoUsar:
      "Use apenas o fluxo orientado na tela; alterações reais dependem de autorização administrativa.",
    sugestoes: ["Para que serve esta tela?", "O que é CFOP?", "Por que a ação está bloqueada?"],
  },
  {
    rota: "/mimo/campanhas",
    nome: "Campanhas",
    finalidade: "planejar e publicar campanhas comerciais",
    comoUsar: "Crie um rascunho, revise as informações e publique quando estiver pronto.",
    sugestoes: [
      "Como criar uma campanha?",
      "Qual a diferença entre rascunho e publicada?",
      "Como arquivar uma campanha?",
    ],
  },
  {
    rota: "/mimo/criativos",
    nome: "Gerador de criativos",
    finalidade: "criar artes de anúncio em Feed e Stories a partir de um pedido escrito",
    comoUsar:
      "Descreva o tema, o público e os produtos e clique em Gerar criativos. Em cada opção dá para pedir um ajuste, copiar o texto do anúncio e baixar o PNG. As artes somem ao sair da tela, mas o gerador lembra dos textos: não repete título e segue a direção das artes que o time baixou e dos ajustes pedidos.",
    sugestoes: [
      "Como escrevo um bom pedido?",
      "Por que a arte de revenda sai sem preço?",
      "Como ajusto uma arte?",
    ],
  },
  {
    rota: "/mimo/campanha-desenhos",
    nome: "Campanha de desenhos",
    finalidade: "acompanhar os envios da campanha de desenhos",
    comoUsar: "Consulte os registros e use os filtros disponíveis para organizar a análise.",
    sugestoes: [
      "O que esta campanha acompanha?",
      "Como encontro um envio?",
      "Quem pode acessar esta tela?",
    ],
  },
  {
    rota: "/mimo/catalogo",
    nome: "Catálogo do agente",
    finalidade: "gerenciar o catálogo usado pelo agente de atendimento",
    comoUsar:
      "Consulte o catálogo ativo e, se seu perfil permitir, substitua-o pelo fluxo da tela.",
    sugestoes: ["Qual catálogo está ativo?", "Como trocar o catálogo?", "Quem pode fazer a troca?"],
  },
  {
    rota: "/mimo/influenciadores",
    nome: "Influenciadores MiMo",
    finalidade: "organizar contatos e ações com influenciadores",
    comoUsar: "Pesquise, filtre e abra uma ficha para acompanhar as informações disponíveis.",
    sugestoes: [
      "Como encontro um influenciador?",
      "Como cadastro um contato?",
      "Como acompanho uma parceria?",
    ],
  },
  {
    rota: "/mimo/meta-ads",
    nome: "Meta Ads",
    finalidade: "importar e analisar métricas de anúncios",
    comoUsar:
      "Selecione o período ou importe o arquivo pedido pela tela; métricas de anúncios não são leads do CRM.",
    sugestoes: [
      "Como importar os dados?",
      "O que significam as métricas?",
      "Por que os números diferem dos leads?",
    ],
  },
  {
    rota: "/mimo/automacoes",
    nome: "Automações",
    finalidade: "acompanhar automações comerciais disponíveis",
    comoUsar:
      "Consulte cada automação e siga as condições mostradas antes de ativar ou usar uma ação.",
    sugestoes: [
      "Quais automações existem?",
      "Como saber se uma automação está ativa?",
      "O que devo conferir antes de usar?",
    ],
  },
  {
    rota: "/mimo/whatsapp",
    nome: "WhatsApp",
    finalidade: "acompanhar conexões e conversas comerciais autorizadas",
    comoUsar: "Confira o número conectado e use as conversas e ações liberadas para seu perfil.",
    sugestoes: [
      "Como funciona esta tela?",
      "Como vejo se o número está conectado?",
      "Por que não consigo enviar?",
    ],
  },
  {
    rota: "/mimo/agente",
    nome: "Agente de atendimento",
    finalidade: "configurar e acompanhar o atendimento automatizado",
    comoUsar: "Revise conhecimento, regras e simulações antes de publicar ou ativar qualquer modo.",
    sugestoes: [
      "Como funciona o agente?",
      "O que preciso revisar antes de publicar?",
      "Qual a diferença entre piloto e produção?",
    ],
  },
  {
    rota: "/mimo/relatorios",
    nome: "Relatórios",
    finalidade: "analisar resultados comerciais do painel",
    comoUsar: "Escolha o período e os filtros adequados antes de comparar indicadores.",
    sugestoes: [
      "Qual relatório devo usar?",
      "Como escolho o período?",
      "Como interpretar os resultados?",
    ],
  },
  {
    rota: "/mimo/mercado",
    nome: "Inteligência de mercado",
    finalidade:
      "estimar o tamanho do mercado com dados públicos do IBGE e estudar produtos que a MiMo ainda não tem",
    comoUsar:
      "Escolha região, local e categoria. As estimativas usam consumo por pessoa da UF e população do município. Em Estudar novos produtos, digite um produto para receber um estudo feito por IA com dados públicos da Scanntech e da NielsenIQ, com as fontes, e os preços de vitrine do Google Shopping. A base completa da Scanntech e da NielsenIQ exige contrato.",
    sugestoes: [
      "Como esta estimativa é calculada?",
      "O que significa a confiança da categoria?",
      "Por que cidades da mesma UF têm consumo parecido?",
    ],
  },
  {
    rota: "/mimo/relatorios-omie",
    nome: "Relatórios Omie",
    finalidade: "consultar relatórios operacionais derivados do Omie",
    comoUsar: "Escolha o relatório, informe os filtros pedidos e confira a data de atualização.",
    sugestoes: [
      "Qual relatório devo escolher?",
      "Como funcionam os filtros?",
      "Por que um item não aparece?",
    ],
  },
  {
    rota: "/mimo/inadimplencia",
    nome: "Inadimplência",
    finalidade: "acompanhar títulos e clientes com pendências",
    comoUsar:
      "Use os filtros para localizar registros e analisar a situação antes de qualquer contato.",
    sugestoes: [
      "Como encontro um cliente?",
      "O que significam os status?",
      "Como analisar as pendências?",
    ],
  },
  {
    rota: "/mimo/equipe",
    nome: "Equipe",
    finalidade: "administrar membros, papéis e responsabilidades",
    comoUsar:
      "Administradores e gestores podem convidar pessoas e ajustar acessos conforme as regras da tela.",
    sugestoes: [
      "O que cada papel pode fazer?",
      "Como convidar alguém?",
      "Como alterar uma responsabilidade?",
    ],
  },
  {
    rota: "/mimo/feedbacks",
    nome: "Feedbacks",
    finalidade: "acompanhar sugestões de melhoria do painel",
    comoUsar: "Abra uma sugestão para entender o pedido e acompanhar seu andamento.",
    sugestoes: ["Como envio um feedback?", "Como acompanho uma sugestão?", "Quem vê os feedbacks?"],
  },
  {
    rota: "/mimo/canal-distribuidor-regional",
    nome: "Distribuidor Regional",
    finalidade:
      "acompanhar as vendas para distribuidores regionais, os distribuidores por estado e a tabela comercial deles",
    comoUsar:
      "Escolha o mês para ver os indicadores. Para um pedido entrar aqui, escolha o canal Distribuidor Regional no Tira-pedido; o mínimo é de R$ 5.000,00 em produtos. Os preços são editados em Produtos.",
    sugestoes: [
      "Como um pedido entra neste canal?",
      "Qual é o pedido mínimo?",
      "Onde mudo os preços do distribuidor?",
    ],
  },
  {
    rota: "/mimo/canal-site",
    nome: "Site",
    finalidade:
      "acompanhar a loja virtual da MiMo: orçado, realizado, funil e retorno do investimento por dia",
    comoUsar: "Escolha o mês e abra “De onde vem cada número” para entender a origem dos valores.",
    sugestoes: [
      "O que esta tela mostra?",
      "O que é o funil do site?",
      "De onde vêm estes números?",
    ],
  },
  {
    rota: "/mimo/vendas-por-canal",
    nome: "Vendas por canal",
    finalidade: "comparar quanto cada canal vendeu por mês, sem frete e sem amostras",
    comoUsar:
      "Escolha início e fim do período e veja o valor por mês e canal. Mercado Livre, TikTok e Amazon ainda não têm integração, então não mostram vendas.",
    sugestoes: [
      "Como comparo os canais?",
      "De onde vem cada número?",
      "Por que um canal não mostra vendas?",
    ],
  },
  {
    rota: "/mimo/canal-mercado-livre",
    nome: "Mercado Livre",
    finalidade: "mostrar as vendas da MiMo no Mercado Livre",
    comoUsar:
      "A integração com este canal ainda não foi ligada, então a tela explica isso em vez de mostrar números.",
    sugestoes: [
      "Por que não há vendas aqui?",
      "O que esta tela vai mostrar?",
      "Onde vejo os outros canais?",
    ],
  },
  {
    rota: "/mimo/canal-tiktok",
    nome: "TikTok",
    finalidade: "mostrar as vendas da MiMo no TikTok Shop",
    comoUsar:
      "A integração com este canal ainda não foi ligada, então a tela explica isso em vez de mostrar números.",
    sugestoes: [
      "Por que não há vendas aqui?",
      "O que esta tela vai mostrar?",
      "Onde vejo os outros canais?",
    ],
  },
  {
    rota: "/mimo/canal-amazon",
    nome: "Amazon",
    finalidade: "mostrar as vendas da MiMo na Amazon",
    comoUsar:
      "A integração com este canal ainda não foi ligada, então a tela explica isso em vez de mostrar números.",
    sugestoes: [
      "Por que não há vendas aqui?",
      "O que esta tela vai mostrar?",
      "Onde vejo os outros canais?",
    ],
  },
  {
    rota: "/mimo/condicoes-comerciais",
    nome: "Condições comerciais",
    finalidade: "consultar a política de crédito e as condições de venda B2B da MiMo",
    comoUsar:
      "Leia a seção do assunto: formas de pagamento, prazo e parcelamento, primeira compra, cadastro para boleto, análise de crédito, frete, brinde, endereço de entrega e aprovação.",
    sugestoes: [
      "Onde vejo as formas de pagamento?",
      "O que muda na primeira compra?",
      "Quem aprova uma condição?",
    ],
  },
  {
    rota: "/mimo/analise-credito",
    nome: "Análise de crédito",
    finalidade: "pedir e registrar análises de crédito de clientes",
    comoUsar:
      "O vendedor informa o nome, o contato e o valor do pedido, e o financeiro responde na mesma tela. Gestão e financeiro consultam o cliente e guardam análises e decisões no histórico por CNPJ/CPF; nada é apagado.",
    sugestoes: [
      "Como peço uma análise?",
      "Onde vejo a resposta do financeiro?",
      "Quem decide o crédito?",
    ],
  },
  {
    rota: "/mimo/mapa-cerebro",
    nome: "Mapa do cérebro",
    finalidade: "ver por área tudo o que o agente de atendimento sabe",
    comoUsar:
      "Cada ponto é uma nota do cérebro e cada linha, uma ligação entre elas. O mapa se atualiza sozinho quando uma nota do cofre muda; a gestão também pode enviar o arquivo na hora.",
    sugestoes: ["O que significam os pontos?", "O que são as linhas?", "Quem atualiza o mapa?"],
  },
];

export function telaMimusPorRota(rota: string) {
  const limpa = rota.replace(/\/+$/, "") || "/mimo";
  return (
    [...TELAS_MIMUS]
      .sort((a, b) => b.rota.length - a.rota.length)
      .find((tela) => limpa === tela.rota || limpa.startsWith(`${tela.rota}/`)) ?? TELAS_MIMUS[0]
  );
}

export function conhecimentoPainelMimus() {
  return TELAS_MIMUS.map(
    (tela) => `${tela.nome} (${tela.rota}): ${tela.finalidade}. Como usar: ${tela.comoUsar}`,
  ).join("\n");
}
