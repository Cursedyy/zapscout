import { z } from "zod";
import type { ConfigOmie } from "./mimo-omie.server";
import { chamarOmie, fetchOmie, pausar, SemRegistros } from "./mimo-inadimplencia.server";
import { agregarItensVendidos, periodoDoMesDemanda, type DemandaMes } from "./mimo-demanda";
import { agregarPorCnpj, type FaturamentoMes } from "./mimo-faturamento-rede";
import { hojeMimo } from "./mimo-periodo";
import { catalogoVendidoNoPeriodo, consolidarItensSeparacao, indicadorSkuClientes, normalizarNotasRelatorios, type PeriodoOmie, type SkuCatalogo } from "./mimo-relatorios-omie";

const paginaPedidos = z.object({ total_de_paginas: z.number().int().nonnegative(), pedido_venda_produto: z.array(z.unknown()).nullish() });
const paginaNotas = z.object({ total_de_paginas: z.number().int().nonnegative(), nfCadastro: z.array(z.unknown()).nullish() });
const paginaProdutos = z.object({ total_de_paginas: z.number().int().nonnegative(), produto_servico_resumido: z.array(z.object({ codigo: z.union([z.string(),z.number()]).transform(String), descricao:z.string(), inativo:z.string().optional() })).nullish() });
const paginaVendedores = z.object({ total_de_paginas:z.number().int().nonnegative(), cadastro:z.array(z.object({ codigo:z.number().int().positive(), nome:z.string(), inativo:z.string().optional() })).nullish() });
const etapaSchema = z.object({ cCodigo:z.string(), cDescricao:z.string(), cInativo:z.string().optional() });
const etapasSchema = z.object({ total_de_paginas:z.number().int().nonnegative(), cadastros: z.array(z.object({ etapas:z.array(etapaSchema).nullish() })).nullish() });
const br = (iso:string) => iso.split("-").reverse().join("/");

/** Limites para a consulta caber no tempo de uma requisição do servidor e no consumo do Omie. */
export const LIMITES_RELATORIOS_OMIE = {
  /** Pausa entre páginas sequenciais, como na inadimplência. */
  pausaMs: 400,
  /** Páginas por listagem; acima disso a tela pede um período menor. */
  maxPaginas: 20,
  /** Tempo total da consulta; acima disso a tela pede um período menor em vez de travar. */
  orcamentoMs: 45_000,
};

type DepsRelatorio = { fetcher?: typeof fetch; esperar?: (ms: number) => Promise<void>; relogio?: () => number };
type Ctx = { cfg: ConfigOmie; fetcher: typeof fetch; esperar: (ms: number) => Promise<void>; relogio: () => number; inicio: number };
function ctx(cfg: ConfigOmie, deps: DepsRelatorio): Ctx {
  const relogio = deps.relogio ?? Date.now;
  return { cfg, fetcher: deps.fetcher ?? fetchOmie, esperar: deps.esperar ?? pausar, relogio, inicio: relogio() };
}
const DEMOROU = "O Omie demorou demais para responder esta consulta. Reduza o período e tente novamente.";

async function paginar(c: Ctx, endpoint: Parameters<typeof chamarOmie>[1], call: Parameters<typeof chamarOmie>[2], campo: string, param: object, schema: z.ZodTypeAny, registrosPorPagina = 100) {
  const out: unknown[] = []; let total = 1;
  for (let pagina = 1; pagina <= total; pagina++) {
    if (c.relogio() - c.inicio > LIMITES_RELATORIOS_OMIE.orcamentoMs) throw Error(DEMOROU);
    if (pagina > 1) await c.esperar(LIMITES_RELATORIOS_OMIE.pausaMs);
    let bruto; try { bruto = await chamarOmie(c.cfg, endpoint, call, { ...param, pagina, registros_por_pagina: registrosPorPagina }, c.fetcher); } catch (e) { if (e instanceof SemRegistros && pagina === 1) return []; throw e; }
    const r = schema.parse(bruto) as { total_de_paginas: number; [k: string]: unknown }; total = r.total_de_paginas;
    if (total > LIMITES_RELATORIOS_OMIE.maxPaginas) throw Error(`A consulta tem mais de ${(LIMITES_RELATORIOS_OMIE.maxPaginas * registrosPorPagina).toLocaleString("pt-BR")} registros no Omie. Reduza o período.`);
    out.push(...(((r[campo] as unknown[]) ?? [])));
  } return out;
}

export async function consultarSeparacaoOmie(cfg: ConfigOmie, deps: DepsRelatorio = {}) {
  const c = ctx(cfg, deps);
  const grupos = await paginar(c, "produtos/etapafat/", "ListarEtapasFaturamento", "cadastros", {}, etapasSchema, 50);
  const etapas = (grupos as NonNullable<z.infer<typeof etapasSchema>["cadastros"]>).flatMap((g) => g.etapas ?? []);
  const etapa = etapas.find((e) => e.cInativo !== "S" && e.cDescricao.trim().toLocaleLowerCase("pt-BR") === "separar estoque");
  if (!etapa) throw Error('A etapa ativa "separar estoque" não foi encontrada no Omie. Nenhum código foi presumido.');
  // Só os pedidos dessa etapa: listar o histórico inteiro estourava o tempo da requisição.
  const pedidos = await paginar(c, "produtos/pedido/", "ListarPedidos", "pedido_venda_produto", { apenas_importado_api: "N", etapa: etapa.cCodigo }, paginaPedidos);
  return { etapa: etapa.cDescricao, ...consolidarItensSeparacao(pedidos, etapa.cCodigo) };
}

async function listarNotas(c: Ctx, periodo: PeriodoOmie) {
  return paginar(c, "produtos/nfconsultar/", "ListarNF", "nfCadastro", { apenas_importado_api: "N", dEmiInicial: br(periodo.inicio), dEmiFinal: br(periodo.fim), tpNF: "1", cApenasResumo: "N", cDetalhesPedido: "S" }, paginaNotas);
}

export async function consultarNotasLiquidasOmie(cfg:ConfigOmie, periodo:PeriodoOmie, deps:DepsRelatorio={}) {
  const {notas,notasParciais,invalidas}=normalizarNotasRelatorios(await listarNotas(ctx(cfg,deps),periodo),periodo);
  const totais=notas.reduce((a,n)=>({totalCentavos:a.totalCentavos+n.totalCentavos,freteCentavos:a.freteCentavos+n.freteCentavos,descontoCentavos:a.descontoCentavos+n.descontoCentavos,devolvidoCentavos:a.devolvidoCentavos+n.devolvidoCentavos,liquidoCentavos:a.liquidoCentavos+n.liquidoCentavos}),{totalCentavos:0,freteCentavos:0,descontoCentavos:0,devolvidoCentavos:0,liquidoCentavos:0});
  return {linhas:notas,parciais:notasParciais,totais,invalidas,limite:"Líquido = total da NF (vNF) − frete − devoluções. O desconto fiscal (vDesc) já vem abatido do total da NF e aparece só como informação; o Omie não expõe abatimento financeiro separado e nenhum é estimado."};
}
/**
 * Vendas por canal: NFs de venda do período (mesmos filtros de Líquido por NF) com o vendedor de cada uma,
 * mais o cadastro de vendedores para a tela de classificação. NF com devolução parcial sem valor no Omie
 * fica de fora e é só contada.
 */
export async function consultarNotasCanaisOmie(cfg:ConfigOmie, periodo:PeriodoOmie, deps:DepsRelatorio={}) {
  const c=ctx(cfg,deps);
  const brutas=await listarNotas(c,periodo);
  await c.esperar(LIMITES_RELATORIOS_OMIE.pausaMs);
  const vendedoresRaw=await paginar(c,"geral/vendedores/","ListarVendedores","cadastro",{apenas_importado_api:"N"},paginaVendedores);
  const {notas,notasParciais,invalidas}=normalizarNotasRelatorios(brutas,periodo);
  const vendedores=(vendedoresRaw as NonNullable<z.infer<typeof paginaVendedores>["cadastro"]>).filter((v)=>v.inativo!=="S").map(({codigo,nome})=>({codigo,nome}));
  return {notas,parciaisSemValor:notasParciais.length,invalidas,vendedores};
}
/**
 * Demanda de UM mês: itens das NF-e de venda válidas (mesmos filtros do SKU por cliente), somados
 * por código do Omie. Um mês por requisição, dirigido pelo navegador: 13 meses numa chamada só
 * estouram o tempo da hospedagem. Devolve só código, descrição e quantidade (sem cliente, NF ou valor).
 */
export async function consultarDemandaMesOmie(cfg:ConfigOmie, mes:string, deps:DepsRelatorio&{hoje?:string}={}):Promise<DemandaMes> {
  const periodo=periodoDoMesDemanda(mes,deps.hoje??hojeMimo());
  if(!periodo) throw Error("Mês fora da janela da demanda (mês vigente e 12 meses fechados).");
  const {inicio,fim,fechado}=periodo;
  const {notasSku,notasParciais,itensVendidos,itensSemBase,invalidas}=normalizarNotasRelatorios(await listarNotas(ctx(cfg,deps),{inicio,fim}),{inicio,fim});
  const parciaisSemDetalhe=notasParciais.filter((n)=>!notasSku.some((s)=>s.id===n.id)).length;
  return {mes,inicio,fim,fechado,notas:notasSku.length,itens:agregarItensVendidos(itensVendidos),invalidas,parciaisSemDetalhe,itensSemBase,geradoEm:new Date().toISOString()};
}
/** Faturamento por rede (Carteira): valor líquido das NF-e de UM mês, somado por CNPJ. Um mês por requisição. */
export async function consultarFaturamentoCnpjMesOmie(cfg:ConfigOmie, mes:string, deps:DepsRelatorio&{hoje?:string}={}):Promise<FaturamentoMes> {
  const periodo=periodoDoMesDemanda(mes,deps.hoje??hojeMimo());
  if(!periodo) throw Error("Escolha o mês vigente ou um dos 12 meses anteriores.");
  const {inicio,fim,fechado}=periodo;
  const {notas,notasParciais,invalidas}=normalizarNotasRelatorios(await listarNotas(ctx(cfg,deps),{inicio,fim}),{inicio,fim});
  return {mes,fechado,vendas:agregarPorCnpj(notas),parciaisSemValor:agregarPorCnpj(notasParciais),invalidas};
}
export async function consultarSkuClientesOmie(cfg:ConfigOmie, periodo:PeriodoOmie, deps:DepsRelatorio={}) {
  const c=ctx(cfg,deps);
  // Em sequência, com pausa: três listagens em paralelo concorriam pelo limite de consumo do Omie.
  const brutas=await listarNotas(c,periodo);
  await c.esperar(LIMITES_RELATORIOS_OMIE.pausaMs);
  const produtosRaw=await paginar(c,"geral/produtos/","ListarProdutosResumido","produto_servico_resumido",{apenas_importado_api:"N",filtrar_apenas_omiepdv:"N"},paginaProdutos);
  await c.esperar(LIMITES_RELATORIOS_OMIE.pausaMs);
  const vendedoresRaw=await paginar(c,"geral/vendedores/","ListarVendedores","cadastro",{apenas_importado_api:"N"},paginaVendedores);
  const {notasSku,notasParciais,compras,invalidas}=normalizarNotasRelatorios(brutas,periodo);
  const cadastro:SkuCatalogo[]=(produtosRaw as NonNullable<z.infer<typeof paginaProdutos>["produto_servico_resumido"]>).filter((p)=>p.codigo).map((p)=>({sku:p.codigo,produto:p.descricao}));
  // O catálogo é o que a empresa toda vendeu no período, mesmo com filtro de vendedor.
  const catalogo=catalogoVendidoNoPeriodo(normalizarNotasRelatorios(brutas,{inicio:periodo.inicio,fim:periodo.fim}).compras,cadastro);
  const vendedores=(vendedoresRaw as NonNullable<z.infer<typeof paginaVendedores>["cadastro"]>).filter((v)=>v.inativo!=="S").map(({codigo,nome})=>({codigo,nome}));
  const parciaisSemDetalhe=notasParciais.filter((n)=>!notasSku.some((s)=>s.id===n.id)).length;
  return {linhas:indicadorSkuClientes(notasSku,compras,catalogo),catalogo:catalogo.length,vendedores,invalidas,parciaisSemDetalhe};
}
