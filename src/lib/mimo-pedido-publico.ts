import { z } from "zod";
import { documentoAnaliseSchema } from "./mimo-credito-historico";
import { LIMITES_FATURAMENTO } from "./mimo-pedido";

/** Regras e contas da página pública em que o próprio lead monta o pedido (sem acesso a custos). */
/** Pedido mínimo do link público, em centavos. Era R$ 1.500,00; baixado para R$ 500,00 no feedback de 17/12/2026. */
export const PEDIDO_MINIMO_LINK = 50000;
export const QTD_MAXIMA_LINK = 1000;

export type ItemCatalogoLink = {
  codigo: string;
  nome: string;
  unidade: string;
  preco: number;
  categoria: string;
};
export type Quantidades = Record<string, number>;

/** Dados que o cliente preenche no link para o pedido sair: nota fiscal, entrega e forma de pagamento. */
export const dadosClienteLinkSchema = z.object({
  razaoSocial: z
    .string()
    .trim()
    .min(3, "Informe a razão social (ou o nome completo).")
    .max(LIMITES_FATURAMENTO.razaoSocial),
  cnpj: documentoAnaliseSchema,
  inscricaoEstadual: z
    .string()
    .trim()
    .min(1, 'Informe a inscrição estadual ou escreva "isento".')
    .max(LIMITES_FATURAMENTO.inscricaoEstadual),
  email: z
    .string()
    .trim()
    .max(LIMITES_FATURAMENTO.email)
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Informe um e-mail válido."),
  telefone: z
    .string()
    .trim()
    .max(LIMITES_FATURAMENTO.telefone)
    .refine((v) => v.replace(/\D/g, "").length >= 10, "Informe o telefone com DDD."),
  cep: z
    .string()
    .max(20)
    .transform((v) => v.replace(/\D/g, ""))
    .refine((v) => v.length === 8, "Informe o CEP com 8 números."),
  endereco: z
    .string()
    .trim()
    .min(10, "Informe o endereço completo: rua, número, bairro, cidade e UF.")
    .max(1000),
  suframa: z
    .string()
    .trim()
    .regex(
      /^(\d{8,9})?$/,
      "A inscrição SUFRAMA tem 8 ou 9 números. Se não tiver, deixe em branco.",
    ),
  formaPagamento: z.enum(["pix", "cartao", "boleto"], "Escolha a forma de pagamento."),
});
export type CampoDadosLink = keyof z.infer<typeof dadosClienteLinkSchema>;
/** O que está digitado na tela, ainda sem validar. */
export type DadosClienteLink = Record<CampoDadosLink, string>;

/** Primeiro erro de cada campo, para mostrar junto dele. */
export function errosDadosCliente(dados: DadosClienteLink) {
  const erros: Partial<Record<CampoDadosLink, string>> = {};
  for (const i of dadosClienteLinkSchema.safeParse(dados).error?.issues ?? [])
    erros[i.path[0] as CampoDadosLink] ??= i.message;
  return erros;
}

export const reais = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const limitarQtd = (n: number) =>
  Number.isFinite(n) ? Math.max(0, Math.min(QTD_MAXIMA_LINK, Math.trunc(n))) : 0;

/** Agrupa mantendo a ordem do catálogo; produtos sem categoria vão para "Outros". */
export function agruparPorCategoria(catalogo: ItemCatalogoLink[]) {
  const grupos = new Map<string, ItemCatalogoLink[]>();
  for (const p of catalogo) {
    const nome = p.categoria.trim() || "Outros";
    grupos.set(nome, [...(grupos.get(nome) ?? []), p]);
  }
  return [...grupos].map(([categoria, itens]) => ({ categoria, itens }));
}

export function resumoPedido(catalogo: ItemCatalogoLink[], qtd: Quantidades) {
  const itens = catalogo
    .map((p) => ({ ...p, quantidade: limitarQtd(qtd[p.codigo] ?? 0) }))
    .filter((p) => p.quantidade > 0)
    .map((p) => ({ ...p, subtotal: p.quantidade * p.preco }));
  const total = itens.reduce((s, p) => s + p.subtotal, 0);
  const unidades = itens.reduce((s, p) => s + p.quantidade, 0);
  const falta = Math.max(0, PEDIDO_MINIMO_LINK - total);
  return {
    itens,
    total,
    unidades,
    falta,
    atingiuMinimo: falta === 0,
    progresso: Math.min(1, total / PEDIDO_MINIMO_LINK),
  };
}

/** Só mantém quantidades válidas de produtos que ainda estão no catálogo (ex.: rascunho salvo no celular). */
export function limparQuantidades(bruto: unknown, catalogo: ItemCatalogoLink[]): Quantidades {
  if (!bruto || typeof bruto !== "object") return {};
  const validos = new Set(catalogo.map((p) => p.codigo));
  const qtd: Quantidades = {};
  for (const [codigo, v] of Object.entries(bruto as Record<string, unknown>)) {
    const n = limitarQtd(Number(v));
    if (validos.has(codigo) && n > 0) qtd[codigo] = n;
  }
  return qtd;
}

/** Envia só o que tem quantidade, para o servidor validar o mínimo com os preços do banco. */
export const quantidadesParaEnvio = (qtd: Quantidades) =>
  Object.fromEntries(
    Object.entries(qtd)
      .map(([c, n]) => [c, limitarQtd(n)])
      .filter(([, n]) => (n as number) > 0),
  ) as Quantidades;
