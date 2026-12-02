import { createFileRoute } from "@tanstack/react-router";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoRelatoriosOmiePage } from "@/components/mimo-relatorios-omie-page";
export const Route=createFileRoute("/_authenticated/mimo/relatorios-omie")({pendingComponent:MimoCarregando,head:()=>({meta:[{title:"Relatórios Omie — MiMo"},{name:"robots",content:"noindex, nofollow"}]}),component:Pagina});
function Pagina(){const {mimoAcesso}=Route.useRouteContext();return <MimoRelatoriosOmiePage comCustos={mimoAcesso.autorizado&&["administrador","gestor"].includes(mimoAcesso.papel)} />;}
