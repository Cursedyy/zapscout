/**
 * O que o marketing da MiMo já publicou (91 artes lidas em 23/12/2026, sem repetir tamanhos). Serve para
 * a IA aprender o conjunto e para a trava de título repetido. Ficaram de fora vaga, relatório e tabela nutricional.
 */
type ArteAcervo = { titulo: string; publico: "revenda" | "consumidor"; visual: string };
const r = (titulo: string, visual: string): ArteAcervo => ({ titulo, publico: "revenda", visual });
const c = (titulo: string, visual: string): ArteAcervo => ({
  titulo,
  publico: "consumidor",
  visual,
});

const CASA = "fundo creme com manchas pastel, mascote ao lado e produtos na tábua";
export const ACERVO_CRIATIVOS: ArteAcervo[] = [
  r("Volta às aulas", "lousa verde, mascote de mochila atrás da mesa"),
  r("Do seu balcão para a lancheira", "balcão de loja com display grande"),
  r("O display que falta no seu balcão", "display sozinho no balcão"),
  r("Volta às aulas: programe seu pedido", "calendário de janeiro"),
  r("Volta às aulas na sua prateleira", "mascote de mochila"),
  r("4 linhas para vender com 1 fornecedor", "quadros coloridos, um por linha"),
  r("Mesma rota, mais uma marca", "estrada com paradas"),
  r("Uma linha nova na sua rota", "estrada com paradas"),
  r("Já em 5 redes. Falta a sua rota.", "estrada com paradas"),
  r("Revenda MiMo na sua loja", "vitrine em arco verde com três produtos no centro"),
  r("Buscamos representantes comerciais", "balcão claro, etiquetas de estado com alfinete"),
  r("Procuramos distribuidores no Sul", `${CASA}, região numa etiqueta`),
  r("Procuramos distribuidores no Sudeste", `${CASA}, região numa etiqueta`),
  r("Procuramos distribuidores Nordeste, Centro-Oeste e Norte", `${CASA}, mapa do Brasil`),
  r("Distribuidor MiMo, chegou a hora de atender o Sul", `${CASA}, três ícones de apoio`),
  r("A MiMo busca novos distribuidores no Sudeste", `${CASA}, mapa da região`),
  r("Distribua uma marca homologada em 5 redes", "creme, nomes das redes, produtos na tábua"),
  r("Produtos MiMo para sua vitrine", CASA),
  r("Seu empório com o sabor da MiMo", "duas prateleiras de madeira cheias, plantas e mascote"),
  r("Linha MiMo completa para empórios", "creme, quatro produtos na tábua, selo linha completa"),
  r("Tenha MiMo no seu empório", "creme, quatro produtos na tábua, selo linha completa"),
  r("Amplie seu mix com MiMo", CASA),
  r("Mais sabor para revender mais", "creme, mascote espiando por trás da etiqueta"),
  r("Mais sabor para vender mais", "creme, quatro produtos na tábua"),
  r("Comece a revender MiMo", CASA),
  r("Tenha MiMo nas suas prateleiras", "creme, duas prateleiras com um produto de cada linha"),
  r("Sua próxima parceria começa aqui", "barraca de feira ao ar livre, mascote com joinha"),
  r("Leve a MiMo para sua loja", "mascote de avental recebendo no balcão do empório"),
  r("Sua loja. Sua rede. Uma nova parceria.", "rua de lojas, mascote com prancheta"),
  r("Temos um convite especial para o seu empório", "expositor cheio, mascote piscando, folhas"),
  r("Procuramos empórios para parcerias", "expositor cheio, mascote piscando, folhas"),
  r("Vem fazer parte do nosso time", "empório ao fundo, mascote apoiado na lousa"),
  c("24% OFF", "piscina e areia, título gigante, lancheira"),
  c("A lancheira é de brinde", "raios laranja, mascote de chapéu apontando o brinde"),
  c("7 produtos + lancheira de brinde", "lista do que vem no kit ao lado da lancheira"),
  c("Kit de Férias", "praia, mascote de chapéu"),
  c("Kit Lancheira de Férias", "mancha coral, lista dos itens"),
  c("Partiu praia", "mascote de óculos na areia com três barrinhas"),
  c("Fim das aulas", "varanda, mascote com pão e geleia"),
  c("Era só pra experimentar", "mascote gigante lambuzado de geleia"),
  c("Café da manhã completo", "mancha rosa, produtos juntos, contagem dos itens"),
  c("Festival de bolinhos", "mancha rosa, quatro misturas de bolo"),
  c("45 barrinhas de frutas", "três displays em triângulo numa mesa clara"),
  c("Display de barrinhas de fruta", "três displays no pódio com frutas em volta"),
  c("A lancheira merece esse MiMo", "verde sálvia, quadro branco com os sabores"),
  c("Muito sabor. Boas escolhas.", "fundo chocolate, quadro branco com os sabores"),
  c("Geleias de frutas", "quatro potes com a fruta de cada um na frente"),
  c("Nos mostre seu jeito maluco de comer o macarrão", "mascote gargalhando e apontando"),
];
