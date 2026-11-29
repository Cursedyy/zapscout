// Regenera src/lib/mimo-mercado-dados.json a partir das APIs públicas do IBGE.
// Uso: node scripts/gerar-mercado-ibge.mjs [anoPopulacao]
import { writeFileSync } from "node:fs";

const API = "https://servicodados.ibge.gov.br/api/v3/agregados";
const ANO_POPULACAO = process.argv[2] ?? "2026";
// POF 2017-2018, tabela 2393, variável 1207 (kg per capita/ano), classificação 217.
const CATEGORIAS_POF = [4586, 104485, 104486, 4672, 4154];

async function baixar(url) {
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`IBGE respondeu ${resposta.status} em ${url}`);
  return resposta.json();
}

const pof = await baixar(
  `${API}/2393/periodos/2018/variaveis/1207?localidades=N3[all]&classificacao=217[${CATEGORIAS_POF.join(",")}]`,
);
const kgPerCapita = {};
for (const resultado of pof[0].resultados) {
  const [id] = Object.keys(resultado.classificacoes[0].categoria);
  kgPerCapita[id] = {};
  for (const serie of resultado.series) {
    const valor = Number(serie.serie["2018"]);
    kgPerCapita[id][serie.localidade.id] = Number.isFinite(valor) ? valor : 0;
  }
}

const populacao = await baixar(
  `${API}/6579/periodos/${ANO_POPULACAO}/variaveis/9324?localidades=N6[all]`,
);
const municipios = populacao[0].resultados[0].series.map((serie) => {
  const nome = serie.localidade.nome.replace(/ - [A-Z]{2}$/, "");
  return [Number(serie.localidade.id), nome, Number(serie.serie[ANO_POPULACAO])];
});
if (municipios.length < 5500) throw new Error(`Só ${municipios.length} municípios vieram do IBGE.`);

writeFileSync(
  new URL("../src/lib/mimo-mercado-dados.json", import.meta.url),
  JSON.stringify({ anoPof: 2018, anoPopulacao: Number(ANO_POPULACAO), kgPerCapita, municipios }),
);
console.log(`OK: ${municipios.length} municípios, ${Object.keys(kgPerCapita).length} categorias.`);
