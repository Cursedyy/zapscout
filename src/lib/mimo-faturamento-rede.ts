import { dinheiro } from "./mimo-pedido";
import { mascararDocumento } from "./mimo-credito";
import { rotuloMes } from "./mimo-demanda";
import { gerarCsv } from "./mimo-relatorio";
import { importarModulo } from "./versao-nova";
import type { NotaLiquida } from "./mimo-relatorios-omie";

/**
 * Faturamento por rede (Carteira). Módulo puro (tela e servidor).
 * Cruza as unidades da Carteira com as NF-e do Omie pelo CNPJ exato. Nada é atribuído por
 * semelhança: CNPJ parecido com o de uma rede só aparece para conferência interna.
 */
export type UnidadeRede = {
  id: string;
  nome: string;
  rede: string;
  cnpj: string;
  cidade: string;
  uf: string;
};
export type VendaCnpj = { cnpj: string; cliente: string; notas: number; centavos: number };
export type FaturamentoMes = {
  mes: string;
  fechado: boolean;
  vendas: VendaCnpj[];
  /** NF-e com devolução parcial sem valor no Omie: ficam fora, nunca estimadas. */
  parciaisSemValor: VendaCnpj[];
  invalidas: number;
};

const semAcento = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();

/** Soma as NF-e por CNPJ. Pessoa física (CPF) não é loja de rede e nem sai do servidor. */
export function agregarPorCnpj(notas: NotaLiquida[]): VendaCnpj[] {
  const mapa = new Map<string, VendaCnpj>();
  for (const n of notas) {
    if (!n.cnpj) continue;
    const v = mapa.get(n.cnpj) ?? { cnpj: n.cnpj, cliente: n.cliente, notas: 0, centavos: 0 };
    v.notas++;
    v.centavos += n.liquidoCentavos;
    mapa.set(n.cnpj, v);
  }
  return [...mapa.values()];
}

export type LojaFaturamento = UnidadeRede & { notas: number; centavos: number };
export type RedeFaturamento = {
  rede: string;
  centavos: number;
  notas: number;
  /** Lojas da rede na Carteira. */
  lojas: number;
  semCnpj: number;
  compraram: LojaFaturamento[];
  porMes: { mes: string; notas: number; centavos: number }[];
  /** Uso interno: clientes com cara de loja da rede que não estão nela na Carteira. */
  conferir: VendaCnpj[];
  parciaisSemValor: number;
};

export function montarFaturamentoRedes(
  unidades: UnidadeRede[],
  meses: FaturamentoMes[],
): RedeFaturamento[] {
  const grupos = new Map<string, UnidadeRede[]>();
  for (const u of unidades) {
    const chave = semAcento(u.rede);
    if (chave) grupos.set(chave, [...(grupos.get(chave) ?? []), u]);
  }
  const cadastrados = new Set([...grupos.values()].flat().map((u) => u.cnpj));
  const ordenados = [...meses].sort((a, b) => a.mes.localeCompare(b.mes));
  return [...grupos]
    .map(([chave, lojas]) => {
      const porCnpj = new Map(
        lojas.filter((u) => u.cnpj).map((u) => [u.cnpj, { ...u, notas: 0, centavos: 0 }]),
      );
      const raizes = new Set([...porCnpj.keys()].map((c) => c.slice(0, 8)));
      const conferir = new Map<string, VendaCnpj>();
      let parciaisSemValor = 0;
      const porMes = ordenados.map((m) => {
        const total = { mes: m.mes, notas: 0, centavos: 0 };
        for (const v of m.vendas) {
          const loja = porCnpj.get(v.cnpj);
          if (loja) {
            loja.notas += v.notas;
            loja.centavos += v.centavos;
            total.notas += v.notas;
            total.centavos += v.centavos;
          } else if (
            !cadastrados.has(v.cnpj) &&
            (raizes.has(v.cnpj.slice(0, 8)) || semAcento(v.cliente).includes(chave))
          ) {
            const c = conferir.get(v.cnpj) ?? { ...v, notas: 0, centavos: 0 };
            c.notas += v.notas;
            c.centavos += v.centavos;
            conferir.set(v.cnpj, c);
          }
        }
        for (const p of m.parciaisSemValor) if (porCnpj.has(p.cnpj)) parciaisSemValor += p.notas;
        return total;
      });
      return {
        rede: lojas[0].rede.trim(),
        centavos: porMes.reduce((s, m) => s + m.centavos, 0),
        notas: porMes.reduce((s, m) => s + m.notas, 0),
        lojas: lojas.length,
        semCnpj: lojas.filter((u) => !u.cnpj).length,
        compraram: [...porCnpj.values()]
          .filter((l) => l.notas > 0)
          .sort((a, b) => b.centavos - a.centavos),
        porMes,
        conferir: [...conferir.values()].sort((a, b) => b.centavos - a.centavos),
        parciaisSemValor,
      };
    })
    .sort((a, b) => b.centavos - a.centavos || a.rede.localeCompare(b.rede, "pt-BR"));
}

const extremos = (r: RedeFaturamento) => [r.porMes[0].mes, r.porMes[r.porMes.length - 1].mes];
export const periodoRede = (r: RedeFaturamento) => {
  const [de, ate] = extremos(r);
  return de === ate ? rotuloMes(de) : `${rotuloMes(de)} a ${rotuloMes(ate)}`;
};
export const arquivoRede = (r: RedeFaturamento, extensao: string) =>
  `faturamento-mimo-${semAcento(r.rede)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")}-${extremos(r).join("-a-")}.${extensao}`;

export const csvFaturamentoRede = (r: RedeFaturamento) =>
  gerarCsv(
    ["Rede", "Loja", "CNPJ", "Cidade", "UF", "Notas", "Faturamento (R$)"],
    r.compraram.map((l) => [
      r.rede,
      l.nome,
      mascararDocumento(l.cnpj),
      l.cidade,
      l.uf,
      l.notas,
      l.centavos / 100,
    ]),
  );

type RGB = [number, number, number];
const LARANJA: RGB = [194, 80, 10],
  TEXTO: RGB = [50, 40, 35],
  SUAVE: RGB = [120, 105, 95];
type Coluna = { t: string; w: number; a: "left" | "right" };

/** PDF de UMA rede, para o gestor dela: nunca leva dados de outra rede nem avisos internos. */
export async function gerarPdfFaturamentoRede(r: RedeFaturamento, atualizadoEm: string) {
  const { jsPDF } = await importarModulo(() => import("jspdf"));
  // O espaço não separável do "R$" desalinha a coluna da direita no jsPDF.
  const reais = (centavos: number) => dinheiro(centavos).replace(/\u00a0/g, " ");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const M = 15,
    L = 210,
    LIMITE = 275;
  let y = 20;
  const fonte = (estilo: "normal" | "bold", tamanho: number, cor: RGB = TEXTO) => {
    doc.setFont("helvetica", estilo);
    doc.setFontSize(tamanho);
    doc.setTextColor(...cor);
  };
  const novaPagina = () => {
    doc.addPage();
    y = 20;
  };
  const tabela = (titulo: string, colunas: Coluna[], linhas: string[][]) => {
    const linha = (valores: string[], cabecalho = false) => {
      const estilo = () => fonte(cabecalho ? "bold" : "normal", 9, cabecalho ? LARANJA : TEXTO);
      estilo();
      const partes = valores.map((v, i) => doc.splitTextToSize(v, colunas[i].w - 3) as string[]);
      const altura = Math.max(...partes.map((p) => p.length)) * 4 + 2.5;
      if (y + altura > LIMITE) {
        novaPagina();
        linha(
          colunas.map((c) => c.t),
          true,
        );
        estilo();
      }
      let x = M;
      partes.forEach((p, i) => {
        const c = colunas[i];
        doc.text(p, c.a === "right" ? x + c.w : x, y + 4, { align: c.a });
        x += c.w;
      });
      y += altura;
      doc.setDrawColor(225, 215, 205);
      doc.line(M, y, L - M, y);
    };
    if (y + 25 > LIMITE) novaPagina();
    fonte("bold", 11);
    doc.text(titulo, M, y);
    y += 3;
    linha(
      colunas.map((c) => c.t),
      true,
    );
    linhas.forEach((l) => linha(l));
    y += 9;
  };

  fonte("bold", 18, LARANJA);
  doc.text("MiMo", M, y);
  y += 9;
  fonte("bold", 14);
  const titulo = doc.splitTextToSize(`Faturamento da rede ${r.rede}`, L - 2 * M) as string[];
  doc.text(titulo, M, y);
  y += titulo.length * 6;
  fonte("normal", 9, SUAVE);
  doc.text(`Período: ${periodoRede(r)} · Atualizado em ${atualizadoEm}`, M, y);
  y += 10;
  [
    ["Faturamento", reais(r.centavos)],
    ["Lojas que compraram", String(r.compraram.length)],
    ["Notas emitidas", String(r.notas)],
    ["Média por nota", r.notas ? reais(Math.round(r.centavos / r.notas)) : "—"],
  ].forEach(([rotulo, valor], i) => {
    fonte("normal", 8, SUAVE);
    doc.text(rotulo, M + i * 45, y);
    fonte("bold", 13);
    doc.text(valor, M + i * 45, y + 6);
  });
  y += 18;
  tabela(
    "Por mês",
    [
      { t: "Mês", w: 80, a: "left" },
      { t: "Notas", w: 40, a: "right" },
      { t: "Faturamento", w: 60, a: "right" },
    ],
    r.porMes.map((m) => [rotuloMes(m.mes), String(m.notas), reais(m.centavos)]),
  );
  tabela(
    "Por loja",
    [
      { t: "Loja", w: 53, a: "left" },
      { t: "CNPJ", w: 38, a: "left" },
      { t: "Cidade / UF", w: 42, a: "left" },
      { t: "Notas", w: 15, a: "right" },
      { t: "Faturamento", w: 32, a: "right" },
    ],
    r.compraram.map((l) => [
      l.nome,
      mascararDocumento(l.cnpj),
      [l.cidade, l.uf].filter(Boolean).join(" / ") || "—",
      String(l.notas),
      reais(l.centavos),
    ]),
  );
  const paginas = doc.getNumberOfPages();
  for (let n = 1; n <= paginas; n++) {
    doc.setPage(n);
    fonte("normal", 7.5, SUAVE);
    doc.text("Notas fiscais de venda emitidas, sem frete e já descontadas as devoluções.", M, 287);
    doc.text(`Página ${n} de ${paginas}`, L - M, 287, { align: "right" });
  }
  return doc.output("blob");
}
