/**
 * Product knowledge for the MiMo agent, transcribed from the owner's "Catálogo de ingredientes e tabela
 * nutricional" and "Catálogo de produtos MIMO" (09/12/2026). The agent answers product questions only from
 * this data: the line (or flavor) the lead names is looked up and the documented fact is returned; nothing
 * is inferred. A question about something not documented returns null and keeps the existing handoff.
 * Every answer and ingredient list is a plain string literal, so the management's knowledge vault can
 * change one text at a time (a script swaps the exact literal and opens a PR).
 */
const normal = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

type Sabor = { nome: string; chave: RegExp; ingredientes?: string };
type Linha = {
  id: string;
  nome: string;
  chave: RegExp;
  sabores: Sabor[];
  gluten: string;
  leite: string;
  acucar: string;
  ovos?: string;
  vegano?: string;
  alergicos?: string;
};

export const LINHAS_PRODUTOS_AGENTE: Linha[] = [
  {
    id: "bolinho",
    nome: "Meu Primeiro Bolinho",
    chave: /\b(?:meu primeiro bolinho|bolinhos?)\b/,
    sabores: [
      { nome: "Banana", chave: /\bbanana\b/ },
      { nome: "Maçã", chave: /\bmaca\b/ },
      { nome: "Cacau", chave: /\bcacau\b/ },
    ],
    gluten: "O Meu Primeiro Bolinho é sem glúten.",
    leite: "O Meu Primeiro Bolinho é sem leite e sem ovos.",
    acucar: "O Meu Primeiro Bolinho é sem açúcar.",
    ovos: "O Meu Primeiro Bolinho é sem ovos.",
  },
  {
    id: "bolo",
    nome: "misturas para bolo",
    chave: /\b(?:bolos?|rose velvet)\b/,
    sabores: [
      {
        nome: "Laranja",
        chave: /\blaranja\b/,
        ingredientes:
          "açúcar cristal, farinha de arroz, amido de milho, laranja desidratada em farinha, fermento químico e goma xantana",
      },
      {
        nome: "Cenoura",
        chave: /\bcenoura\b/,
        ingredientes:
          "açúcar cristal, farinha de arroz, amido de milho, farinha de cenoura, fermento químico e goma xantana",
      },
      {
        nome: "Chocolate",
        chave: /\bchocolate\b/,
        ingredientes:
          "açúcar cristal, farinha de arroz, amido de milho, cacau em pó, fermento químico e goma xantana",
      },
      {
        nome: "Milho",
        chave: /\b(?:milho|fuba)\b/,
        ingredientes: "açúcar, fubá, farinha de arroz, amido de milho, fermento químico e goma xantana",
      },
      {
        nome: "Rose Velvet",
        chave: /\b(?:rose|velvet)\b/,
        ingredientes:
          "açúcar, farinha de arroz, corante natural de beterraba, fermento químico, goma xantana e ácido cítrico",
      },
    ],
    gluten: "As misturas para bolo não contêm glúten.",
    leite: "As misturas para bolo não contêm lactose e são sem leite e sem ovos.",
    acucar: "As misturas para bolo levam açúcar, então não são sem açúcar.",
    ovos: "As misturas para bolo são sem ovos.",
  },
  {
    id: "panqueca",
    nome: "misturas para panqueca",
    chave: /\b(?:panquecas?|panquequinhas?)\b/,
    sabores: [
      {
        nome: "Cacau",
        chave: /\bcacau\b/,
        ingredientes: "farinha de arroz, amido de milho, cacau e fermento químico",
      },
      {
        nome: "Beterraba",
        chave: /\bbeterraba\b/,
        ingredientes:
          "farinha de arroz, amido de milho, farelo de aveia, farinha de beterraba e fermento químico",
      },
      {
        nome: "Cenoura",
        chave: /\bcenoura\b/,
        ingredientes:
          "farinha de arroz, amido de milho, farelo de aveia, farinha de cenoura e fermento químico",
      },
      {
        nome: "Espinafre",
        chave: /\bespinafre\b/,
        ingredientes:
          "farinha de arroz, amido de milho, farelo de aveia, farinha de espinafre e fermento químico",
      },
    ],
    gluten: "As misturas para panqueca não contêm glúten.",
    leite: "As misturas para panqueca não contêm lactose.",
    acucar: "As misturas para panqueca não têm açúcar adicionado.",
  },
  {
    id: "barrinha",
    nome: "barrinhas de frutas",
    chave: /\bbarr(?:a|as|inha|inhas)\b/,
    sabores: [
      {
        nome: "Banana e Cacau",
        chave: /\bbanana\b/,
        ingredientes: "tâmara e banana em pasta, cacau em pó e farelo de aveia",
      },
      {
        nome: "Tâmara e Maçã",
        chave: /\btamara\b/,
        ingredientes: "tâmara em pasta, farelo de aveia e pasta de maçã",
      },
      {
        nome: "Maçã e Mamão",
        chave: /\bmamao\b/,
        ingredientes: "pasta de maçã, farelo de aveia, mamão desidratado e aromatizante",
      },
    ],
    gluten: "As barrinhas não contêm glúten.",
    leite: "As barrinhas não contêm lactose.",
    acucar: "As barrinhas não têm açúcar adicionado; o açúcar vem das próprias frutas.",
    vegano: "As barrinhas são veganas.",
  },
  {
    id: "macarrao",
    nome: "macarrão instantâneo",
    chave: /\b(?:macarrao|macarraozinho|miojo|lamen|prontinho)\b/,
    sabores: [
      { nome: "Carne", chave: /\bcarne\b/ },
      { nome: "Legumes", chave: /\blegumes\b/ },
      { nome: "Tomate", chave: /\btomate\b/ },
      { nome: "Galinha", chave: /\b(?:galinha|frango)\b/ },
    ],
    gluten: "O macarrão instantâneo contém glúten (farinha de trigo).",
    leite: "O macarrão instantâneo pode conter leite.",
    acucar: "O tempero do macarrão instantâneo leva açúcar.",
    ovos: "O macarrão instantâneo pode conter ovos.",
    alergicos:
      "Contém derivados de trigo e soja e pode conter cevada, leite, centeio, aveia e ovos.",
  },
  {
    id: "snacks",
    nome: "snacks de milho",
    chave: /\b(?:snacks?|salgadinhos?)\b/,
    sabores: [
      {
        nome: "Presunto",
        chave: /\bpresunto\b/,
        ingredientes:
          "farinha de milho integral, farinha de arroz integral, óleo vegetal, sal, cúrcuma, extrato de levedura, aroma natural de presunto e de cebola refogada e antioxidante",
      },
      {
        nome: "Queijo",
        chave: /\bqueijo\b/,
        ingredientes:
          "farinha de milho integral, farinha de arroz integral, óleo vegetal, sal hipossódico, cúrcuma, sal, extrato de levedura, aroma natural e antioxidante",
      },
      { nome: "Cebola e Salsa", chave: /\b(?:cebola|salsa)\b/ },
    ],
    gluten: "Os snacks de milho não contêm glúten.",
    leite: "Os snacks de milho não levam leite nos ingredientes, mas podem conter leite.",
    acucar: "Os snacks de milho têm quase nenhum açúcar adicionado.",
    alergicos: "Contém derivados de soja e pode conter leite.",
  },
  {
    id: "geleia",
    nome: "geleias",
    chave: /\b(?:geleias?|geleinhas?)\b/,
    sabores: [
      {
        nome: "Uva",
        chave: /\buva\b/,
        ingredientes:
          "uva, suco de maçã concentrado, suco de limão, inulina, pectina e sorbato de potássio",
      },
      {
        nome: "Ameixa",
        chave: /\bameixa\b/,
        ingredientes:
          "ameixa, suco de maçã concentrado, suco de limão, inulina, pectina e sorbato de potássio",
      },
      {
        nome: "Amora",
        chave: /\bamora\b/,
        ingredientes:
          "amora, suco de maçã concentrado, suco de limão, inulina, pectina e sorbato de potássio",
      },
      {
        nome: "Morango",
        chave: /\bmorango\b/,
        ingredientes:
          "morango, suco de maçã concentrado, suco de limão, inulina, pectina e sorbato de potássio",
      },
    ],
    gluten: "As geleias não contêm glúten.",
    leite: "As geleias são sem lactose.",
    acucar: "As geleias têm zero adição de açúcar; o doce vem da fruta e do suco de maçã.",
    alergicos: "Na ficha, as geleias trazem o aviso de alérgicos: contém aveia.",
  },
  {
    id: "tempero",
    nome: "temperinhos",
    chave: /\btemper(?:o|os|inho|inhos)\b/,
    sabores: [
      {
        nome: "Douradinho",
        chave: /\bdouradinho\b/,
        ingredientes: "páprica doce, cebola, alho e cúrcuma",
      },
      {
        nome: "Hortinha",
        chave: /\bhortinha\b/,
        ingredientes: "cebola, alho poró, cenoura, salsa e alho",
      },
      { nome: "Italianinho", chave: /\bitalianinho\b/, ingredientes: "tomate, manjericão e salsa" },
    ],
    gluten: "Os temperinhos não contêm glúten.",
    leite: "Os temperinhos levam só vegetais e especiarias, sem leite nos ingredientes.",
    acucar: "Os temperinhos não têm açúcar.",
  },
];

export const RESPOSTA_LISTA_PRODUTOS_AGENTE =
  "A MiMo tem misturas para bolo e para panqueca, barrinhas de frutas, Meu Primeiro Bolinho, macarrão instantâneo, snacks de milho, geleias sem adição de açúcar e temperinhos.";
const GERAL = {
  gluten:
    "Quase toda a linha MiMo é sem glúten. A exceção é o macarrão instantâneo, que contém glúten.",
  leite:
    "Misturas para bolo e panqueca, barrinhas, geleias e Meu Primeiro Bolinho não contêm lactose. Snacks e macarrão podem conter leite.",
  acucar:
    "Barrinhas, panquecas, geleias e Meu Primeiro Bolinho não têm açúcar adicionado. As misturas para bolo e o macarrão levam açúcar.",
  ovos: "As misturas para bolo e o Meu Primeiro Bolinho são sem ovos. O macarrão pode conter ovos.",
};
export const ALERGIA_LEITE_AGENTE =
  "Sem leite na ficha: misturas para bolo e Meu Primeiro Bolinho. Panquecas, barrinhas e geleias são sem lactose, o que não é o mesmo que sem leite. Snacks e macarrão podem conter leite.";
const AVISO_ALERGIA = "Em caso de alergia, confira sempre o rótulo.";

const listaProdutos =
  /\b(?:quais|que) (?:sao )?(?:os )?(?:produtos|sabores)\b|\bprodutos (?:voces|vcs|vc) (?:tem|vendem|fabricam|trabalham)\b|\bo que (?:voces|vcs|vc) (?:vendem|fabricam|tem de produto)\b|\b(?:linha|mix) de produtos\b/;
const temas: [keyof typeof GERAL | "vegano" | "ingredientes", RegExp][] = [
  ["gluten", /\b(?:gluten|celiac\w*|trigo)\b/],
  ["leite", /\b(?:lactose|leite|lacte\w*|lacteos?|aplv\w*)\b/],
  ["acucar", /\b(?:acucar\w*|acucares|diabet\w*|adocad\w*)\b/],
  ["ovos", /\bovos?\b/],
  ["vegano", /\bvegan\w*\b/],
  [
    "ingredientes",
    /\b(?:ingredientes?|composicao|feit[oa]s? (?:de|com)|o que (?:tem|vai) n[oa])\b/,
  ],
];

const semGlutenAgente = (linha: Linha) => /\b(?:nao contem|sem) gluten\b/.test(normal(linha.gluten));
/** Every flavor has documented ingredients and neither they nor the allergen notice mention oats. */
function glutenComprovadoAgente(linha: Linha) {
  return linha.sabores.every((s) => !!s.ingredientes) &&
    !/aveia/.test(normal([linha.alergicos ?? "", ...linha.sabores.map((s) => s.ingredientes ?? "")].join(" ")));
}

function caber(partes: string[], tamanho: number) {
  const texto = partes.filter(Boolean).join(" ");
  return texto.length <= tamanho ? texto : null;
}

/** Documented answer for a product question in the latest customer block, or null. */
export function respostaProdutoAgente(texto: string, tamanho = 350): string | null {
  const t = normal(texto);
  const encontrados = temas.filter(([, padrao]) => padrao.test(t)).map(([tema]) => tema);
  // Two or more topics at once ("é sem leite e glúten?", case 10/12/2026): every topic must have its own
  // documented answer for the same single product, else the handoff stays (one partial answer would read as complete).
  const fatos = encontrados.filter((tema) => tema !== "ingredientes");
  if (fatos.length > 1) {
    const partes = fatos.map((tema) => respostaProdutoTemaAgente(t, tema as keyof typeof GERAL, Number.MAX_SAFE_INTEGER));
    if (partes.some((parte) => !parte) || LINHAS_PRODUTOS_AGENTE.filter((l) => l.chave.test(t)).length !== 1) return null;
    // The allergy notice closes the answer once, never after each topic.
    const sem = partes.map((parte) => parte!.replace(` ${AVISO_ALERGIA}`, ""));
    const aviso = partes.some((parte) => parte!.endsWith(AVISO_ALERGIA)) ? AVISO_ALERGIA : "";
    return caber([...sem, aviso], tamanho) ?? caber(sem, tamanho);
  }
  const tema = encontrados[0];
  if (!tema) return listaProdutos.test(t) ? caber([RESPOSTA_LISTA_PRODUTOS_AGENTE], tamanho) : null;
  return respostaProdutoTemaAgente(t, tema, tamanho);
}

/** Documented answer for one topic of an already normalized question, or null. */
function respostaProdutoTemaAgente(t: string, tema: (typeof temas)[number][0], tamanho: number): string | null {
  const alergia = /\b(?:alergi\w*|alergic\w*|intoleran\w*|celiac\w*|aplv\w*)\b/.test(t);
  const aviso = alergia ? AVISO_ALERGIA : "";
  const linha = LINHAS_PRODUTOS_AGENTE.find((l) => l.chave.test(t));
  // "Sem lactose" is not "sem leite": a milk allergy (APLV) only gets the products documented as milk-free.
  const alergiaLeite = alergia && tema === "leite";
  // Oats may carry gluten traces and cross-contamination is not documented (pending with the owner since
  // 09/12/2026): a celiac or gluten-allergy question gets "sem glúten" only for a line whose ingredients are all
  // documented and oat-free. Otherwise (oats, undocumented flavor, the whole range) it goes to the team.
  if (alergia && tema === "gluten" && (!linha || (semGlutenAgente(linha) && !glutenComprovadoAgente(linha))))
    return null;
  if (!linha) {
    if (tema === "vegano" || tema === "ingredientes") return null;
    if (alergiaLeite) return caber([ALERGIA_LEITE_AGENTE, AVISO_ALERGIA], tamanho);
    return caber([GERAL[tema], aviso], tamanho) ?? caber([GERAL[tema]], tamanho);
  }
  if (alergiaLeite && !/sem leite|conter leite/.test(linha.leite)) return null;
  if (tema === "ingredientes") {
    const sabor = linha.sabores.find((s) => s.chave.test(t));
    if (!sabor) {
      const nomes = new Intl.ListFormat("pt-BR").format(linha.sabores.map((s) => s.nome));
      return caber(
        [
          `Temos ${linha.nome} nos sabores ${nomes}. De qual sabor você quer saber os ingredientes?`,
        ],
        tamanho,
      );
    }
    if (!sabor.ingredientes) return null;
    const ingredientes = sabor.ingredientes[0].toUpperCase() + sabor.ingredientes.slice(1);
    return (
      caber(
        [
          `${linha.nome[0].toUpperCase()}${linha.nome.slice(1)} ${sabor.nome}: ${ingredientes}.`,
          linha.alergicos ?? "",
          aviso,
        ],
        tamanho,
      ) ??
      caber(
        [`${linha.nome[0].toUpperCase()}${linha.nome.slice(1)} ${sabor.nome}: ${ingredientes}.`],
        tamanho,
      )
    );
  }
  const fato = linha[tema];
  if (!fato) return null;
  return caber([fato, aviso], tamanho) ?? caber([fato], tamanho);
}
