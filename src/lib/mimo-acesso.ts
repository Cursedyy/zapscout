import { PAGINAS_CANAIS_DASHBOARD } from "./mimo-dashboard-canais";
export const MIMO_SLUG = "mimo";
export const PAPEIS_MIMO = ["administrador", "gestor", "vendedor", "marketing", "lider_marketing", "administrativo"] as const;
/**
 * Líder de marketing tem o acesso do Gestor: desde a migração 0075 o banco grava a pessoa como 'gestor'
 * com cargo_rotulo 'lider_marketing', e o cargo só muda o nome exibido. O valor 'lider_marketing' em
 * papel só existe antes dessa migração; até lá ele segue com o escopo do Marketing.
 */
export const ehMarketing = (papel: string) => papel === "marketing" || papel === "lider_marketing";
export type PapelMimo = (typeof PAPEIS_MIMO)[number];

export type AcessoMimo =
  | { autorizado: true; empresa: string; nome: string; papel: PapelMimo; cargo: string }
  | { autorizado: false };

type Empresa = { id: string; nome: string; ativa: boolean } | null;
type Membro = { papel: string; ativo: boolean; cargo_rotulo?: string | null } | null;

export function resolverAcessoMimo(empresa: Empresa, membro: Membro, nome: string): AcessoMimo {
  if (!empresa?.ativa || !membro?.ativo || !PAPEIS_MIMO.includes(membro.papel as PapelMimo)) {
    return { autorizado: false };
  }
  const papel = membro.papel as PapelMimo;
  return { autorizado: true, empresa: empresa.nome, nome, papel, cargo: rotuloCargo(papel, membro.cargo_rotulo) };
}
/** Nome do cargo exibido: o Líder de marketing tem papel 'gestor' no banco. */
export const rotuloCargo = (papel: PapelMimo, cargoRotulo?: string | null) =>
  papel === "gestor" && cargoRotulo === "lider_marketing" ? ROTULO_PAPEL.lider_marketing : ROTULO_PAPEL[papel];

export const ROTULO_PAPEL: Record<PapelMimo, string> = {
  administrador: "Administrador",
  gestor: "Gestor",
  vendedor: "Vendedor",
  marketing: "Marketing",
  lider_marketing: "Líder de marketing",
  administrativo: "Administrativo",
};

// Páginas do painel por cargo. O servidor e o banco repetem cada regra; isto só organiza o menu.
export const PAGINAS_POR_PAPEL: Record<PapelMimo, readonly string[]> = {
  administrador: ["/mimo", "/mimo/agente", "/mimo/arvore-comercial", "/mimo/automacoes", "/mimo/leads", "/mimo/carteira", "/mimo/tira-pedido", "/mimo/campanhas", "/mimo/meta-ads", "/mimo/relatorios", "/mimo/vendas-por-canal", "/mimo/relatorios-omie", "/mimo/perdas", "/mimo/equipe", "/mimo/whatsapp"],
  gestor: ["/mimo", "/mimo/agente", "/mimo/arvore-comercial", "/mimo/automacoes", "/mimo/leads", "/mimo/carteira", "/mimo/tira-pedido", "/mimo/campanhas", "/mimo/meta-ads", "/mimo/relatorios", "/mimo/vendas-por-canal", "/mimo/relatorios-omie", "/mimo/perdas", "/mimo/equipe"],
  vendedor: ["/mimo", "/mimo/representantes", "/mimo/leads", "/mimo/carteira", "/mimo/tira-pedido", "/mimo/campanhas", "/mimo/meta-ads", "/mimo/perdas", "/mimo/whatsapp"],
  marketing: ["/mimo", "/mimo/campanhas", "/mimo/meta-ads", "/mimo/relatorios"],
  lider_marketing: ["/mimo", "/mimo/campanhas", "/mimo/meta-ads", "/mimo/relatorios"],
  administrativo: ["/mimo", "/mimo/tira-pedido"],
};
for (const papel of ["administrador", "gestor", "marketing", "lider_marketing"] as const) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/influenciadores", "/mimo/representantes", "/mimo/campanha-desenhos", "/mimo/catalogo", "/mimo/criativos"];
}
for (const papel of PAPEIS_MIMO) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/feedbacks"];
}
for (const papel of ["administrador", "gestor"] as const) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/omie", "/mimo/inadimplencia", "/mimo/produtos"];
}
// Representantes comerciais externos: comissão e faturamento só para a gestão.
for (const papel of ["administrador", "gestor"] as const) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/representantes-comerciais"];
}
for (const papel of ["administrador", "gestor", "vendedor", "administrativo"] as const) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/pedidos", "/mimo/rastreamento"];
}
// Financeiro: o Administrativo consulta contas a receber e os relatórios do Omie (sem custos nem margens).
PAGINAS_POR_PAPEL.administrativo = [...PAGINAS_POR_PAPEL.administrativo, "/mimo/relatorios-omie", "/mimo/inadimplencia"];
// Inteligência de mercado usa só dados públicos (IBGE e Google Shopping); administrativo não precisa dela.
for (const papel of ["administrador", "gestor", "vendedor", "marketing", "lider_marketing"] as const) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/mercado"];
}
// Condições comerciais (política de crédito e pagamento): quem vende, aprova ou fatura pedidos.
for (const papel of ["administrador", "gestor", "vendedor", "administrativo"] as const) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/condicoes-comerciais"];
}
// Dashboard: Tráfego pago para quem vê o painel geral; DRE só para Gestor e Líder de marketing (papel gestor; pedido de 07/12/2026).
for (const papel of ["administrador", "gestor", "marketing", "lider_marketing"] as const) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/trafego-pago"];
}
for (const papel of ["gestor"] as const) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/dre"];
}
// Dashboard por canal (Site, Mercado Livre, TikTok, Amazon): vendas da empresa inteira, só para a gestão.
for (const papel of ["administrador", "gestor"] as const) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], ...PAGINAS_CANAIS_DASHBOARD];
}
// Mapa do cérebro do agente: todos os cargos veem (pedido de 10/12/2026); só a gestão atualiza.
for (const papel of PAPEIS_MIMO) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/mapa-cerebro"];
}
export const atualizaMapaCerebro = (papel: string) => ["administrador", "gestor"].includes(papel);
export const podeAbrirPagina = (papel: PapelMimo, caminho: string) => PAGINAS_POR_PAPEL[papel].includes(caminho);
/** Dashboard e relatórios gerais (marketing recebe sem nomes de clientes). */
export const vePainelGeral = (papel: string) => ["administrador", "gestor"].includes(papel) || ehMarketing(papel);
export const podeImportarMeta = (papel: string) => ["administrador", "gestor"].includes(papel) || ehMarketing(papel);
/** Contas a receber e relatórios de faturamento do Omie: gestão e Administrativo. Custos e margens seguem só com a gestão. */
export const veFinanceiroOmie = (papel: string) => ["administrador", "gestor", "administrativo"].includes(papel);
/** Histórico de análise de crédito: vendedor também consulta e anexa (migração 0077). */
export const PAPEIS_ANALISE_CREDITO = ["administrador", "gestor", "administrativo", "vendedor"] as const;
export const veAnaliseCredito = (papel: string) => (PAPEIS_ANALISE_CREDITO as readonly string[]).includes(papel);
/** Só quem decide crédito registra decisão, limite ou anulação; a análise do vendedor nasce aguardando decisão. */
export const decideAnaliseCredito = (papel: string) => ["administrador", "gestor", "administrativo"].includes(papel);
for (const papel of PAPEIS_ANALISE_CREDITO) {
  PAGINAS_POR_PAPEL[papel] = [...PAGINAS_POR_PAPEL[papel], "/mimo/analise-credito"];
}
