// Gera a base compacta da dívida ativa da União (dados abertos da PGFN) por raiz de CNPJ.
// Uso: node scripts/gerar-pgfn-divida-ativa.mjs <pastaDeTrabalho> [trimestre]
//   trimestre: ex. 2026_trimestre_03; vazio = o mais recente publicado.
// Saída em <pastaDeTrabalho>/saida: manifesto.json e pj/<0000-9999>.csv (publicados pelo workflow
// "Dados PGFN" na branch dados-pgfn). Zips já presentes na pasta não são baixados de novo.
// Escreve "pular=true" em $GITHUB_OUTPUT quando a branch já tem o trimestre mais recente.
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";
import {
  acumularPgfn,
  cabecalhoPgfn,
  fragmentoDaRaiz,
  linhaDoFragmento,
  registroPgfn,
} from "../src/lib/mimo-pgfn-dados.ts";

const BASE = "https://dadosabertos.pgfn.gov.br";
const PUBLICADO = "https://raw.githubusercontent.com/Cursedyy/zapscout/dados-pgfn/manifesto.json";
// O arquivo de tributos federais mudou de nome em 2026 (Nao_Previdenciario → Sistema_SIDA).
const ARQUIVOS = [
  { sistema: "SIDA", nomes: ["Dados_abertos_Sistema_SIDA", "Dados_abertos_Nao_Previdenciario"] },
  { sistema: "PREV", nomes: ["Dados_abertos_Previdenciario"] },
  { sistema: "FGTS", nomes: ["Dados_abertos_FGTS"] },
];
const CABECALHOS = { "user-agent": "zapscout-pgfn/1.0" };

const [pasta, pedido] = process.argv.slice(2);
if (!pasta) throw Error("Informe a pasta de trabalho.");
if (pedido && !/^\d{4}_trimestre_0[1-4]$/.test(pedido))
  throw Error(`Trimestre inválido: ${pedido}`);
mkdirSync(pasta, { recursive: true });

const existe = async (url) => {
  const r = await fetch(url, { method: "HEAD", headers: CABECALHOS });
  return r.ok;
};

/** Para um trimestre, o nome publicado de cada arquivo; `null` se faltar algum. */
async function arquivosDo(trimestre) {
  const achados = [];
  for (const a of ARQUIVOS) {
    let nome = null;
    for (const n of a.nomes)
      if (await existe(`${BASE}/${trimestre}/${n}.zip`)) {
        nome = n;
        break;
      }
    if (!nome) return null;
    achados.push({ sistema: a.sistema, nome });
  }
  return achados;
}

async function trimestreMaisRecente() {
  const hoje = new Date();
  let ano = hoje.getUTCFullYear();
  let tri = Math.floor(hoje.getUTCMonth() / 3) + 1;
  for (let i = 0; i < 6; i++) {
    const t = `${ano}_trimestre_0${tri}`;
    const arquivos = await arquivosDo(t);
    if (arquivos) return { trimestre: t, arquivos };
    if (--tri === 0) [ano, tri] = [ano - 1, 4];
  }
  throw Error("Nenhum trimestre completo da PGFN nos últimos 18 meses.");
}

const { trimestre, arquivos } = pedido
  ? { trimestre: pedido, arquivos: await arquivosDo(pedido) }
  : await trimestreMaisRecente();
if (!arquivos) throw Error(`O trimestre ${trimestre} não tem os três arquivos publicados.`);
console.log(`Trimestre ${trimestre}: ${arquivos.map((a) => a.nome).join(", ")}`);

if (process.env.GITHUB_OUTPUT && !process.env.FORCAR) {
  const r = await fetch(PUBLICADO, { headers: CABECALHOS }).catch(() => null);
  const atual = r?.ok ? await r.json().catch(() => null) : null;
  if (atual?.trimestre === trimestre) {
    console.log("A branch dados-pgfn já tem este trimestre. Nada a fazer.");
    appendFileSync(process.env.GITHUB_OUTPUT, "pular=true\n");
    process.exit(0);
  }
}

const mapa = new Map();
for (const { sistema, nome } of arquivos) {
  const zip = join(pasta, `${trimestre}-${nome}.zip`);
  if (!existsSync(zip)) {
    console.log(`Baixando ${nome}.zip…`);
    const r = await fetch(`${BASE}/${trimestre}/${nome}.zip`, { headers: CABECALHOS });
    if (!r.ok || !r.body) throw Error(`PGFN respondeu ${r.status} para ${nome}.zip`);
    await pipeline(Readable.fromWeb(r.body), createWriteStream(zip));
  }
  // unzip -p junta todos os CSVs do zip; cada um traz o próprio cabeçalho.
  const unzip = spawn("unzip", ["-p", zip], { stdio: ["ignore", "pipe", "inherit"] });
  unzip.stdout.setEncoding("latin1");
  let cab = null;
  let linhas = 0;
  let pj = 0;
  for await (const linha of createInterface({ input: unzip.stdout, crlfDelay: Infinity })) {
    if (linha.startsWith("CPF_CNPJ;") || linha.startsWith("﻿CPF_CNPJ;")) {
      cab = cabecalhoPgfn(linha);
      continue;
    }
    if (!cab || !linha) continue;
    linhas++;
    const r = registroPgfn(linha, cab);
    if (!r) continue;
    pj++;
    acumularPgfn(mapa, r, sistema);
  }
  const codigo = await new Promise((ok) => unzip.on("close", ok));
  if (codigo !== 0) throw Error(`unzip falhou (${codigo}) em ${zip}`);
  if (!cab || !pj) throw Error(`${nome}: nenhuma linha de pessoa jurídica lida.`);
  console.log(
    `${nome}: ${linhas} inscrições, ${pj} de pessoa jurídica. Raízes até agora: ${mapa.size}`,
  );
}

// Referência AAAAMM: trimestre N termina no mês 3N.
const [ano, , tri] = trimestre.split("_");
const referencia = `${ano}${String(Number(tri) * 3).padStart(2, "0")}`;

const saida = join(pasta, "saida");
rmSync(saida, { recursive: true, force: true });
mkdirSync(join(saida, "pj"), { recursive: true });
const fragmentos = new Map();
for (const raiz of [...mapa.keys()].sort()) {
  const f = fragmentoDaRaiz(raiz);
  if (!fragmentos.has(f)) fragmentos.set(f, []);
  fragmentos.get(f).push(linhaDoFragmento(raiz, mapa.get(raiz)));
}
for (const [f, linhas] of fragmentos)
  writeFileSync(join(saida, "pj", `${f}.csv`), linhas.join("\n") + "\n");
const manifesto = {
  versao: 1,
  trimestre,
  referencia,
  geradoEm: new Date().toISOString(),
  empresas: mapa.size,
};
writeFileSync(join(saida, "manifesto.json"), JSON.stringify(manifesto, null, 2) + "\n");
writeFileSync(
  join(saida, "README.md"),
  `# Dívida ativa da União por raiz de CNPJ\n\nGerado automaticamente pelo workflow "Dados PGFN" a partir dos dados abertos da PGFN (${BASE}/${trimestre}/).\nNão edite: a branch é recriada a cada trimestre.\n\nLinha: raiz;inscrições em cobrança;valor em cobrança (centavos);inscrições parceladas/garantidas/suspensas;valor (centavos);ajuizadas;inscrição mais antiga (AAAAMMDD);sistemas (S tributos, P previdenciária, F FGTS)\n`,
);
console.log(`Pronto: ${mapa.size} raízes em ${fragmentos.size} fragmentos (${saida}).`);
