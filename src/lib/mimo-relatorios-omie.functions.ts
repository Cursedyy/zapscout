import { createServerFn } from "@tanstack/react-start";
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
export const relatorioNotasLiquidasOmie=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(periodoOmieSemVendedorSchema).handler(async({context,data})=>{
  const cfg=await contexto(context); const {consultarNotasLiquidasOmie}=await import("./mimo-relatorios-omie.server"); return consultar(()=>consultarNotasLiquidasOmie(cfg,data));
});
export const relatorioSkuClientesOmie=createServerFn({method:"POST"}).middleware([requireSupabaseAuth]).inputValidator(periodoOmieSchema).handler(async({context,data})=>{
  const cfg=await contexto(context); const {consultarSkuClientesOmie}=await import("./mimo-relatorios-omie.server"); return consultar(()=>consultarSkuClientesOmie(cfg,data));
});
