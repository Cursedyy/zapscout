import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { periodoOmieSchema } from "./mimo-relatorios-omie";

export type RespostaRelatorioOmie<T>={disponivel:false;mensagem:string}|{disponivel:true;resultado:T};
async function consultar<T>(operacao:()=>Promise<T>):Promise<RespostaRelatorioOmie<T>>{try{return {disponivel:true,resultado:await operacao()};}catch(erro){const {AcessoOmieError,LimiteOmieError}=await import("./mimo-inadimplencia.server");if(erro instanceof AcessoOmieError||erro instanceof LimiteOmieError)return {disponivel:false,mensagem:erro.message};console.error("[mimo-relatorios-omie] Consulta recusada");return {disponivel:false,mensagem:"Não foi possível consultar o Omie. Tente novamente em instantes."};}}

async function contexto(context:{supabase:any;userId:string}) {
  const { exigirMimo }=await import("./mimo-leads.server"); const acesso=await exigirMimo(context.supabase,context.userId);
  if(acesso.papel!=="administrador"&&acesso.papel!=="gestor") throw Error("Acesso exclusivo à administração e gestão.");
  const {configOmie}=await import("./mimo-omie.server"); const cfg=configOmie();
  if(!cfg||cfg.empresaId!==acesso.empresaId) throw Error("Integração Omie indisponível para esta empresa.");
  return cfg;
}
export const relatorioSeparacaoOmie=createServerFn({method:"GET"}).middleware([requireSupabaseAuth]).handler(async({context})=>{
  const cfg=await contexto(context); const {consultarSeparacaoOmie}=await import("./mimo-relatorios-omie.server"); return consultar(()=>consultarSeparacaoOmie(cfg));
});
export const relatorioNotasLiquidasOmie=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(periodoOmieSchema.omit({vendedor:true})).handler(async({context,data})=>{
  const cfg=await contexto(context); const {consultarNotasLiquidasOmie}=await import("./mimo-relatorios-omie.server"); return consultar(()=>consultarNotasLiquidasOmie(cfg,data));
});
export const relatorioSkuClientesOmie=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(periodoOmieSchema).handler(async({context,data})=>{
  const cfg=await contexto(context); const {consultarSkuClientesOmie}=await import("./mimo-relatorios-omie.server"); return consultar(()=>consultarSkuClientesOmie(cfg,data));
});
