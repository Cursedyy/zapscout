import { z } from "zod";
import type { ConfigOmie } from "./mimo-omie.server";
import { chamarOmie, fetchOmie, SemRegistros } from "./mimo-inadimplencia.server";
import { consolidarItensSeparacao, indicadorSkuClientes, normalizarNotasRelatorios, type PeriodoOmie, type SkuCatalogo } from "./mimo-relatorios-omie";

const paginaPedidos = z.object({ total_de_paginas: z.number().int().nonnegative(), pedido_venda_produto: z.array(z.unknown()).nullish() });
const paginaNotas = z.object({ total_de_paginas: z.number().int().nonnegative(), nfCadastro: z.array(z.unknown()).nullish() });
const paginaProdutos = z.object({ total_de_paginas: z.number().int().nonnegative(), produto_servico_resumido: z.array(z.object({ codigo: z.union([z.string(),z.number()]).transform(String), descricao:z.string(), inativo:z.string().optional() })).nullish() });
const paginaVendedores = z.object({ total_de_paginas:z.number().int().nonnegative(), cadastro:z.array(z.object({ codigo:z.number().int().positive(), nome:z.string(), inativo:z.string().optional() })).nullish() });
const etapaSchema = z.object({ cCodigo:z.string(), cDescricao:z.string(), cInativo:z.string().optional() });
const etapasSchema = z.object({ total_de_paginas:z.number().int().nonnegative(), cadastros: z.array(z.object({ etapas:z.array(etapaSchema).nullish() })).nullish() });
const br = (iso:string) => iso.split("-").reverse().join("/");

async function paginar(cfg:ConfigOmie, endpoint: Parameters<typeof chamarOmie>[1], call: Parameters<typeof chamarOmie>[2], campo:string, param:object, schema:z.ZodTypeAny, fetcher:typeof fetch, registrosPorPagina=100) {
  const out:unknown[]=[]; let total=1;
  for(let pagina=1; pagina<=total; pagina++) {
    let bruto; try { bruto=await chamarOmie(cfg,endpoint,call,{...param,pagina,registros_por_pagina:registrosPorPagina},fetcher); } catch(e) { if(e instanceof SemRegistros && pagina===1) return []; throw e; }
    const r=schema.parse(bruto) as {total_de_paginas:number; [k:string]:unknown}; total=r.total_de_paginas;
    if(total*registrosPorPagina>5000) throw Error("A consulta excede 5.000 registros. Reduza o período.");
    out.push(...(((r[campo] as unknown[]) ?? [])));
  } return out;
}

export async function consultarSeparacaoOmie(cfg:ConfigOmie, deps:{fetcher?:typeof fetch}={}) {
  const fetcher=deps.fetcher ?? fetchOmie;
  const grupos=await paginar(cfg,"produtos/etapafat/","ListarEtapasFaturamento","cadastros",{},etapasSchema,fetcher,50);
  const etapas=(grupos as NonNullable<z.infer<typeof etapasSchema>["cadastros"]>).flatMap((c)=>c.etapas ?? []);
  const etapa=etapas.find((e)=>e.cInativo!=="S" && e.cDescricao.trim().toLocaleLowerCase("pt-BR")==="separar estoque");
  if(!etapa) throw Error('A etapa ativa "separar estoque" não foi encontrada no Omie. Nenhum código foi presumido.');
  const pedidos=await paginar(cfg,"produtos/pedido/","ListarPedidos","pedido_venda_produto",{apenas_importado_api:"N"},paginaPedidos,fetcher);
  return { etapa:etapa.cDescricao, ...consolidarItensSeparacao(pedidos,etapa.cCodigo) };
}

async function listarNotas(cfg:ConfigOmie, periodo:PeriodoOmie, fetcher:typeof fetch) {
  return paginar(cfg,"produtos/nfconsultar/","ListarNF","nfCadastro",{apenas_importado_api:"N",dEmiInicial:br(periodo.inicio),dEmiFinal:br(periodo.fim),tpNF:"1",cApenasResumo:"N",cDetalhesPedido:"S"},paginaNotas,fetcher);
}
export async function consultarNotasLiquidasOmie(cfg:ConfigOmie, periodo:PeriodoOmie, deps:{fetcher?:typeof fetch}={}) {
  const {notas,notasParciais,invalidas}=normalizarNotasRelatorios(await listarNotas(cfg,periodo,deps.fetcher??fetchOmie),periodo);
  const totais=notas.reduce((a,n)=>({totalCentavos:a.totalCentavos+n.totalCentavos,freteCentavos:a.freteCentavos+n.freteCentavos,descontoCentavos:a.descontoCentavos+n.descontoCentavos,devolvidoCentavos:a.devolvidoCentavos+n.devolvidoCentavos,liquidoCentavos:a.liquidoCentavos+n.liquidoCentavos}),{totalCentavos:0,freteCentavos:0,descontoCentavos:0,devolvidoCentavos:0,liquidoCentavos:0});
  return {linhas:notas,parciais:notasParciais,totais,invalidas,limite:"O Omie expõe desconto fiscal (vDesc), mas não um campo separado de abatimento financeiro; nenhum abatimento é estimado."};
}
export async function consultarSkuClientesOmie(cfg:ConfigOmie, periodo:PeriodoOmie, deps:{fetcher?:typeof fetch}={}) {
  const fetcher=deps.fetcher??fetchOmie;
  const [brutas,produtosRaw,vendedoresRaw]=await Promise.all([
    listarNotas(cfg,periodo,fetcher),
    paginar(cfg,"geral/produtos/","ListarProdutosResumido","produto_servico_resumido",{apenas_importado_api:"N",filtrar_apenas_omiepdv:"N"},paginaProdutos,fetcher),
    paginar(cfg,"geral/vendedores/","ListarVendedores","cadastro",{apenas_importado_api:"N"},paginaVendedores,fetcher),
  ]);
  const {notasSku,notasParciais,compras,invalidas}=normalizarNotasRelatorios(brutas,periodo);
  const catalogo:SkuCatalogo[]=(produtosRaw as NonNullable<z.infer<typeof paginaProdutos>["produto_servico_resumido"]>).filter((p)=>p.inativo!=="S" && p.codigo).map((p)=>({sku:p.codigo,produto:p.descricao}));
  const vendedores=(vendedoresRaw as NonNullable<z.infer<typeof paginaVendedores>["cadastro"]>).filter((v)=>v.inativo!=="S").map(({codigo,nome})=>({codigo,nome}));
  const parciaisSemDetalhe=notasParciais.filter((n)=>!notasSku.some((s)=>s.id===n.id)).length;
  return {linhas:indicadorSkuClientes(notasSku,compras,catalogo),catalogo:catalogo.length,vendedores,invalidas,parciaisSemDetalhe};
}
