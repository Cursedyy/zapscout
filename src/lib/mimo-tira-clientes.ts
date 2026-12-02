/**
 * Busca de cliente/lead do Tira-pedido. Módulo puro, usado no servidor e na tela.
 * A busca ignora acentos e maiúsculas e olha nome da empresa, contato, telefone, estado e ramo.
 */
export type ClienteTira = {
  id: string;
  nome_empresa: string;
  nome_contato: string;
  telefone: string;
  responsavel_id: string | null;
  telefone_normalizado?: string | null;
  estado?: string | null;
  ramo?: string | null;
};

export const COLUNAS_CLIENTE_TIRA =
  "id,nome_empresa,nome_contato,telefone,telefone_normalizado,responsavel_id,estado,ramo";

const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const digitos = (t: string) => t.replace(/\D/g, "");
const temLetra = (t: string) => /\p{L}/u.test(t);

/** Palavras da busca, sem acento e sem pontuação (no máximo 5). "(24) 99972-3063" vira ["24", "999723063"]. */
export function tokensBuscaCliente(busca: string) {
  return semAcento(busca)
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean)
    .slice(0, 5);
}

/**
 * Filtro do PostgREST para uma palavra. O ILIKE não ignora acentos, então as letras que podem
 * ter acento viram "_" (qualquer caractere); a conferência exata é feita depois por
 * `filtrarClientesTira`. A palavra só tem letras e números, sem caracteres reservados.
 */
export function filtroOrCliente(token: string) {
  const padrao = `*${token.replace(/[aeiouc]/g, "_")}*`;
  const campos = /^\d+$/.test(token)
    ? ["telefone_normalizado", "telefone", "nome_empresa"]
    : ["nome_empresa", "nome_contato", "ramo", "estado", "telefone"];
  return campos.map((c) => `${c}.ilike.${padrao}`).join(",");
}

function palheiro(c: ClienteTira) {
  const texto = semAcento([c.nome_empresa, c.nome_contato, c.estado, c.ramo].filter(Boolean).join(" "));
  const numeros = [c.telefone, c.telefone_normalizado, c.nome_empresa].map((v) => digitos(v ?? "")).join(" ");
  return { texto, numeros };
}

/** Mantém quem tem todas as palavras da busca; quem começa pelo que foi digitado vem primeiro. */
export function filtrarClientesTira<T extends ClienteTira>(clientes: T[], busca: string): T[] {
  const tokens = tokensBuscaCliente(busca);
  if (!tokens.length) return clientes;
  const vistos = new Set<string>();
  const achados: { c: T; peso: number; ordem: number }[] = [];
  clientes.forEach((c, ordem) => {
    if (vistos.has(c.id)) return;
    const { texto, numeros } = palheiro(c);
    const ok = tokens.every((t) => (/^\d+$/.test(t) ? numeros.includes(t) || texto.includes(t) : texto.includes(t)));
    if (!ok) return;
    vistos.add(c.id);
    const nome = semAcento(rotuloClienteTira(c));
    const contato = semAcento(c.nome_contato ?? "");
    const peso = nome.startsWith(tokens[0]) || contato.startsWith(tokens[0]) ? 0 : 1;
    achados.push({ c, peso, ordem });
  });
  return achados.sort((a, b) => a.peso - b.peso || a.ordem - b.ordem).map((a) => a.c);
}

/** Nome mostrado: a empresa; quando ela é só número ou emoji, o nome do contato. */
export function rotuloClienteTira(c: Pick<ClienteTira, "nome_empresa" | "nome_contato">) {
  const empresa = c.nome_empresa.trim();
  const contato = (c.nome_contato ?? "").trim();
  return temLetra(empresa) || !temLetra(contato) ? empresa || contato || "Sem nome" : contato;
}

export function telefoneExibidoTira(telefone: string) {
  const d = digitos(telefone);
  const n = d.length >= 12 && d.startsWith("55") ? d.slice(2) : d;
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return telefone.trim();
}

/** Segunda linha da opção: contato, telefone, estado e ramo, sem repetir o nome mostrado. */
export function detalheClienteTira(c: ClienteTira) {
  const rotulo = rotuloClienteTira(c);
  const contato = (c.nome_contato ?? "").trim();
  const empresa = c.nome_empresa.trim();
  const telefone = telefoneExibidoTira(c.telefone || c.telefone_normalizado || "");
  return [
    contato && semAcento(contato) !== semAcento(rotulo) ? contato : "",
    rotulo !== empresa && temLetra(empresa) ? empresa : "",
    telefone && telefone !== rotulo ? telefone : "",
    (c.estado ?? "").trim(),
    (c.ramo ?? "").trim(),
  ]
    .filter(Boolean)
    .join(" · ");
}
