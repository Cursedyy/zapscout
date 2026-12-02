import type { UnidadeInput } from "./mimo-carteira";
import { unidadeSchema } from "./mimo-carteira";

export function cnpjValido(valor: string) {
  if (!/^\d{14}$/.test(valor) || /^(\d)\1+$/.test(valor)) return false;
  const digito = (base: string) => {
    let peso = base.length - 7;
    let soma = 0;
    for (const d of base) {
      soma += Number(d) * peso--;
      if (peso === 1) peso = 9;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return (
    digito(valor.slice(0, 12)) === Number(valor[12]) &&
    digito(valor.slice(0, 13)) === Number(valor[13])
  );
}

export const CAMPOS_IMPORTACAO = {
  nome: "Nome da unidade",
  razao: "Razão social",
  cnpj: "CNPJ",
  rede: "Rede confirmada",
  grupo: "Grupo econômico",
  canal: "Canal",
  classe: "Classe A/B/C",
  cidade: "Cidade",
  uf: "UF",
  instagram: "Instagram",
  proprietario: "Proprietário",
  telefone_proprietario: "Telefone do proprietário",
  whatsapp_proprietario: "WhatsApp do proprietário",
  email_proprietario: "E-mail do proprietário",
  comprador: "Comprador",
  telefone_comprador: "Telefone do comprador",
  whatsapp_comprador: "WhatsApp do comprador",
  email_comprador: "E-mail do comprador",
  loja: "Contato geral da loja",
  telefone_loja: "Telefone da loja",
  whatsapp_loja: "WhatsApp da loja",
  email_loja: "E-mail da loja",
  observacoes: "Observações",
} as const;
export type Mapeamento = Record<keyof typeof CAMPOS_IMPORTACAO, string>;
const normalizar = (valor: string) =>
  valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
const PADRAO: Mapeamento = {
  nome: "Franquia",
  razao: "Razão Social",
  cnpj: "CNPJ",
  rede: "",
  grupo: "Grupo Econômico",
  canal: "Canal",
  classe: "Prioridade",
  cidade: "Cidade",
  uf: "Estado",
  instagram: "Instagram",
  proprietario: "Proprietário",
  telefone_proprietario: "Telefone — Proprietário",
  whatsapp_proprietario: "WhatsApp — Proprietário",
  email_proprietario: "E-mail — Proprietário",
  comprador: "Comprador",
  telefone_comprador: "Telefone — Comprador",
  whatsapp_comprador: "WhatsApp — Comprador",
  email_comprador: "E-mail — Comprador",
  loja: "Contato da loja",
  telefone_loja: "Telefone — Loja",
  whatsapp_loja: "WhatsApp — Loja",
  email_loja: "E-mail — Loja",
  observacoes: "Observações",
};
export function mapeamentoInicial(cabecalhos: string[]): Mapeamento {
  const alternativas: Partial<Record<keyof Mapeamento, string[]>> = {
    nome: ["Franquia", "Nome Fantasia", "Nome da unidade", "Unidade"],
    cidade: ["Cidade", "Município", "Municipio"],
    rede: ["Rede", "Rede / Franquia", "Rede/Franquia", "Franquia"],
  };
  return Object.fromEntries(
    Object.entries(PADRAO).map(([k, v]) => {
      const opcoes = alternativas[k as keyof Mapeamento] ?? [v];
      const coluna =
        opcoes.flatMap((opcao) =>
          cabecalhos.filter((c) => normalizar(c) === normalizar(opcao)),
        )[0] ?? "";
      return [k, coluna];
    }),
  ) as Mapeamento;
}
export type ContatoImportacao = {
  nome: string;
  telefone: string;
  whatsapp: string;
  email: string;
  papel: "Proprietário" | "Comprador" | "Outro";
};
const PAPEIS_IMPORTACAO = {
  proprietario: "Proprietário",
  comprador: "Comprador",
  loja: "Outro",
} as const;
export type LinhaCarteira = {
  linha: number;
  unidade: UnidadeInput;
  contatos: ContatoImportacao[];
  originais: Record<string, string>;
  problemas: string[];
  redeSugerida: string;
};
const texto = (v: unknown) => (v == null ? "" : String(v).trim());
const limpar = (v: unknown) => {
  const s = texto(v);
  return !s || /^-+$/.test(s) || s.toLowerCase() === "não informado" ? "" : s;
};
const indiceCabecalhoCarteira = (rows: unknown[][]) =>
  rows.findIndex(
    (r) =>
      r.filter((c) => texto(c)).length >= 2 &&
      r.some((c) =>
        ["CNPJ", "RAZAO SOCIAL", "FRANQUIA", "UNIDADE", "NOME FANTASIA"].includes(
          normalizar(texto(c)),
        ),
      ),
  );
export function cabecalhoCarteira(rows: unknown[][]) {
  const index = indiceCabecalhoCarteira(rows);
  if (index < 0) throw Error("Cabeçalhos de unidades não encontrados.");
  return { index, nomes: rows[index].map(texto) };
}
export async function lerAbaCarteira(
  abas: string[],
  ler: (aba: string) => Promise<unknown[][]>,
): Promise<unknown[][]> {
  const ordenadas = [...abas].sort((a, b) => {
    const prioridade = (nome: string) =>
      normalizar(nome) === "BASE POTENCIAL" ? 0 : normalizar(nome) === "UNIDADES" ? 1 : 2;
    return prioridade(a) - prioridade(b);
  });
  for (const aba of ordenadas) {
    const rows = await ler(aba);
    if (indiceCabecalhoCarteira(rows) >= 0) return rows;
  }
  throw Error(
    "Nenhuma aba contém cabeçalhos de unidades. Confira se há Nome Fantasia ou Franquia, Razão Social e CNPJ.",
  );
}
const REDES: Record<string, string> = {
  "BIO MUNDO": "Bio Mundo",
  "FIT LAND": "Fitland",
  FITLAND: "Fitland",
  "CIA DA SAUDE": "Cia da Saúde",
  "DIVINA TERRA": "Divina Terra",
};
/** A coluna Franquia mistura redes e lojas independentes; somente marcas exatas viram redes. */
export function prepararBaseCarteira(rows: unknown[][], mapeamento?: Mapeamento): LinhaCarteira[] {
  const header = cabecalhoCarteira(rows);
  const nomes = header.nomes;
  const m = mapeamento ?? mapeamentoInicial(nomes);
  const vistas = new Set<string>();
  const resultado: LinhaCarteira[] = [];
  rows.slice(header.index + 1).forEach((r, i) => {
    const raw = Object.fromEntries(
      nomes.filter(Boolean).map((n) => [n, texto(r[nomes.indexOf(n)])]),
    );
    const valor = (k: keyof Mapeamento) => limpar(raw[m[k]]);
    const razao = valor("razao"),
      nome = valor("nome") || razao;
    if (!nome) return;
    const redeOrigem = valor("rede");
    const redeConhecida = REDES[normalizar(redeOrigem)];
    const rede = redeConhecida ?? (normalizar(m.rede) === "FRANQUIA" ? "" : redeOrigem);
    const problemas: string[] = [];
    let cnpj = valor("cnpj").replace(/\D/g, "");
    if (cnpj && cnpj.length < 14) {
      const padded = cnpj.padStart(14, "0");
      if (cnpjValido(padded)) cnpj = padded;
    }
    if (cnpj && !cnpjValido(cnpj))
      problemas.push("CNPJ inválido: corrija ou remova o CNPJ explicitamente.");
    if (cnpj && vistas.has(cnpj)) problemas.push("CNPJ repetido: revisar antes de selecionar.");
    if (cnpj) vistas.add(cnpj);
    const prioridade = valor("classe").toUpperCase();
    if (prioridade && !["A", "B", "C"].includes(prioridade)) problemas.push("Classe desconhecida.");
    const parsed = unidadeSchema.safeParse({
      nome,
      razao_social: razao,
      cnpj,
      rede,
      grupo: valor("grupo"),
      canal: valor("canal"),
      cidade: valor("cidade"),
      uf: valor("uf").toUpperCase(),
      instagram: valor("instagram"),
      classe: ["A", "B", "C"].includes(prioridade) ? prioridade : "",
      observacoes: valor("observacoes"),
    });
    if (!parsed.success) problemas.push(parsed.error.issues.map((e) => e.message).join("; "));
    const contatos: ContatoImportacao[] = [];
    for (const papel of Object.keys(PAPEIS_IMPORTACAO) as (keyof typeof PAPEIS_IMPORTACAO)[]) {
      const c = {
        nome: valor(papel),
        telefone: valor(`telefone_${papel}`),
        whatsapp: valor(`whatsapp_${papel}`),
        email: valor(`email_${papel}`),
        papel: PAPEIS_IMPORTACAO[papel],
      };
      if (c.nome || c.telefone || c.whatsapp || c.email) contatos.push(c);
    }
    resultado.push({
      linha: header.index + i + 2,
      unidade: parsed.success
        ? parsed.data
        : unidadeSchema.parse({
            nome: nome.length >= 2 ? nome.slice(0, 200) : "Revisar unidade",
            cnpj,
          }),
      contatos,
      originais: raw,
      problemas,
      redeSugerida: REDES[normalizar(nome)] ?? "",
    });
  });
  if (resultado.length > 10000) throw Error("Limite de 10 mil unidades por arquivo.");
  return resultado;
}
export function lerCsvCarteira(text: string) {
  const delimitador =
    text.split(/\r?\n/, 1)[0].split(";").length > text.split(/\r?\n/, 1)[0].split(",").length
      ? ";"
      : ",";
  const rows: string[][] = [];
  let row: string[] = [],
    campo = "",
    aspas = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (aspas && text[i + 1] === '"') {
        campo += '"';
        i++;
      } else aspas = !aspas;
    } else if (c === delimitador && !aspas) {
      row.push(campo);
      campo = "";
    } else if (c === "\n" && !aspas) {
      row.push(campo.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      campo = "";
    } else campo += c;
  }
  if (aspas) throw Error("CSV com aspas não fechadas.");
  if (campo || row.length) {
    row.push(campo.replace(/\r$/, ""));
    rows.push(row);
  }
  if (rows[0]?.[0]) rows[0][0] = rows[0][0].replace(/^\uFEFF/, "");
  return rows;
}
export async function hashCarteira(bytes: BufferSource) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
export async function lerBaseExcelCarteira(file: File) {
  const { default: read, readSheetNames } = await import("read-excel-file");
  const abas = await readSheetNames(file);
  const rows = await lerAbaCarteira(abas, (aba) => read(file, { sheet: aba }));
  return prepararBaseCarteira(rows);
}
