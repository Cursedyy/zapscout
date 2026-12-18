import { z } from "zod";
import { textoOmie } from "./mimo-omie-texto";
import { gerarCsv, dataBr } from "./mimo-relatorio";
import { reaisOmieParaCentavos } from "./mimo-representantes-omie";

const datasOmie = {
  inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
};
const periodoValido = (v: { inicio: string; fim: string }) => v.inicio <= v.fim;
const ate93Dias = (v: { inicio: string; fim: string }) => (Date.parse(v.fim) - Date.parse(v.inicio)) / 86400000 <= 92;
// O Zod 4 recusa .omit() em esquema com refine: isso quebrava o módulo inteiro das server functions
// (HTTP 500 nas três abas). Cada variante é montada do zero.
export const periodoOmieSchema = z.object({ ...datasOmie, vendedor: z.number().int().positive().optional() }).strict()
  .refine(periodoValido, "Período inválido.").refine(ate93Dias, "Escolha no máximo 93 dias.");
export const periodoOmieSemVendedorSchema = z.object(datasOmie).strict()
  .refine(periodoValido, "Período inválido.").refine(ate93Dias, "Escolha no máximo 93 dias.");
export type PeriodoOmie = z.infer<typeof periodoOmieSchema>;

const numero = z.union([z.number(), z.string().trim().regex(/^\d+(\.\d+)?$/).transform(Number)]);
const codigo = z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().positive());
const texto = z.union([z.string(), z.number()]).nullish().transform((v) => v == null ? "" : String(v).trim());

const pedidoSchema = z.object({
  cabecalho: z.object({ codigo_pedido: codigo, numero_pedido: texto, etapa: texto }),
  infoCadastro: z.object({ cancelado: texto }).optional(),
  det: z.array(z.object({ produto: z.object({ codigo_produto: texto, codigo: texto, descricao: texto, quantidade: numero }) })),
});

export type LinhaSeparacao = { sku: string; codigo: string; produto: string; quantidade: number; pedidos: number; porPedido: { pedido: string; quantidade: number }[] };
export function consolidarItensSeparacao(registros: unknown[], codigoEtapa: string) {
  const itens = new Map<string, { sku: string; codigo: string; produto: string; quantidade: number; porPedido: Map<number, { pedido: string; quantidade: number }> }>();
  const pedidosEtapa = new Set<number>();
  let invalidos = 0;
  for (const bruto of registros) {
    const r = pedidoSchema.safeParse(bruto);
    if (!r.success) { invalidos++; continue; }
    if (r.data.cabecalho.etapa !== codigoEtapa || r.data.infoCadastro?.cancelado === "S") continue;
    const { codigo_pedido, numero_pedido } = r.data.cabecalho;
    for (const { produto } of r.data.det) {
      const chave = produto.codigo_produto;
      if (!chave || !Number.isFinite(produto.quantidade) || produto.quantidade < 0) { invalidos++; continue; }
      pedidosEtapa.add(codigo_pedido);
      const atual = itens.get(chave) ?? { sku: chave, codigo: produto.codigo, produto: produto.descricao, quantidade: 0, porPedido: new Map() };
      atual.quantidade += produto.quantidade;
      if (!atual.codigo && produto.codigo) atual.codigo = produto.codigo;
      const noPedido = atual.porPedido.get(codigo_pedido) ?? { pedido: numero_pedido || String(codigo_pedido), quantidade: 0 };
      noPedido.quantidade += produto.quantidade;
      atual.porPedido.set(codigo_pedido, noPedido);
      itens.set(chave, atual);
    }
  }
  const linhas: LinhaSeparacao[] = [...itens.values()].map((i) => ({
    sku: i.sku, codigo: i.codigo, produto: i.produto, quantidade: i.quantidade, pedidos: i.porPedido.size,
    porPedido: [...i.porPedido.values()].sort((a, b) => a.pedido.localeCompare(b.pedido, "pt-BR", { numeric: true })),
  })).sort((a,b) => a.produto.localeCompare(b.produto, "pt-BR"));
  return { linhas, pedidosNaEtapa: pedidosEtapa.size, invalidos };
}
const notaSchema = z.object({
  compl: z.object({ nIdNF: codigo }),
  pedido: z.object({ nIdVendedor: codigo.optional(), cDevolvido: texto, cDevParcial: texto }).optional(),
  ide: z.object({ nNF: texto, serie: texto, dEmi: z.string(), tpNF: texto, finNFe: texto, tpAmb: texto, dCan: texto, dInut: texto, cDeneg: texto }),
  nfDestInt: z.object({ nCodCli: codigo, cRazao: texto.transform(textoOmie), cnpj_cpf: texto.optional() }),
  total: z.object({ ICMSTot: z.object({ vNF: numero, vFrete: numero, vDesc: numero }) }),
  det: z.array(z.object({ prod: z.object({ cProd: texto, xProd: texto, qCom:numero.optional(), vUnCom:numero.optional(), vProd:numero.optional() }), itemPedido:z.object({ cItemDevolvido:texto, nItemQtdDevolvida:numero.optional() }).optional() })).optional(),
});
const isoOmie = (v: string) => /^\d{2}\/\d{2}\/\d{4}$/.test(v) ? v.split("/").reverse().join("-") : null;

export type NotaLiquida = { id: number; nf: string; data: string; clienteId: number; cliente: string; totalCentavos: number; freteCentavos: number; descontoCentavos: number; devolvidoCentavos: number; liquidoCentavos: number; devolucaoParcial: boolean;
  /** Vendedor do pedido no Omie (pedido.nIdVendedor); null quando a NF não tem vendedor. */
  vendedorId?: number | null;
  /** Destinatário com CPF (11 dígitos). */
  pessoaFisica?: boolean;
  /** CNPJ do destinatário (14 dígitos); ausente para CPF. */
  cnpj?: string };
function valorDevolvidoCentavos(itens: z.infer<typeof notaSchema>["det"]) {
  const devolvidos = (itens ?? []).filter((item)=>item.itemPedido?.cItemDevolvido === "S" || (item.itemPedido?.nItemQtdDevolvida ?? 0) > 0);
  if (!devolvidos.length) return null;
  let total = 0;
  for (const item of devolvidos) {
    const quantidade = item.itemPedido?.nItemQtdDevolvida ?? item.prod.qCom;
    const inteiro = item.itemPedido?.cItemDevolvido === "S" && (quantidade === undefined || item.prod.qCom === undefined || quantidade >= item.prod.qCom);
    const valor = inteiro && item.prod.vProd !== undefined ? item.prod.vProd
      : quantidade !== undefined && item.prod.vUnCom !== undefined ? quantidade * item.prod.vUnCom : null;
    const centavos = valor === null ? null : reaisOmieParaCentavos(valor);
    if (centavos === null) return null;
    total += centavos;
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
}
/** Item faturado de uma NF válida, já sem a quantidade devolvida (base da demanda por produto). */
export type ItemVendido = { sku: string; produto: string; quantidade: number };
export function normalizarNotasRelatorios(registros: unknown[], periodo: PeriodoOmie) {
  const notas: NotaLiquida[] = [], notasParciais: NotaLiquida[] = [], notasSku: NotaLiquida[] = [];
  const compras = new Map<number, Set<string>>(); let invalidas = 0;
  const itensVendidos: ItemVendido[] = []; let itensSemBase = 0;
  for (const bruto of registros) {
    const r = notaSchema.safeParse(bruto); if (!r.success) { invalidas++; continue; }
    const n = r.data, data = isoOmie(n.ide.dEmi);
    const total = reaisOmieParaCentavos(n.total.ICMSTot.vNF), frete = reaisOmieParaCentavos(n.total.ICMSTot.vFrete), desconto = reaisOmieParaCentavos(n.total.ICMSTot.vDesc);
    if (!data || data < periodo.inicio || data > periodo.fim || total === null || frete === null || desconto === null) { invalidas++; continue; }
    if (n.ide.tpNF !== "1" || n.ide.finNFe !== "1" || n.ide.tpAmb === "2" || n.ide.dCan || n.ide.dInut || n.ide.cDeneg === "S") continue;
    if (periodo.vendedor && n.pedido?.nIdVendedor !== periodo.vendedor) continue;
    const parcial = n.pedido?.cDevParcial === "S" || (n.det ?? []).some((item)=>item.itemPedido?.cItemDevolvido === "S" || (item.itemPedido?.nItemQtdDevolvida ?? 0) > 0);
    if (n.pedido?.cDevolvido === "S" && !parcial) continue;
    const devolvido = parcial ? valorDevolvidoCentavos(n.det) : 0;
    const documento = (n.nfDestInt.cnpj_cpf ?? "").replace(/\D/g,"");
    const nota = { id:n.compl.nIdNF, nf:[n.ide.serie,n.ide.nNF].filter(Boolean).join("-"), data, clienteId:n.nfDestInt.nCodCli, cliente:n.nfDestInt.cRazao || `Cliente ${n.nfDestInt.nCodCli}`, totalCentavos:total, freteCentavos:frete, descontoCentavos:desconto, devolvidoCentavos:devolvido ?? 0, liquidoCentavos:total-frete-(devolvido ?? 0), devolucaoParcial:parcial, vendedorId:n.pedido?.nIdVendedor ?? null, pessoaFisica:documento.length === 11, ...(documento.length === 14 ? { cnpj:documento } : {}) };
    const detalheDevolucao = parcial && (n.det ?? []).some((item)=>item.itemPedido?.cItemDevolvido === "S" || (item.itemPedido?.nItemQtdDevolvida ?? 0) > 0);
    if (parcial && devolvido === null) notasParciais.push(nota); else notas.push(nota);
    if (!parcial || detalheDevolucao) notasSku.push(nota);
    const set = compras.get(n.nfDestInt.nCodCli) ?? new Set<string>();
    for (const item of n.det ?? []) {
      if (parcial && !detalheDevolucao) continue;
      if (!item.prod.cProd) { itensSemBase++; continue; }
      const devolvida = item.itemPedido?.nItemQtdDevolvida ?? 0;
      const inteira = item.itemPedido?.cItemDevolvido === "S" && (item.prod.qCom === undefined || devolvida >= item.prod.qCom);
      if (inteira) continue;
      set.add(item.prod.cProd);
      // Demanda: quantidade faturada menos a devolvida; sem quantidade o item é só contado, nunca presumido.
      if (item.prod.qCom === undefined) { itensSemBase++; continue; }
      if (item.prod.qCom > devolvida) itensVendidos.push({ sku: item.prod.cProd, produto: item.prod.xProd, quantidade: item.prod.qCom - devolvida });
    }
    if (!parcial || detalheDevolucao) compras.set(n.nfDestInt.nCodCli, set);
  }
  notas.sort((a,b) => a.data.localeCompare(b.data) || a.nf.localeCompare(b.nf));
  notasParciais.sort((a,b) => a.data.localeCompare(b.data) || a.nf.localeCompare(b.nf));
  return { notas, notasParciais, notasSku, compras, invalidas, itensVendidos, itensSemBase };
}

export type SkuCatalogo = { sku: string; produto: string };
/**
 * Catálogo = SKUs vendidos (em alguma NF de venda) no período, para a empresa toda.
 * O cadastro do Omie mistura matéria-prima, embalagem e itens que não são vendidos;
 * usá-lo inteiro fazia todo cliente "não comprar" farinha, pouch e caixa de papelão.
 * O nome vem do cadastro (ativo ou não) e, se faltar, do próprio código.
 */
export function catalogoVendidoNoPeriodo(compras: Map<number, Set<string>>, cadastro: SkuCatalogo[]): SkuCatalogo[] {
  const nomes = new Map(cadastro.map((p) => [p.sku, p.produto]));
  const vendidos = new Set([...compras.values()].flatMap((s) => [...s]));
  return [...vendidos]
    .map((sku) => ({ sku, produto: nomes.get(sku) ?? sku }))
    .sort((a, b) => a.produto.localeCompare(b.produto, "pt-BR"));
}
export function indicadorSkuClientes(notas: NotaLiquida[], compras: Map<number, Set<string>>, catalogo: SkuCatalogo[]) {
  const mapa = new Map(catalogo.map((p) => [p.sku, p]));
  const clientes = new Map<number, string>(); for (const n of notas) clientes.set(n.clienteId, n.cliente);
  return [...clientes].map(([clienteId, cliente]) => {
    const comprados = new Set([...(compras.get(clienteId) ?? [])].filter((s) => mapa.has(s)));
    return { clienteId, cliente, comprados: comprados.size, totalCatalogo: catalogo.length, naoCompra: catalogo.filter((p) => !comprados.has(p.sku)) };
  }).sort((a,b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
}

const reais = (c: number) => c / 100;
export const csvSeparacao = (linhas: Pick<LinhaSeparacao, "produto" | "sku" | "codigo" | "quantidade" | "pedidos" | "porPedido">[]) => gerarCsv(["Produto","Código","Quantidade","Nº de pedidos","Pedidos (nº: qtd)"], linhas.map((l) => [l.produto,l.codigo || l.sku,l.quantidade,l.pedidos,l.porPedido.map((p) => `${p.pedido}: ${p.quantidade}`).join(" | ")]));
export const csvNotasLiquidas = (linhas: NotaLiquida[]) => gerarCsv(["NF","Data","Cliente","Valor total (R$)","Frete (R$)","Desconto (R$)","Devolvido (R$)","Líquido (R$)"], linhas.map((n) => [n.nf,dataBr(n.data),n.cliente,reais(n.totalCentavos),reais(n.freteCentavos),reais(n.descontoCentavos),reais(n.devolvidoCentavos),reais(n.liquidoCentavos)]));
export const csvSkuClientes = (linhas: ReturnType<typeof indicadorSkuClientes>) => gerarCsv(["Cliente","SKUs distintos comprados","Total do catálogo","SKUs que não compra"], linhas.map((l) => [l.cliente,l.comprados,l.totalCatalogo,l.naoCompra.map((p) => `${p.sku} — ${p.produto}`).join(" | ")]));
