// Gera src/lib/mimo-agente-cidades-dados.ts a partir da lista IBGE já usada pelo estudo de mercado
// (src/lib/mimo-mercado-dados.json: código IBGE, nome, população).
// Entra só a cidade cujo nome aponta para um único estado na prática: 30 mil habitantes ou mais e
// pelo menos 10 vezes a população somada das homônimas ("Belém" → PA; "Bom Jesus" fica de fora).
// Uso: node scripts/gerar-cidades-uf-agente.mjs
import { readFileSync, writeFileSync } from "node:fs";

const dados = JSON.parse(
  readFileSync(new URL("../src/lib/mimo-mercado-dados.json", import.meta.url), "utf8"),
);
const UF = {
  11: "RO",
  12: "AC",
  13: "AM",
  14: "RR",
  15: "PA",
  16: "AP",
  17: "TO",
  21: "MA",
  22: "PI",
  23: "CE",
  24: "RN",
  25: "PB",
  26: "PE",
  27: "AL",
  28: "SE",
  29: "BA",
  31: "MG",
  32: "ES",
  33: "RJ",
  35: "SP",
  41: "PR",
  42: "SC",
  43: "RS",
  50: "MS",
  51: "MT",
  52: "GO",
  53: "DF",
};
const normal = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const grupos = new Map();
for (const [codigo, nome, populacao] of dados.municipios) {
  const chave = normal(nome);
  if (!grupos.has(chave)) grupos.set(chave, []);
  grupos.get(chave).push({ nome, uf: UF[String(codigo).slice(0, 2)], populacao });
}
const linhas = [];
for (const lista of grupos.values()) {
  lista.sort((a, b) => b.populacao - a.populacao);
  const [maior, ...homonimas] = lista;
  const resto = homonimas.reduce((soma, c) => soma + c.populacao, 0);
  if (!maior.uf) throw new Error(`UF desconhecida para ${maior.nome}`);
  if (maior.populacao >= 30000 && maior.populacao >= 10 * resto)
    linhas.push(`${maior.nome}|${maior.uf}`);
}
linhas.sort((a, b) => a.localeCompare(b, "pt-BR"));
writeFileSync(
  new URL("../src/lib/mimo-agente-cidades-dados.ts", import.meta.url),
  `// Gerado por scripts/gerar-cidades-uf-agente.mjs (IBGE, população ${dados.anoPopulacao}). Não editar à mão.\n` +
    `// "Cidade|UF" separados por ";": só cidades cujo nome indica um único estado.\n` +
    `export const CIDADES_UF_AGENTE =\n  ${JSON.stringify(linhas.join(";"))};\n`,
);
console.log(`${linhas.length} cidades`);
