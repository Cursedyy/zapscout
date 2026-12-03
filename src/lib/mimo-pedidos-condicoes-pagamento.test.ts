import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import {
  aplicarDescontoPix, calcularPedido, CATALOGO, DESCONTO_PIX_BPS, itemDeProduto, novoPedido, novoPedidoComercial, PARCELAS_SEM_JUROS,
  pedidoSchema, removerDescontoPixAutomatico, SEM_DESCONTO, trocarFormaPagamento, trocarParcelasCartao, type Pedido,
} from '@/lib/mimo-pedido';
import { prepararDocumento } from '@/lib/mimo-tira-regras';
import { linhasProposta } from '@/lib/mimo-proposta';
import { mensagemErroTira, MENSAGEM_SEM_JUROS_PENDENTE, semJurosPendenteNoBanco } from '@/lib/mimo-tira-erros';

// Somente dados fictícios. Taxas sintéticas da maquininha (bps) para 1x..12x.
const TAXAS = [313, 368, 368, 368, 368, 368, 589, 589, 589, 589, 589, 589];
const M001 = CATALOGO.find(p => p.codigo === 'M001');
if (!M001) throw new Error('Produto de teste ausente.');
const LEAD = '00000000-0000-4000-8000-000000000001';
/** 10 displays × R$ 56,70 = R$ 567,00 em produtos, sem frete e sem desconto. */
function base(): Pedido {
  return { ...novoPedido(), leadId: LEAD, itens: [itemDeProduto(M001!, 10)], descontoGeral: { ...SEM_DESCONTO }, descontoPixAutomatico: undefined };
}
const cartao = (parcelas: number, p = base()) => trocarParcelasCartao(trocarFormaPagamento(p, 'cartao', TAXAS), parcelas, TAXAS);

describe('Cartão: 1x a 3x sem juros, 4x+ com juros', () => {
  it('de 1x a 3x o cliente paga só os produtos e a MiMo absorve a taxa', () => {
    for (let n = 1; n <= PARCELAS_SEM_JUROS; n++) {
      const r = calcularPedido(cartao(n));
      expect(r.semJuros).toBe(true);
      expect(r.brutoProdutos).toBe(56700);
      expect(r.total).toBe(56700);
      expect(r.tarifa).toBe(Math.round(56700 * TAXAS[n - 1]! / 10000));
      expect(r.absorvido).toBe(r.tarifa);
    }
  });
  it('de 4x a 12x a taxa segue repassada como antes', () => {
    const r = calcularPedido(cartao(4));
    expect(r.semJuros).toBe(false);
    expect(r.brutoProdutos).toBe(Math.ceil(56700 * 10000 / (10000 - 368)));
    expect(r.total).toBe(r.brutoProdutos);
    expect(calcularPedido(cartao(12)).total).toBe(Math.ceil(56700 * 10000 / (10000 - 589)));
  });
  it('pedido salvo antes da regra (sem a marca) não muda de valor', () => {
    const antigo: Pedido = { ...base(), pagamento: { forma: 'cartao', parcelas: 2, taxaBps: 368, diasBoleto: ['14'], faturadoEm: null } };
    const r = calcularPedido(pedidoSchema.parse(JSON.parse(JSON.stringify(antigo))));
    expect(r.semJuros).toBe(false);
    expect(r.total).toBe(Math.ceil(56700 * 10000 / (10000 - 368)));
  });
  it('o servidor aceita a marca vigente e a já gravada, e recusa marca forjada', () => {
    const doc = cartao(2);
    expect(prepararDocumento(doc, 'vendedor', CATALOGO, [], TAXAS, null).pagamento.semJurosAte).toBe(PARCELAS_SEM_JUROS);
    const forjado = { ...doc, pagamento: { ...doc.pagamento, semJurosAte: 12, parcelas: 12, taxaBps: 589 } };
    expect(() => prepararDocumento(forjado, 'vendedor', CATALOGO, [], TAXAS, null)).toThrow(/sem juros divergente/);
    const gravado = { ...doc, pagamento: { ...doc.pagamento, semJurosAte: 2 } };
    expect(prepararDocumento(gravado, 'vendedor', CATALOGO, [], TAXAS, gravado).pagamento.semJurosAte).toBe(2);
  });
  it('a proposta informa o parcelamento sem juros', () => {
    expect(linhasProposta({ numero: '1', versao: 1, cliente: 'Cliente Fictício', pedido: cartao(3) }).join('\n')).toMatch(/Cartão em 3x sem juros: /);
    expect(linhasProposta({ numero: '1', versao: 1, cliente: 'Cliente Fictício', pedido: cartao(5) }).join('\n')).toMatch(/Cartão em 5x: /);
  });
  it('antes da migração 0080 o erro de totais vira orientação clara', () => {
    const erro = { message: 'totais financeiros inconsistentes' };
    expect(semJurosPendenteNoBanco(erro, true)).toBe(true);
    expect(semJurosPendenteNoBanco(erro, false)).toBe(false);
    expect(MENSAGEM_SEM_JUROS_PENDENTE).toMatch(/0080/);
    expect(mensagemErroTira({ message: 'parcelamento sem juros inválido' }, 'salvar')).toMatch(/escolha de novo as parcelas/);
  });
});

describe('Pix: 5% de desconto permanente e automático', () => {
  it('pedido novo do Tira-pedido nasce no Pix com 5% automático e a regra sem juros', () => {
    const p = novoPedidoComercial();
    expect(p.pagamento.semJurosAte).toBe(PARCELAS_SEM_JUROS);
    expect(novoPedido().descontoGeral).toEqual(SEM_DESCONTO);
    expect(p.pagamento.forma).toBe('pix');
    expect(p.descontoGeral).toEqual({ modo: 'percentual', valor: DESCONTO_PIX_BPS });
    expect(p.descontoPixAutomatico).toBe(true);
    expect(calcularPedido({ ...p, itens: [itemDeProduto(M001!, 10)] }).produtos).toBe(53865);
  });
  it('aplica ao escolher Pix e retira ao sair, só quando foi automático', () => {
    const noCartao = trocarFormaPagamento(novoPedidoComercial(), 'cartao', TAXAS);
    expect(noCartao.descontoGeral).toEqual(SEM_DESCONTO);
    expect(noCartao.descontoPixAutomatico).toBeUndefined();
    const devolta = trocarFormaPagamento(noCartao, 'pix', TAXAS);
    expect(devolta.descontoGeral.valor).toBe(DESCONTO_PIX_BPS);
    expect(devolta.descontoPixAutomatico).toBe(true);
  });
  it('não mexe em desconto digitado pelo vendedor', () => {
    const digitado: Pedido = { ...base(), descontoGeral: { modo: 'percentual', valor: 300 } };
    const pix = trocarFormaPagamento(trocarFormaPagamento(digitado, 'cartao', TAXAS), 'pix', TAXAS);
    // Desconto menor que 5%: o Pix sobrepõe com os 5% automáticos.
    expect(pix.descontoGeral.valor).toBe(DESCONTO_PIX_BPS);
    const maior: Pedido = { ...base(), descontoGeral: { modo: 'percentual', valor: 800 } };
    const pixMaior = trocarFormaPagamento(maior, 'pix', TAXAS);
    expect(pixMaior.descontoGeral.valor).toBe(800);
    expect(pixMaior.descontoPixAutomatico).toBeUndefined();
    // Saindo do Pix, o desconto digitado fica.
    expect(trocarFormaPagamento(pixMaior, 'boleto', TAXAS).descontoGeral.valor).toBe(800);
  });
  it('o vendedor pode retirar o desconto automático e aplicá-lo de novo', () => {
    const sem = removerDescontoPixAutomatico(novoPedidoComercial());
    expect(sem.descontoGeral).toEqual(SEM_DESCONTO);
    expect(aplicarDescontoPix(sem).descontoPixAutomatico).toBe(true);
  });
});

describe('Migração 0080 em banco isolado', () => {
  it('o banco confere os mesmos totais do domínio, com e sem a marca', async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
        CREATE TABLE public.mimo_leads(id uuid PRIMARY KEY,empresa_id uuid);`);
      await db.exec(readFileSync('docs/migracoes-preparadas/mimo-tira-brindes-envio-separado.sql', 'utf8'));
      await db.exec(readFileSync('drizzle/migrations/0080_mimo_tira_cartao_sem_juros.sql', 'utf8'));
      const totalSql = async (p: Pedido) => (await db.query<{ total: number }>(`SELECT (public.mimo_tira_totais($1::jsonb)->>'total')::int total`, [JSON.stringify(p)])).rows[0]?.total;
      const antigo: Pedido = { ...base(), pagamento: { forma: 'cartao', parcelas: 2, taxaBps: 368, diasBoleto: ['14'], faturadoEm: null } };
      for (const p of [cartao(1), cartao(3), cartao(4), cartao(12), antigo, novoPedidoComercial(), { ...novoPedidoComercial(), itens: [itemDeProduto(M001!, 3)] }])
        expect(await totalSql(p)).toBe(calcularPedido(p).total);
      await expect(totalSql({ ...cartao(2), pagamento: { ...cartao(2).pagamento, semJurosAte: 13 } })).rejects.toThrow(/parcelamento sem juros inválido/);
    } finally {
      await db.close();
    }
  });
});
