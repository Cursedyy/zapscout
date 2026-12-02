import { calcularPedido, dinheiro, type AprovacaoCredito, type Pedido, type StatusPedido } from '@/lib/mimo-pedido';

// Política de Liberação de Crédito e Condições Comerciais (dezembro/2026), aplicada ao Tira-pedido.
// Regras puras: o servidor decide com elas e a tela só mostra o mesmo resultado.

/** Pedido mínimo da primeira compra, em produtos (sem frete). */
export const PEDIDO_MINIMO = 150_000;
/** Acima deste valor em produtos, a primeira compra a prazo exige entrada. */
export const LIMITE_SEM_ENTRADA = 500_000;
export const ENTRADA_MINIMA_BPS = 3_000;
/** Saldo da primeira compra com entrada: boletos de 21 e 28 dias. */
export const PRAZOS_COM_ENTRADA = ['21', '28'] as const;
/** Campanha de dezembro: 5% de desconto no Pix. */
export const DESCONTO_PIX_BPS = 500;
export const FIM_CAMPANHA_PIX = '2026-12-31';

/** Financeiro: Administrativo e gestão. Exceções: Diretoria (administrador e gestor). */
export function podeAprovarCredito(papel: string) { return ['administrador', 'gestor', 'administrativo'].includes(papel); }
export function podeAprovarExcecao(papel: string) { return ['administrador', 'gestor'].includes(papel); }

export type ContextoCredito = {
  /** Nenhum pedido faturado, enviado ou entregue antes para o mesmo cliente (lead ou CNPJ). */
  primeiraCompra: boolean;
  /** Soma dos recebimentos confirmados no pedido. */
  recebido: number;
};
export type CodigoRegra = 'minimo' | 'cadastro' | 'entrada' | 'prazos' | 'aprovacao' | 'cartao' | 'recebimento_entrada';
export type Regra = { codigo: CodigoRegra; mensagem: string };
export type AvaliacaoCredito = {
  /** Regras descumpridas que ainda bloqueiam (já descontadas as aprovações válidas). */
  bloqueios: Regra[];
  /** Regras descumpridas antes de considerar aprovações, para mostrar o que foi aprovado. */
  regras: Regra[];
  avisos: string[];
  aprovacao: AprovacaoCredito | null;
  aprovacaoValida: boolean;
  exigeFinanceiro: boolean;
  entradaMinima: number;
};

export const digitos = (v: string) => v.replace(/\D/g, '');
export function cnpjValido(texto: string) {
  const d = digitos(texto);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  // Pesos 5..2,9..2 (1º dígito) e 6..2,9..2 (2º dígito), módulo 11.
  const dv = (n: number) => {
    let soma = 0, peso = n - 7;
    for (let i = 0; i < n; i++) { soma += Number(d[i]) * peso; peso = peso === 2 ? 9 : peso - 1; }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}

/** O que a aprovação de crédito cobre: valores, forma e prazos de pagamento, CNPJ e endereço de entrega. */
export function assinaturaCredito(p: Pedido) {
  const r = calcularPedido(p);
  return JSON.stringify({
    forma: p.pagamento.forma, parcelas: p.pagamento.forma === 'cartao' ? p.pagamento.parcelas : null,
    dias: p.pagamento.forma === 'boleto' ? p.pagamento.diasBoleto : null, entrada: r.entrada,
    produtos: r.produtos, total: r.total, fretePagador: p.fretePagador, freteAntecipado: r.freteAntecipado,
    cnpj: digitos(p.faturamento.cnpj), cep: p.destinoCep, endereco: p.endereco.trim(),
  });
}

export function entradaMinima(p: Pedido) {
  const r = calcularPedido(p);
  return Math.ceil((r.total - r.freteAntecipado) * ENTRADA_MINIMA_BPS / 10_000);
}

export function campanhaPixAtiva(hoje: string) { return hoje <= FIM_CAMPANHA_PIX; }

/**
 * Avalia o pedido contra a política. `faturar` inclui as condições de liberação do faturamento
 * (autorização do cartão e entrada recebida), que não impedem confirmar o pedido.
 */
export function avaliarPoliticaCredito(p: Pedido, ctx: ContextoCredito, opcoes: { faturar?: boolean; hoje?: string } = {}): AvaliacaoCredito {
  const r = calcularPedido(p);
  const regras: Regra[] = [];
  const avisos: string[] = [];
  const boleto = p.pagamento.forma === 'boleto';
  const comEntrada = ctx.primeiraCompra && boleto && r.produtos > LIMITE_SEM_ENTRADA;
  const minimaEntrada = comEntrada ? entradaMinima(p) : 0;

  if (ctx.primeiraCompra && r.produtos > 0 && r.produtos < PEDIDO_MINIMO)
    regras.push({ codigo: 'minimo', mensagem: `Primeira compra abaixo do pedido mínimo de ${dinheiro(PEDIDO_MINIMO)} em produtos (pedido: ${dinheiro(r.produtos)}).` });
  if (boleto) {
    const f = p.faturamento, faltam: string[] = [];
    if (!f.razaoSocial.trim()) faltam.push('razão social');
    if (!cnpjValido(f.cnpj)) faltam.push('CNPJ válido');
    if (!f.inscricaoEstadual.trim()) faltam.push('inscrição estadual');
    if (!f.email.trim()) faltam.push('e-mail');
    if (!f.telefone.trim()) faltam.push('telefone');
    if (faltam.length) regras.push({ codigo: 'cadastro', mensagem: `Boleto exige cadastro completo nos dados para faturamento: falta ${faltam.join(', ')}.` });
    if (comEntrada) {
      if (r.entrada < minimaEntrada) regras.push({ codigo: 'entrada', mensagem: `Primeira compra acima de ${dinheiro(LIMITE_SEM_ENTRADA)}: registre entrada mínima de ${dinheiro(minimaEntrada)} (30%) via Pix ou cartão.` });
      if (p.pagamento.diasBoleto.join(',') !== PRAZOS_COM_ENTRADA.join(',')) regras.push({ codigo: 'prazos', mensagem: 'Primeira compra acima de R$ 5.000,00: saldo em boletos de 21 e 28 dias.' });
    }
    regras.push({ codigo: 'aprovacao', mensagem: 'Boleto exige aprovação de crédito do Financeiro.' });
    if (p.fretePagador === 'cliente' && r.freteCliente > 0 && !p.fretePagoAntecipado)
      avisos.push('Frete do cliente não antecipado: a política pede frete antecipado, salvo condição aprovada pelo Financeiro.');
  }
  if (opcoes.faturar) {
    if (p.pagamento.forma === 'cartao' && ctx.recebido < r.total)
      regras.push({ codigo: 'cartao', mensagem: 'Confirme a autorização da transação no cartão (recebimento) antes de faturar.' });
    if (boleto && r.entrada > 0 && ctx.recebido < r.entrada)
      regras.push({ codigo: 'recebimento_entrada', mensagem: `Confirme o recebimento da entrada de ${dinheiro(r.entrada)} antes de faturar.` });
  }
  if (p.pagamento.forma === 'pix' && opcoes.hoje && campanhaPixAtiva(opcoes.hoje) && !(p.descontoGeral.modo === 'percentual' && p.descontoGeral.valor >= DESCONTO_PIX_BPS))
    avisos.push('Campanha de dezembro: Pix tem 5% de desconto.');

  const aprovacao = p.credito ?? null;
  const aprovacaoValida = !!aprovacao && aprovacao.assinatura === assinaturaCredito(p);
  const excecao = aprovacaoValida && aprovacao?.tipo === 'excecao';
  // O Financeiro libera o crédito; a Diretoria libera qualquer regra. Recebimentos nunca são dispensados.
  const bloqueios = regras.filter(g => {
    if (g.codigo === 'cartao' || g.codigo === 'recebimento_entrada') return true;
    if (excecao) return false;
    return !(g.codigo === 'aprovacao' && aprovacaoValida);
  });
  return { bloqueios, regras, avisos, aprovacao, aprovacaoValida, exigeFinanceiro: boleto, entradaMinima: minimaEntrada };
}

/** Primeira regra que impede a mudança de estado, ou null. Só confirmar e faturar passam pela política. */
export function erroPoliticaCredito(para: StatusPedido, p: Pedido, ctx: ContextoCredito) {
  if (para !== 'confirmado' && para !== 'faturado') return null;
  const b = avaliarPoliticaCredito(p, ctx, { faturar: para === 'faturado' }).bloqueios[0];
  return b ? `Política de crédito: ${b.mensagem}` : null;
}

/** Erro que impede aprovar, ou null. O Financeiro só aprova com o cadastro completo. */
export function erroAprovarCredito(papel: string, tipo: AprovacaoCredito['tipo'], status: StatusPedido, p: Pedido, ctx: ContextoCredito, motivo: string) {
  if (!['rascunho', 'aguardando_pagamento', 'confirmado'].includes(status)) return 'Aprovação só em pedido ainda não faturado.';
  if (tipo === 'excecao') {
    if (!podeAprovarExcecao(papel)) return 'Exceções à política só pela Diretoria (administrador ou gestor).';
    if (motivo.trim().length < 10) return 'Descreva o motivo da exceção (mínimo 10 caracteres).';
    return null;
  }
  if (!podeAprovarCredito(papel)) return 'Aprovação de crédito só pelo Financeiro (administrativo, gestor ou administrador).';
  const a = avaliarPoliticaCredito(p, ctx);
  if (!a.exigeFinanceiro) return 'Só pedidos no boleto precisam de aprovação de crédito.';
  const cadastro = a.regras.find(r => r.codigo === 'cadastro');
  return cadastro ? cadastro.mensagem : null;
}

/** Pedido anterior que já conta como compra do cliente (mesmo lead ou mesmo CNPJ). */
export type CompraAnterior = { id: string; lead_id: string; status: string; cnpj: string };
export function ehPrimeiraCompra(pedidoId: string | null, leadId: string | null, cnpj: string, anteriores: CompraAnterior[]) {
  const doc = digitos(cnpj);
  return !anteriores.some(a => a.id !== pedidoId && ['faturado', 'enviado', 'entregue'].includes(a.status)
    && ((leadId && a.lead_id === leadId) || (doc.length >= 11 && digitos(a.cnpj) === doc)));
}
export function totalRecebido(recebimentos: ReadonlyArray<{ valor: number } | null>) {
  return recebimentos.reduce((s, r) => s + (r?.valor ?? 0), 0);
}
