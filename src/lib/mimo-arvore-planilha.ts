import {
  CANAIS_ARVORE,
  MODELO_ARVORE,
  PERCENTUAIS_CANAL,
  arvoreSchema,
  type Arvore,
  type CanalArvore,
  type Etapa,
  type LinhaArvore,
  type ParametrosCanal,
} from "./mimo-arvore";

/**
 * Leitura da planilha "Arvore_Comercial_MiMo" no navegador. Usa somente os valores que o Excel já
 * calculou e gravou no arquivo; nunca executa fórmulas. O arquivo não sai do navegador: apenas o
 * documento normalizado vai para o servidor, que valida tudo de novo.
 */
export const MAX_BYTES_PLANILHA = 5 * 1024 * 1024;
const MAX_DESCOMPACTADO = 40 * 1024 * 1024;

export class ErroPlanilha extends Error {}

type Celula = { valor: string | null; formula: boolean };
export type Abas = Map<string, Map<string, Celula>>;

async function inflar(dados: Uint8Array) {
  const fluxo = new Blob([dados as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(fluxo).arrayBuffer());
}

/** Lê as entradas de um arquivo ZIP (formato do .xlsx): sem compressão ou deflate. */
export async function lerZip(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fim = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--)
    if (v.getUint32(i, true) === 0x06054b50) {
      fim = i;
      break;
    }
  if (fim < 0) throw new ErroPlanilha("O arquivo não é uma planilha .xlsx válida.");
  const total = v.getUint16(fim + 10, true);
  let p = v.getUint32(fim + 16, true);
  const arquivos = new Map<string, Uint8Array>();
  let descompactado = 0;
  const texto = new TextDecoder();
  for (let n = 0; n < total; n++) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== 0x02014b50)
      throw new ErroPlanilha("O arquivo .xlsx está corrompido.");
    const metodo = v.getUint16(p + 10, true);
    const compactado = v.getUint32(p + 20, true);
    const tamanho = v.getUint32(p + 24, true);
    const nomeLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const comentarioLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nome = texto.decode(bytes.subarray(p + 46, p + 46 + nomeLen));
    p += 46 + nomeLen + extraLen + comentarioLen;
    if (!/\.xml$|\.rels$/.test(nome)) continue;
    descompactado += tamanho;
    if (descompactado > MAX_DESCOMPACTADO)
      throw new ErroPlanilha("A planilha é grande demais para importar.");
    const inicio = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const dados = bytes.subarray(inicio, inicio + compactado);
    if (metodo === 0) arquivos.set(nome, dados);
    else if (metodo === 8) arquivos.set(nome, await inflar(dados));
    else throw new ErroPlanilha("Compressão da planilha não suportada. Salve de novo no Excel.");
  }
  return arquivos;
}

const xml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
const textos = (s: string) =>
  [...s.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => xml(m[1])).join("");

export async function lerXlsx(bytes: Uint8Array): Promise<Abas> {
  const arquivos = await lerZip(bytes);
  const ler = (n: string) => {
    const a = arquivos.get(n);
    return a ? new TextDecoder().decode(a) : null;
  };
  const livro = ler("xl/workbook.xml"),
    rels = ler("xl/_rels/workbook.xml.rels");
  if (!livro || !rels) throw new ErroPlanilha("O arquivo não é uma planilha .xlsx válida.");
  const compartilhadas = [
    ...(ler("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g),
  ].map((m) => textos(m[1]));
  const alvos = new Map(
    [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [
      m[0].match(/\bId="([^"]+)"/)?.[1],
      m[0].match(/\bTarget="([^"]+)"/)?.[1],
    ]),
  );
  const abas: Abas = new Map();
  for (const m of livro.matchAll(/<sheet\b[^>]*>/g)) {
    const nome = xml(m[0].match(/\bname="([^"]+)"/)?.[1] ?? "");
    const alvo = alvos.get(m[0].match(/\br:id="([^"]+)"/)?.[1]);
    const conteudo = alvo && ler("xl/" + alvo.replace(/^\/?xl\//, ""));
    if (!conteudo) continue;
    const celulas = new Map<string, Celula>();
    for (const c of conteudo.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = c[1].match(/\br="([A-Z]+\d+)"/)?.[1];
      if (!ref) continue;
      const tipo = c[1].match(/\bt="(\w+)"/)?.[1];
      const corpo = c[2] ?? "";
      const bruto = corpo.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const valor =
        tipo === "s" && bruto !== undefined
          ? (compartilhadas[Number(bruto)] ?? null)
          : tipo === "inlineStr"
            ? textos(corpo)
            : bruto !== undefined
              ? xml(bruto)
              : null;
      celulas.set(ref, { valor, formula: /<f\b/.test(corpo) });
    }
    abas.set(nome, celulas);
  }
  return abas;
}

export const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

const CANAL_POR_NOME: Record<string, CanalArvore> = {
  VENDADIRETA: "Venda Direta",
  DISTRIBUIDOR: "Distribuidor",
  VENDAINDIRETA: "Distribuidor",
  TELEVENDAS: "Televendas",
  ECOMMERCE: "E-commerce",
  MARKETPLACE: "Marketplace",
  MKTPLACE: "Marketplace",
  TIKTOKSHOP: "TikTok Shop",
};
export const canalDaPlanilha = (s: string) => CANAL_POR_NOME[normalizar(s)] ?? null;

const coluna = (ref: string) => ref.match(/^[A-Z]+/)![0];
const linha = (ref: string) => Number(ref.match(/\d+$/)![0]);
const indice = (col: string) => [...col].reduce((t, ch) => t * 26 + ch.charCodeAt(0) - 64, 0);
const letra = (i: number): string =>
  i <= 0 ? "" : letra(Math.floor((i - 1) / 26)) + String.fromCharCode(65 + ((i - 1) % 26));

function aba(abas: Abas, nome: string) {
  for (const [n, c] of abas) if (normalizar(n) === normalizar(nome)) return c;
  return null;
}

/** Número da planilha → decimal com até 12 casas, sem notação científica. */
function numero(c: Celula | undefined, onde: string, erros: string[]) {
  if (!c) return null;
  if (c.valor === null || c.valor.trim() === "") {
    if (c.formula)
      erros.push(`${onde}: fórmula sem valor calculado. Abra no Excel, salve e importe de novo.`);
    return null;
  }
  const n = Number(c.valor.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n >= 1e9) {
    erros.push(`${onde}: valor inválido (${c.valor.slice(0, 30)}).`);
    return null;
  }
  return n.toFixed(12).replace(/\.?0+$/, "") || "0";
}

/** Linha de cabeçalho: a primeira que tem todos os títulos pedidos. */
function cabecalho(c: Map<string, Celula>, titulos: Record<string, string[]>) {
  const porLinha = new Map<number, Map<string, string>>();
  for (const [ref, cel] of c)
    if (cel.valor) {
      const r = linha(ref);
      if (r > 30) continue;
      if (!porLinha.has(r)) porLinha.set(r, new Map());
      porLinha.get(r)!.set(normalizar(cel.valor), coluna(ref));
    }
  for (const [r, mapa] of [...porLinha].sort((a, b) => a[0] - b[0])) {
    const cols: Record<string, string> = {};
    for (const [campo, opcoes] of Object.entries(titulos)) {
      const achado = [...mapa].find(([t]) => opcoes.some((o) => t.startsWith(o)));
      if (achado) cols[campo] = achado[1];
    }
    if (Object.keys(cols).length === Object.keys(titulos).length) return { linha: r, cols };
  }
  return null;
}

function etapa(
  margem: string | null,
  markup: string | null,
  nome: string,
  erros: string[],
): Etapa | null {
  if (margem !== null && markup !== null) {
    erros.push(`Formação (${nome}): informe margem OU markup, não os dois.`);
    return null;
  }
  if (markup !== null) return { modo: "markup", taxa: markup };
  if (margem !== null) return { modo: "margem", taxa: margem };
  return null;
}

function lerFormacao(c: Map<string, Celula> | null, erros: string[]): Arvore["formacao"] {
  const vazia = {
    uf: "",
    cliente: "",
    varejoDireto: null,
    distribuidor: null,
    varejoIndireto: null,
  };
  if (!c) return vazia;
  const valorAoLado = (rotulo: string) => {
    for (const [ref, cel] of c)
      if (cel.valor && normalizar(cel.valor) === rotulo) {
        for (let k = 1; k <= 3; k++) {
          const v = c.get(letra(indice(coluna(ref)) + k) + linha(ref))?.valor?.trim();
          if (v) return v;
        }
        return "";
      }
    return "";
  };
  const uf = valorAoLado("UF").toUpperCase();
  const cliente = valorAoLado("CLIENTE");
  // Pares rótulo → valor na ordem das colunas: varejo direto, distribuidor, varejo indireto.
  const pares: { tipo: "MARGEM" | "MARKUP"; valor: string | null }[] = [];
  const rotulos = [...c]
    .filter(
      ([, cel]) => cel.valor && /^(MARGEM|MARKUP)(VAREJO|DISTRIB)/.test(normalizar(cel.valor)),
    )
    .sort((a, b) => linha(a[0]) - linha(b[0]) || indice(coluna(a[0])) - indice(coluna(b[0])));
  for (const [ref, cel] of rotulos.slice(0, 6)) {
    const prox = letra(indice(coluna(ref)) + 1) + linha(ref);
    pares.push({
      tipo: normalizar(cel.valor!).startsWith("MARGEM") ? "MARGEM" : "MARKUP",
      valor: numero(c.get(prox), `Formação ${prox}`, erros),
    });
  }
  const bloco = (i: number, nome: string) => {
    const [x, y] = [pares[i * 2], pares[i * 2 + 1]];
    const margem = [x, y].find((p) => p?.tipo === "MARGEM")?.valor ?? null;
    const markup = [x, y].find((p) => p?.tipo === "MARKUP")?.valor ?? null;
    return etapa(margem, markup, nome, erros);
  };
  return {
    uf: /^[A-Z]{2}$/.test(uf) ? uf : "",
    cliente: cliente === "0" ? "" : cliente.slice(0, 200),
    varejoDireto: bloco(0, "varejo direto"),
    distribuidor: bloco(1, "distribuidor"),
    varejoIndireto: bloco(2, "varejo indireto"),
  };
}

/** Converte as abas lidas no documento da Árvore Comercial, ou lista o que impede a importação. */
export function planilhaParaArvore(abas: Abas, nome: string) {
  const erros: string[] = [];
  const arvore = aba(abas, "ARVORE COMERCIAL");
  const parametros = aba(abas, "PARAMETROS CANAL");
  if (!arvore || !parametros) {
    return {
      erros: [
        "A planilha precisa das abas ARVORE COMERCIAL e PARAMETROS CANAL (modelo Arvore_Comercial_MiMo).",
      ],
      dados: null,
    };
  }

  const cab = cabecalho(arvore, {
    codigo: ["CODIGO"],
    produto: ["PRODUTO"],
    canal: ["CANAL"],
    custo: ["CUSTOFABRICA", "CUSTO"],
    preco: ["PRECOMIMO"],
  });
  if (!cab)
    return {
      erros: [
        "Aba ARVORE COMERCIAL: cabeçalho Código/Produto/Canal/Custo/Preço MiMo não encontrado.",
      ],
      dados: null,
    };
  const extras = cabecalho(arvore, { sugerido: ["PRECOFINALSUGERIDO"] });
  const obs = cabecalho(arvore, { observacao: ["OBSERVACAO"] });
  const ultima = Math.max(...[...arvore.keys()].map(linha));
  const linhas: LinhaArvore[] = [];
  for (let r = cab.linha + 1; r <= ultima; r++) {
    const v = (col: string | undefined) => (col ? arvore.get(col + r) : undefined);
    const codigo = v(cab.cols.codigo)?.valor?.trim();
    if (!codigo) continue;
    const canalTexto = v(cab.cols.canal)?.valor ?? "";
    const canal = canalDaPlanilha(canalTexto);
    if (!canal) {
      erros.push(`ARVORE COMERCIAL linha ${r}: canal desconhecido "${canalTexto.slice(0, 40)}".`);
      continue;
    }
    linhas.push({
      codigo: codigo.slice(0, 50),
      produto: (v(cab.cols.produto)?.valor?.trim() || codigo).slice(0, 300),
      canal,
      custo: numero(v(cab.cols.custo), `ARVORE COMERCIAL ${cab.cols.custo}${r}`, erros),
      preco: numero(v(cab.cols.preco), `ARVORE COMERCIAL ${cab.cols.preco}${r}`, erros),
      sugerido: extras
        ? numero(v(extras.cols.sugerido), `ARVORE COMERCIAL ${extras.cols.sugerido}${r}`, erros)
        : null,
      observacao: (obs ? v(obs.cols.observacao)?.valor?.trim() : "")?.slice(0, 500) ?? "",
    });
  }

  const cabP = cabecalho(parametros, {
    canal: ["CANAL"],
    impostos: ["IMPOSTOS"],
    fidc: ["FIDC"],
    logistica: ["LOGISTICA"],
    comissao: ["COMISSAO"],
    rsnf: ["RSNF"],
    outros: ["OUTROS"],
  });
  const canais: ParametrosCanal[] = [];
  if (!cabP) erros.push("Aba PARAMETROS CANAL: cabeçalho dos percentuais não encontrado.");
  else {
    const fim = Math.max(...[...parametros.keys()].map(linha));
    for (let r = cabP.linha + 1; r <= fim; r++) {
      const texto = parametros.get(cabP.cols.canal + r)?.valor?.trim();
      if (!texto) continue;
      const canal = canalDaPlanilha(texto);
      if (!canal) {
        erros.push(`PARAMETROS CANAL linha ${r}: canal desconhecido "${texto.slice(0, 40)}".`);
        continue;
      }
      const p = { canal } as ParametrosCanal;
      for (const { campo } of PERCENTUAIS_CANAL) {
        const ref = cabP.cols[campo] + r;
        p[campo] = numero(parametros.get(ref), `PARAMETROS CANAL ${ref}`, erros) ?? "0";
      }
      canais.push(p);
    }
    const faltam = CANAIS_ARVORE.filter((c) => !canais.some((p) => p.canal === c));
    if (faltam.length) erros.push(`PARAMETROS CANAL: faltam os canais ${faltam.join(", ")}.`);
  }

  const formacao = lerFormacao(aba(abas, "FORMACAO POR CANAL"), erros);
  if (!linhas.length) erros.push("Aba ARVORE COMERCIAL: nenhum produto encontrado.");
  if (erros.length) return { erros, dados: null };
  const documento = {
    modelo: MODELO_ARVORE,
    nome:
      nome
        .replace(/\.xlsx$/i, "")
        .trim()
        .slice(0, 120) || "Árvore Comercial",
    canais: CANAIS_ARVORE.map((c) => canais.find((p) => p.canal === c)!),
    linhas,
    formacao,
  };
  const r = arvoreSchema.safeParse(documento);
  if (!r.success)
    return {
      erros: r.error.issues.slice(0, 10).map((i) => `${i.path.join(".")}: ${i.message}`),
      dados: null,
    };
  return { erros: [], dados: r.data };
}

export async function importarArquivoArvore(arquivo: File) {
  if (!/\.xlsx$/i.test(arquivo.name))
    return { erros: ["Escolha um arquivo .xlsx (Excel)."], dados: null };
  if (arquivo.size > MAX_BYTES_PLANILHA)
    return { erros: ["A planilha passa de 5 MB."], dados: null };
  try {
    const abas = await lerXlsx(new Uint8Array(await arquivo.arrayBuffer()));
    return planilhaParaArvore(abas, arquivo.name);
  } catch (e) {
    return {
      erros: [e instanceof ErroPlanilha ? e.message : "Não foi possível ler a planilha."],
      dados: null,
    };
  }
}
