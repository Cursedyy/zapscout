import { createServerFn } from "@tanstack/react-start";
import { dataEstoqueSchema } from "./mimo-estoque";
import { categoriasDoCatalogo, mesDemandaSchema } from "./mimo-demanda";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { periodoOmieSchema, periodoOmieSemVendedorSchema } from "./mimo-relatorios-omie";

/** Mostra à gestão o motivo real: as mensagens são do próprio painel ou o faultstring do Omie, sem credenciais. */
export function mensagemFalhaRelatorioOmie(erro:unknown){
  if(erro instanceof Error&&erro.name==="ZodError") return "O Omie respondeu num formato inesperado. Nenhum valor foi calculado.";
  if(erro instanceof Error&&erro.message) return erro.message.slice(0,300);
  return "Não foi possível consultar o Omie. Tente novamente em instantes.";
}
export type RespostaRelatorioOmie<T>={disponivel:false;mensagem:string}|{disponivel:true;resultado:T};
async function consultar<T>(operacao:()=>Promise<T>):Promise<RespostaRelatorioOmie<T>>{try{return {disponivel:true,resultado:await operacao()};}catch(erro){const {AcessoOmieError,LimiteOmieError}=await import("./mimo-inadimplencia.server");if(erro instanceof AcessoOmieError||erro instanceof LimiteOmieError)return {disponivel:false,mensagem:erro.message};console.error("[mimo-relatorios-omie] Consulta recusada");return {disponivel:false,mensagem:mensagemFalhaRelatorioOmie(erro)};}}

/** Faturamento e separação: gestão e Administrativo. Com custos (estoque valorizado): só gestão. */
async function contexto(context:{supabase:any;userId:string},comCustos=false) {
  const { exigirMimo }=await import("./mimo-leads.server"); const acesso=await exigirMimo(context.supabase,context.userId);
  const {veFinanceiroOmie}=await import("./mimo-acesso");
  if(comCustos?acesso.papel!=="administrador"&&acesso.papel!=="gestor":!veFinanceiroOmie(acesso.papel)) throw Error(comCustos?"Acesso exclusivo à administração e gestão.":"Acesso exclusivo à administração, gestão e administrativo.");
  const {configOmie}=await import("./mimo-omie.server"); const cfg=configOmie();
  if(!cfg||cfg.empresaId!==acesso.empresaId) throw Error("Integração Omie indisponível para esta empresa.");
  return cfg;
}
/** Linhas Venda Direta da Árvore Comercial (custo e preço por unidade). Sem base válida, lista vazia. */
async function referenciaVendaDireta(context:{supabase:any;userId:string}){
  const { exigirMimo }=await import("./mimo-leads.server"); const acesso=await exigirMimo(context.supabase,context.userId);
  const r=await context.supabase.from("mimo_pricing_documentos").select("dados").eq("empresa_id",acesso.empresaId).eq("tipo","base").maybeSingle();
  if(r.error) throw Error("Não foi possível carregar a Árvore Comercial.");
  const {arvoreSchema,ehArvore}=await import("./mimo-arvore"); const base=r.data&&ehArvore(r.data.dados)?arvoreSchema.safeParse(r.data.dados):null;
  return base?.success?base.data.linhas.filter((l)=>l.canal==="Venda Direta").map(({codigo,produto,custo,preco})=>({codigo,produto,custo,preco})):[];
}
export const relatorioEstoqueOmie=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(dataEstoqueSchema).handler(async({context,data})=>{
  const cfg=await contexto(context,true); const referencia=await referenciaVendaDireta(context); const {consultarEstoqueOmie}=await import("./mimo-estoque.server"); return consultar(()=>consultarEstoqueOmie(cfg,data.data,referencia));
});
/** Demanda: um mês de NF-e por requisição (o navegador dirige os lotes). Mesmo papel da aba de estoque. */
export const relatorioDemandaMesOmie=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(mesDemandaSchema).handler(async({context,data})=>{
  const cfg=await contexto(context,true); const {consultarDemandaMesOmie}=await import("./mimo-relatorios-omie.server"); return consultar(()=>consultarDemandaMesOmie(cfg,data.mes));
});
/** Faturamento por rede da Carteira: um mês de NF-e por requisição, somado por CNPJ. Só administração e gestão. */
export const faturamentoCnpjMesOmie=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(mesDemandaSchema).handler(async({context,data})=>{
  const cfg=await contexto(context,true); const {consultarFaturamentoCnpjMesOmie}=await import("./mimo-relatorios-omie.server"); return consultar(()=>consultarFaturamentoCnpjMesOmie(cfg,data.mes));
});
/** Custo e preço atuais da Venda Direta para valorizar a demanda. Não consulta o Omie. */
export const referenciaDemandaOmie=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  await contexto(context,true); return referenciaVendaDireta(context);
});
/** Categoria por código no catálogo do Tira-pedido (o mesmo que o Tira-pedido mostra): uma leitura do Supabase. Não consulta o Omie. */
export const categoriasDemandaOmie=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const cfg=await contexto(context,true); const {tiraClient}=await import("./mimo-pedido-db");
  const r=await tiraClient(context.supabase).from("mimo_tira_config_segura").select("catalogo").eq("empresa_id",cfg.empresaId).maybeSingle();
  const ausente=r.error?.code==="PGRST205"||r.error?.code==="42P01";
  if(r.error&&!ausente) throw Error("Não foi possível carregar o catálogo do Tira-pedido.");
  const {CATALOGO}=await import("./mimo-pedido"); return categoriasDoCatalogo(r.data?r.data.catalogo:CATALOGO);
});
export const relatorioSeparacaoOmie=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const cfg=await contexto(context); const {consultarSeparacaoOmie}=await import("./mimo-relatorios-omie.server"); return consultar(()=>consultarSeparacaoOmie(cfg));
});
export const relatorioNotasLiquidasOmie=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(periodoOmieSemVendedorSchema).handler(async({context,data})=>{
  const cfg=await contexto(context); const {consultarNotasLiquidasOmie}=await import("./mimo-relatorios-omie.server"); return consultar(()=>consultarNotasLiquidasOmie(cfg,data));
});
export const relatorioSkuClientesOmie=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(periodoOmieSchema).handler(async({context,data})=>{
  const cfg=await contexto(context); const {consultarSkuClientesOmie}=await import("./mimo-relatorios-omie.server"); return consultar(()=>consultarSkuClientesOmie(cfg,data));
});
