import { contaNasVendas } from "./mimo-pedido";

export const CANAIS_VENDA = [
  ["venda_direta", "Venda direta (supermercados e farmácias)"],
  ["venda_indireta", "Venda indireta (distribuidores)"],
  ["tele_vendas", "Tele vendas"],
  ["distribuidor_regional", "Distribuidor Regional"],
  ["ecommerce", "E-commerce"],
  ["mercado_livre", "Mercado Livre"],
  ["tiktok", "Tiktok"],
  ["amazon", "Amazon"],
  /** NF do Omie para CPF sem vendedor: loja virtual, marketplaces ainda não conectados ou venda avulsa. */
  ["pf_omie", "Pessoa física sem vendedor (Omie)"],
  ["sem_canal", "Sem canal"],
] as const;
export type CanalVenda = (typeof CANAIS_VENDA)[number][0];
export const rotuloCanal = Object.fromEntries(CANAIS_VENDA) as Record<CanalVenda, string>;

/**
 * Decisão de 04/12/2026: todo pedido feito no painel (Tira-pedido) é Tele vendas, seja qual for o canal
 * que um pedido antigo tenha gravado. Os demais canais só recebem vendas por integração via API.
 */
export const CANAL_DO_PAINEL = "tele_vendas" satisfies CanalVenda;
/** Canais dos pedidos do painel: Tele vendas e, desde 23/12/2026, a tabela Distribuidor Regional (documento.tabela). */
export const CANAIS_DO_PAINEL: readonly CanalVenda[] = [CANAL_DO_PAINEL, "distribuidor_regional"];
/** Canais que dependem de integração via API, na ordem da tela. */
export const CANAIS_POR_API = CANAIS_VENDA.filter(
  ([canal]) => !CANAIS_DO_PAINEL.includes(canal) && canal !== "sem_canal" && canal !== "pf_omie",
);
/** Canais que já vêm do Omie (NF emitida, pelo vendedor da NF). Os demais seguem sem integração. */
export const CANAIS_VIA_OMIE: readonly CanalVenda[] = ["venda_direta", "venda_indireta"];

/**
 * Canal de cada vendedor do Omie (decisão de 04/12/2026: o Omie não tem campo de canal).
 * tele_vendas = pedidos que já entram pelo painel (não somam de novo); ignorar = vendedor fora destes canais.
 */
export const CANAIS_VENDEDOR_OMIE = [
  ["venda_direta", "Venda direta"],
  ["venda_indireta", "Venda indireta"],
  ["tele_vendas", "Tele vendas (já conta pelo painel)"],
  ["ignorar", "Fora destes canais"],
] as const;
export type CanalVendedorOmie = (typeof CANAIS_VENDEDOR_OMIE)[number][0];
export const ehCanalVendedorOmie = (v: unknown): v is CanalVendedorOmie =>
  CANAIS_VENDEDOR_OMIE.some(([c]) => c === v);

/** NF de venda do Omie já filtrada (emitida, não cancelada, sem devolução total), valores em centavos. */
export type NotaCanalOmie = {
  id: number;
  data: string;
  clienteId: number;
  cliente: string;
  liquidoCentavos: number;
  vendedorId?: number | null;
  /** Destinatário com CPF: sem vendedor, vai para a linha "Pessoa física sem vendedor (Omie)". */
  pessoaFisica?: boolean;
};
export type ResumoForaOmie = { nfs: number; valor: number };
export type VendedorCanalOmie = { codigo: number; nome: string; canal: CanalVendedorOmie | null; nfs: number; valor: number };

/**
 * NFs do Omie por mês (data da NF) e canal do vendedor. Valor = líquido da NF (total − frete − devoluções),
 * o mesmo de Líquido por NF. NF para CPF sem vendedor tem linha própria (pf_omie, decisão de 04/12/2026): mistura
 * loja virtual, marketplaces ainda não conectados e venda avulsa, então pode repetir valor do E-commerce.
 * NF para CNPJ sem vendedor ou de vendedor sem canal entra em "Sem canal";
 * vendedor de Tele vendas e "fora destes canais" não somam (ficam só no resumo).
 */
export function agregarNotasOmiePorCanal(
  notas: NotaCanalOmie[],
  canalDoVendedor: ReadonlyMap<number, CanalVendedorOmie>,
  vendedores: { codigo: number; nome: string }[] = [],
) {
  const meses = new Map<string, VendaCanalMes>();
  const clientes = new Map<string, ClienteVendaCanal>();
  const fora = { teleVendas: { nfs: 0, valor: 0 }, ecommercePessoaFisica: { nfs: 0, valor: 0 }, ignoradas: { nfs: 0, valor: 0 }, semVendedor: { nfs: 0, valor: 0 }, vendedorSemCanal: { nfs: 0, valor: 0 } };
  const porVendedor = new Map<number, { nfs: number; valor: number }>();
  for (const nota of notas) {
    const vendedor = nota.vendedorId ?? null;
    const definido = vendedor === null ? undefined : canalDoVendedor.get(vendedor);
    if (vendedor !== null) {
      const v = porVendedor.get(vendedor) ?? { nfs: 0, valor: 0 };
      v.nfs += 1; v.valor += nota.liquidoCentavos;
      porVendedor.set(vendedor, v);
    }
    const somar = (r: ResumoForaOmie) => { r.nfs += 1; r.valor += nota.liquidoCentavos; };
    if (definido === "tele_vendas") { somar(fora.teleVendas); continue; }
    if (definido === "ignorar") { somar(fora.ignoradas); continue; }
    const pf = vendedor === null && !!nota.pessoaFisica;
    if (pf) somar(fora.ecommercePessoaFisica);
    else if (vendedor === null) somar(fora.semVendedor);
    else if (!definido) somar(fora.vendedorSemCanal);
    const canal: CanalVenda = pf ? "pf_omie" : definido ?? "sem_canal";
    const mes = nota.data.slice(0, 7);
    const chave = `${mes}|${canal}`;
    const atual = meses.get(chave) ?? { mes, canal, pedidos: 0, valor: 0 };
    atual.pedidos += 1; atual.valor += nota.liquidoCentavos;
    meses.set(chave, atual);
    const clienteChave = `${mes}|${canal}|omie:${nota.clienteId}`;
    const cliente = clientes.get(clienteChave) ?? { mes, canal, leadId: null, cliente: nota.cliente || `Cliente ${nota.clienteId}`, pedidos: 0, valor: 0 };
    cliente.pedidos += 1; cliente.valor += nota.liquidoCentavos;
    clientes.set(clienteChave, cliente);
  }
  // Vendedores do cadastro + os que só aparecem nas NFs (inativos, por exemplo).
  const nomes = new Map(vendedores.map((v) => [v.codigo, v.nome]));
  const codigos = new Set([...nomes.keys(), ...porVendedor.keys(), ...canalDoVendedor.keys()]);
  const listaVendedores: VendedorCanalOmie[] = [...codigos].map((codigo) => ({
    codigo,
    nome: nomes.get(codigo) || `Vendedor ${codigo}`,
    canal: canalDoVendedor.get(codigo) ?? null,
    ...(porVendedor.get(codigo) ?? { nfs: 0, valor: 0 }),
  })).sort((a, b) => b.valor - a.valor || a.nome.localeCompare(b.nome, "pt-BR"));
  return {
    meses: [...meses.values()].sort(ordemLinhas),
    clientes: [...clientes.entries()],
    fora,
    vendedores: listaVendedores,
  };
}

const ordemCanal = new Map(CANAIS_VENDA.map(([c], i) => [c, i]));
const ordemLinhas = (a: VendaCanalMes, b: VendaCanalMes) =>
  a.mes.localeCompare(b.mes) || (ordemCanal.get(a.canal) ?? 99) - (ordemCanal.get(b.canal) ?? 99);
/** Junta as linhas do painel e do Omie numa tabela só (mês, depois a ordem dos canais na tela). */
export const juntarLinhasCanal = (...grupos: VendaCanalMes[][]) => grupos.flat().sort(ordemLinhas);

export type VendaCanalEntrada = {
  id: string;
  leadId: string | null;
  cliente: string;
  total: number;
  createdAt: string;
  status: string;
  /** documento.amostra do pedido; amostra não é venda. */
  amostra?: unknown;
  /** documento.tabela do pedido. */
  tabela?: unknown;
};
export type VendaCanalMes = { mes: string; canal: CanalVenda; pedidos: number; valor: number };
export type ClienteVendaCanal = { mes: string; canal: CanalVenda; leadId: string | null; cliente: string; pedidos: number; valor: number };

export const mesBrasilia = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date(iso));

/** Pedidos do painel por mês, em Tele vendas ou Distribuidor Regional; rascunhos, cancelados e amostras ficam de fora. */
export function agregarVendasPorCanal(vendas: VendaCanalEntrada[], inicio: string, fim: string) {
  const meses = new Map<string, VendaCanalMes>();
  const clientes = new Map<string, ClienteVendaCanal>();
  for (const venda of vendas) {
    const mes = mesBrasilia(venda.createdAt);
    if (mes < inicio.slice(0, 7) || mes > fim.slice(0, 7) || ["rascunho", "cancelado"].includes(venda.status)) continue;
    if (!contaNasVendas(venda.amostra)) continue;
    const canal: CanalVenda = venda.tabela === "distribuidor_regional" ? "distribuidor_regional" : CANAL_DO_PAINEL;
    const chave = `${mes}|${canal}`;
    const atual = meses.get(chave) ?? { mes, canal, pedidos: 0, valor: 0 };
    atual.pedidos += 1; atual.valor += venda.total;
    meses.set(chave, atual);
    const clienteChave = `${mes}|${canal}|${venda.leadId ?? `pedido:${venda.id}`}`;
    const cliente = clientes.get(clienteChave) ?? { mes, canal, leadId: venda.leadId, cliente: venda.cliente || "Cliente sem nome", pedidos: 0, valor: 0 };
    cliente.pedidos += 1; cliente.valor += venda.total;
    clientes.set(clienteChave, cliente);
  }
  return { meses: [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes) || a.canal.localeCompare(b.canal)), clientes: [...clientes.entries()] };
}
