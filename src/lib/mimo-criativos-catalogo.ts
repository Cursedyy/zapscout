/**
 * Peças do gerador de criativos (/mimo/criativos). Sem dependências: a skill mimo-criativos-imagem
 * usa uma cópia deste arquivo e de components/mimo-criativo-arte.tsx no projeto Remotion.
 */
export const LINHAS_CRIATIVO = {
  barrinha: "Barrinhas de fruta",
  display: "Barrinhas de fruta",
  geleia: "Geleias",
  panqueca: "Misturas para panqueca",
  bolo: "Misturas para bolo",
  brinde: "Lancheira",
} as const;
export type LinhaCriativo = keyof typeof LINHAS_CRIATIVO;

type Produto = { nome: string; linha: LinhaCriativo; w: number; h: number };
const p = (nome: string, linha: LinhaCriativo, w: number, h: number): Produto => ({
  nome,
  linha,
  w,
  h,
});
/** Fotos recortadas da loja em public/mimo/criativo-pecas/<id>.webp, com o tamanho de cada uma. */
export const PRODUTOS_CRIATIVO = {
  "barrinha-banana-cacau": p("Barrinha banana e cacau", "barrinha", 191, 619),
  "barrinha-maca-mamao": p("Barrinha maçã e mamão", "barrinha", 189, 614),
  "barrinha-tamara-maca": p("Barrinha tâmara e maçã", "barrinha", 187, 606),
  "display-banana-cacau": p("Display com 15 barrinhas banana e cacau", "display", 417, 618),
  "display-maca-mamao": p("Display com 15 barrinhas maçã e mamão", "display", 393, 607),
  "display-tamara-maca": p("Display com 15 barrinhas tâmara e maçã", "display", 420, 629),
  "geleia-ameixa": p("Geleia de ameixa", "geleia", 353, 599),
  "geleia-amora": p("Geleia de amora", "geleia", 354, 600),
  "geleia-morango": p("Geleia de morango", "geleia", 352, 598),
  "geleia-uva": p("Geleia de uva", "geleia", 391, 659),
  "panqueca-beterraba": p("Mistura para panqueca de beterraba", "panqueca", 417, 637),
  "panqueca-cacau": p("Mistura para panqueca com cacau", "panqueca", 428, 633),
  "panqueca-cenoura": p("Mistura para panqueca de cenoura", "panqueca", 421, 621),
  "panqueca-espinafre": p("Mistura para panqueca de espinafre", "panqueca", 400, 610),
  "bolo-cenoura": p("Mistura para bolo de cenoura", "bolo", 431, 627),
  "bolo-chocolate": p("Mistura para bolo de chocolate", "bolo", 416, 620),
  "bolo-laranja": p("Mistura para bolo de laranja", "bolo", 424, 630),
  "bolo-milho": p("Mistura para bolo de milho", "bolo", 438, 625),
  "bolo-red-velvet": p("Mistura para bolo rose velvet", "bolo", 451, 634),
  lancheira: p("Lancheira térmica MiMo (brinde do kit de férias)", "brinde", 431, 394),
} as const satisfies Record<string, Produto>;
export type ProdutoCriativo = keyof typeof PRODUTOS_CRIATIVO;
export const IDS_PRODUTOS_CRIATIVO = Object.keys(PRODUTOS_CRIATIVO) as ProdutoCriativo[];

/** Mascote de corpo inteiro das cenas da casa, em criativo-pecas/mascote-<pose>.webp. lado: onde ele fica para olhar os produtos. */
export const POSES_CRIATIVO = {
  joinha: { descricao: "sorrindo com joinha", w: 420, h: 560, lado: "esquerda" },
  rindo: { descricao: "gargalhando e apontando os produtos", w: 516, h: 560, lado: "esquerda" },
  animado: { descricao: "ansioso, com as mãos juntas", w: 521, h: 560, lado: "esquerda" },
  apresenta: { descricao: "apresentando com os braços abertos", w: 461, h: 560, lado: "direita" },
} as const;
export type PoseCriativo = keyof typeof POSES_CRIATIVO;

/** Cada cena é uma composição pronta; a descrição vai para a IA escolher. */
export const CENAS_CRIATIVO = {
  vitrine:
    "a cara da casa: fundo com manchas pastel, mascote de corpo inteiro (escolha a pose) ao lado de 2 a 4 produtos na tábua de madeira. rotulos: até 2 regiões ou estados, com até 18 letras cada, ou []. Boa para convite de revenda, região e chamada geral",
  prateleira:
    "duas prateleiras de madeira com 4 a 8 produtos, fundo com manchas pastel, sem mascote. Boa para mix, variedade e gôndola",
  mascote:
    "mascote de mochila atrás da mesa, título gigante à esquerda (até 12 letras por linha), 2 a 4 produtos à frente. Boa para volta às aulas e chamada geral de revenda",
  balcao:
    "papel de caderno em cima, foto de balcão de loja no meio, 1 a 3 produtos grandes. Boa para um produto só, display no caixa, giro na loja",
  agenda:
    "calendário de um mês com um bilhete (rotulos[0], até 26 letras) e 3 a 5 produtos. Boa para programar pedido e datas; exige mes",
  linhas:
    "quadros, um por linha de produto, com 4 a 12 produtos de 2 a 4 linhas diferentes. Boa para mostrar portfólio e fornecedor único",
  rota: "estrada com 3 paradas (rotulos, até 18 letras cada) e 3 a 5 produtos. Boa para distribuidor que já atende lojas",
  kit: "título gigante, faixa amarela (rotulos[0], até 26 letras), selo opcional (rotulos[1], até 10 letras), 2 a 6 produtos e, se houver, preço. Só para oferta ao consumidor na loja online",
} as const;
export type CenaCriativo = keyof typeof CENAS_CRIATIVO;

/** fundo: gradiente do centro para a borda; sombra: sombra dura do título. */
export const CORES_CRIATIVO = {
  lousa: {
    fundo: ["#1f8577", "#0c5a50"],
    texto: "#ffffff",
    destaque: "#ffd94a",
    sombra: "#073f38",
  },
  laranja: {
    fundo: ["#ff7a3d", "#f0502b"],
    texto: "#ffffff",
    destaque: "#ffe04a",
    sombra: "#8f2410",
  },
  amarelo: {
    fundo: ["#ffdf7a", "#fbb92c"],
    texto: "#4e2116",
    destaque: "#c22a1c",
    sombra: "#fff6dc",
  },
  roxo: { fundo: ["#7d4a9e", "#4b2368"], texto: "#ffffff", destaque: "#ffd94a", sombra: "#2c1042" },
  azul: { fundo: ["#35c3c9", "#0b8fa3"], texto: "#ffffff", destaque: "#ffe04a", sombra: "#083f5c" },
  chocolate: {
    fundo: ["#5f2b1d", "#3d170d"],
    texto: "#fff8e8",
    destaque: "#ff8f33",
    sombra: "#260c05",
  },
  creme: {
    fundo: ["#fffaf0", "#fdebc8"],
    texto: "#4e2116",
    destaque: "#f0500f",
    sombra: "#ffffff",
  },
} as const;
export type CorCriativo = keyof typeof CORES_CRIATIVO;

export type Criativo = {
  publico: "revenda" | "consumidor";
  cena: CenaCriativo;
  cor: CorCriativo;
  /** Só na vitrine; sem ela, joinha. */
  pose?: PoseCriativo;
  /** Etiqueta do público, ex.: "Lojistas e empórios". */
  tag: string;
  /** A 2ª linha sai na cor de destaque. */
  titulo: [string, string];
  subtitulo: string;
  cta: string;
  produtos: ProdutoCriativo[];
  rotulos: string[];
  /** AAAA-MM, só na agenda. */
  mes: string;
  /** Só no kit, e só com valores que a pessoa escreveu no pedido. */
  preco: { de: string; por: string } | null;
  /** Cenário realista para a IA de imagem, em inglês; vazio usa o fundo desenhado. */
  cenario: string;
  anuncio: { titulo: string; texto: string; mensagem: string };
};

export const FORMATOS_CRIATIVO = {
  feed: { w: 1080, h: 1350, nome: "Feed 4:5" },
  stories: { w: 1080, h: 1920, nome: "Stories 9:16" },
} as const;
export type FormatoCriativo = keyof typeof FORMATOS_CRIATIVO;
