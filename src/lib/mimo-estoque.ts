import { z } from "zod";
import { gerarCsv } from "./mimo-relatorio";

/**
 * Gestão de estoque MiMo. Módulo puro (tela e servidor).
 * Quantidade e custo médio vêm da posição de estoque do Omie (somente leitura). O preço de venda
 * é o da tabela Venda Direta da Árvore Comercial, que é por unidade: cada item do Omie é uma
 * embalagem (unidade, display ou caixa) e o valor é multiplicado pelas unidades da embalagem.
 * Nada é estimado: sem preço, sem custo ou sem embalagem identificada, o valor fica em branco.
 */

/** Data da posição de estoque (AAAA-MM-DD). */
export const dataEstoqueSchema = z
  .object({ data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
  .strict();

/** Display de barrinhas: mesma quantidade do catálogo do Tira-pedido ("Display de 15"). */
export const UNIDADES_POR_DISPLAY = 15;

const numero = z
  .union([z.number(), z.string().trim().regex(/^-?\d+(\.\d+)?$/).transform(Number)])
  .nullish()
  .transform((v) => (v == null || !Number.isFinite(v) ? null : v));
const texto = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((v) => (v == null ? "" : String(v).trim()));

/** Item de `produtos` do ListarPosEstoque (estoque/consulta). Campos extras são ignorados. */
export const posicaoEstoqueSchema = z.object({
  nCodProd: z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)]),
  cCodigo: texto,
  cDescricao: texto,
  nSaldo: numero,
  nCMC: numero,
  nPendente: numero,
  estoque_minimo: numero,
  reservado: numero,
});

export type ReferenciaVendaDireta = {
  codigo: string;
  produto: string;
  /** Custo e preço por unidade, em reais, como na Árvore Comercial (texto decimal). */
  custo: string | null;
  preco: string | null;
};

export type EmbalagemOmie = {
  /** Código do produto na Árvore Comercial (M001...), quando o código do Omie segue o padrão. */
  referencia: string | null;
  tipo: "unidade" | "display" | "caixa" | "indefinida";
  unidades: number | null;
};

/**
 * Códigos do Omie: UN001 (unidade), DP001 (display) e M001 (caixa fechada) são o mesmo produto
 * M001 da Árvore Comercial. A quantidade da caixa vem da própria descrição ("CX C/ 12 UN").
 */
export function embalagemOmie(codigo: string, descricao: string): EmbalagemOmie {
  const m = /^(M|DP|UN)0*(\d{1,3})$/i.exec(codigo.trim());
  const referencia = m ? `M${m[2].padStart(3, "0")}` : null;
  const caixa = /\bCX\s*C\/\s*(\d{1,4})\s*UN/i.exec(descricao);
  if (caixa) return { referencia, tipo: "caixa", unidades: Number(caixa[1]) };
  const prefixo = m?.[1].toUpperCase();
  if (prefixo === "DP" || /\bDISPLAY\b/i.test(descricao))
    return { referencia, tipo: "display", unidades: UNIDADES_POR_DISPLAY };
  if (prefixo === "UN" || /\bUNIDADE\b/i.test(descricao))
    return { referencia, tipo: "unidade", unidades: 1 };
  return { referencia, tipo: "indefinida", unidades: null };
}

export type LinhaEstoque = {
  id: number;
  codigo: string;
  produto: string;
  /** Produto de venda (tem linha na Venda Direta) ou insumo/outros. */
  grupo: "venda" | "outros";
  referencia: string | null;
  embalagem: EmbalagemOmie["tipo"];
  unidades: number | null;
  saldo: number;
  reservado: number;
  pendente: number;
  minimo: number;
  abaixoMinimo: boolean;
  /** Centavos por embalagem (como o item está no Omie). Nulo = não informado. */
  custoOmie: number | null;
  custoArvore: number | null;
  precoVenda: number | null;
  /** Centavos, sempre sobre o saldo positivo. Nulo = sem base para calcular. */
  valorCustoOmie: number | null;
  valorCustoArvore: number | null;
  valorVenda: number | null;
  avisos: string[];
};

const centavos = (reais: number) => Math.round(reais * 100);

export const tabelaVendaDireta = (referencia: ReferenciaVendaDireta[]) =>
  new Map(referencia.map((r) => [r.codigo.trim().toUpperCase(), r]));

/**
 * Embalagem do item do Omie e, quando ele é produto de venda, custo da Árvore e preço da Venda
 * Direta por embalagem, em centavos. Mesma regra para o estoque e para a demanda.
 */
export function valoresDaEmbalagem(
  codigo: string,
  descricao: string,
  tabela: Map<string, ReferenciaVendaDireta>,
) {
  const emb = embalagemOmie(codigo, descricao);
  const ref = emb.referencia ? tabela.get(emb.referencia) : tabela.get(codigo.trim().toUpperCase());
  const avisos: string[] = [];
  let custoArvore: number | null = null;
  let precoVenda: number | null = null;
  if (ref) {
    if (emb.unidades === null) avisos.push("Embalagem não identificada pelo código ou descrição");
    else {
      if (ref.custo !== null) custoArvore = centavos(Number(ref.custo) * emb.unidades);
      else avisos.push("Sem custo na Árvore Comercial");
      if (ref.preco !== null) precoVenda = centavos(Number(ref.preco) * emb.unidades);
      else avisos.push("Sem preço na Venda Direta");
    }
  }
  return { emb, ref, custoArvore, precoVenda, avisos };
}
const somar = (a: number | null, b: number | null) => (b === null ? a : (a ?? 0) + b);

export function montarEstoque(registros: unknown[], referencia: ReferenciaVendaDireta[]) {
  const tabela = tabelaVendaDireta(referencia);
  const porProduto = new Map<number, z.infer<typeof posicaoEstoqueSchema>>();
  let invalidos = 0;
  for (const bruto of registros) {
    const r = posicaoEstoqueSchema.safeParse(bruto);
    if (!r.success || r.data.nSaldo === null) {
      invalidos++;
      continue;
    }
    const atual = porProduto.get(r.data.nCodProd);
    // O mesmo produto em mais de um local de estoque é somado.
    if (atual)
      porProduto.set(r.data.nCodProd, {
        ...atual,
        nSaldo: (atual.nSaldo ?? 0) + r.data.nSaldo,
        reservado: somar(atual.reservado, r.data.reservado),
        nPendente: atual.nPendente ?? r.data.nPendente,
        nCMC: atual.nCMC ?? r.data.nCMC,
        estoque_minimo: atual.estoque_minimo ?? r.data.estoque_minimo,
      });
    else porProduto.set(r.data.nCodProd, r.data);
  }
  const linhas: LinhaEstoque[] = [...porProduto.values()].map((p) => {
    const { emb, ref, custoArvore, precoVenda, avisos } = valoresDaEmbalagem(
      p.cCodigo,
      p.cDescricao,
      tabela,
    );
    const saldo = p.nSaldo ?? 0;
    const base = Math.max(saldo, 0);
    const minimo = p.estoque_minimo ?? 0;
    const custoOmie = p.nCMC !== null && p.nCMC > 0 ? centavos(p.nCMC) : null;
    if (custoOmie === null) avisos.push("Sem custo médio no Omie");
    if (saldo < 0) avisos.push("Saldo negativo no Omie");
    const valor = (unitario: number | null) => (unitario === null ? null : Math.round(base * unitario));
    return {
      id: p.nCodProd,
      codigo: p.cCodigo,
      produto: p.cDescricao || `Produto ${p.nCodProd}`,
      grupo: ref ? "venda" : "outros",
      referencia: ref ? ref.codigo : null,
      embalagem: emb.tipo,
      unidades: emb.unidades,
      saldo,
      reservado: p.reservado ?? 0,
      pendente: p.nPendente ?? 0,
      minimo,
      abaixoMinimo: minimo > 0 && saldo < minimo,
      custoOmie,
      custoArvore,
      precoVenda,
      valorCustoOmie: valor(custoOmie),
      valorCustoArvore: valor(custoArvore),
      valorVenda: valor(precoVenda),
      avisos,
    };
  });
  linhas.sort(
    (a, b) =>
      (a.grupo === b.grupo ? 0 : a.grupo === "venda" ? -1 : 1) ||
      a.produto.localeCompare(b.produto, "pt-BR") ||
      a.id - b.id,
  );
  return { linhas, invalidos, totais: totaisEstoque(linhas) };
}

export function totaisEstoque(linhas: LinhaEstoque[]) {
  const t = {
    /** Produtos com posição diferente de zero; o cadastro sem saldo não infla o indicador. */
    itens: linhas.filter((l) => l.saldo !== 0).length,
    comSaldo: 0,
    abaixoMinimo: 0,
    valorCustoOmie: 0,
    valorCustoArvore: 0,
    valorVenda: 0,
    /** Itens com saldo positivo que ficaram fora de cada total por falta de base. */
    semCustoOmie: 0,
    semCustoArvore: 0,
    semPrecoVenda: 0,
  };
  for (const l of linhas) {
    if (l.saldo > 0) t.comSaldo++;
    if (l.abaixoMinimo) t.abaixoMinimo++;
    t.valorCustoOmie += l.valorCustoOmie ?? 0;
    t.valorCustoArvore += l.valorCustoArvore ?? 0;
    t.valorVenda += l.valorVenda ?? 0;
    if (l.saldo > 0 && l.valorCustoOmie === null) t.semCustoOmie++;
    if (l.saldo > 0 && l.grupo === "venda" && l.valorCustoArvore === null) t.semCustoArvore++;
    if (l.saldo > 0 && l.grupo === "venda" && l.valorVenda === null) t.semPrecoVenda++;
  }
  return t;
}

const ROTULO_EMBALAGEM: Record<LinhaEstoque["embalagem"], string> = {
  unidade: "Unidade",
  display: "Display",
  caixa: "Caixa",
  indefinida: "",
};
export function rotuloEmbalagem(l: Pick<LinhaEstoque, "embalagem" | "unidades">) {
  if (l.embalagem === "indefinida" || l.unidades === null) return "";
  return l.embalagem === "unidade" ? "Unidade" : `${ROTULO_EMBALAGEM[l.embalagem]} com ${l.unidades}`;
}

const reais = (c: number | null) => (c === null ? "" : c / 100);
export const csvEstoque = (linhas: LinhaEstoque[]) =>
  gerarCsv(
    [
      "Produto",
      "Código Omie",
      "Tipo",
      "Embalagem",
      "Saldo",
      "Reservado",
      "Em pedidos abertos",
      "Estoque mínimo",
      "Abaixo do mínimo",
      "Custo médio Omie (R$)",
      "Valor a custo Omie (R$)",
      "Custo Árvore Comercial (R$)",
      "Valor a custo Árvore (R$)",
      "Preço Venda Direta (R$)",
      "Valor a preço de venda (R$)",
      "Observações",
    ],
    linhas.map((l) => [
      l.produto,
      l.codigo,
      l.grupo === "venda" ? "Produto de venda" : "Insumo/outros",
      rotuloEmbalagem(l),
      l.saldo,
      l.reservado,
      l.pendente,
      l.minimo,
      l.abaixoMinimo ? "Sim" : "",
      reais(l.custoOmie),
      reais(l.valorCustoOmie),
      reais(l.custoArvore),
      reais(l.valorCustoArvore),
      reais(l.precoVenda),
      reais(l.valorVenda),
      l.avisos.join("; "),
    ]),
  );
