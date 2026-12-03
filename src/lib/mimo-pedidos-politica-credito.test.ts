import { describe, expect, it } from 'vitest';
import { assinaturaFrete, calcularPedido, CATALOGO, itemDeProduto, novoPedido, sugerirCaixas, type Faturamento, type Pedido } from '@/lib/mimo-pedido';
import {
  assinaturaCredito, avaliarPoliticaCredito, cnpjValido, ehPrimeiraCompra, erroAprovarCredito, avisoPoliticaCredito,
  type ContextoCredito,
} from '@/lib/mimo-politica-credito';
import { compararVersoes, erroTransicao } from '@/lib/mimo-tira-regras';
import { linhasProposta } from '@/lib/mimo-proposta';

// Somente dados fictícios: nenhum cliente real.
const LEAD = '00000000-0000-4000-8000-000000000001';
const USUARIO = '00000000-0000-4000-8000-000000000009';
const CADASTRO: Faturamento = {
  razaoSocial: 'Empresa Fictícia de Testes Ltda', cnpj: '11.222.333/0001-81', inscricaoEstadual: 'ISENTO',
  email: 'financeiro@exemplo.invalid', telefone: '(00) 0000-0000',
};
const M001 = CATALOGO.find(p => p.codigo === 'M001');
if (!M001) throw new Error('Produto de teste ausente.');
/** Pedido completo (volumes, cotação), com `displays` × R$ 56,70 em produtos e frete do cliente de R$ 50,00. */
function pedido(displays: number, forma: Pedido['pagamento']['forma'] = 'pix', extra: Partial<Pedido> = {}): Pedido {
  const itens = [itemDeProduto(M001!, displays)];
  const base: Pedido = {
    ...novoPedido(), leadId: LEAD, itens, destinoCep: '01001000', endereco: 'Rua Fictícia, 1',
    volumes: sugerirCaixas(itens).map(v => ({ ...v, confirmado: true })), fretePagador: 'cliente', faturamento: CADASTRO,
    pagamento: { ...novoPedido().pagamento, forma, diasBoleto: ['28'], faturadoEm: '2026-12-10' }, ...extra,
  };
  return { ...base, cotacoes: [{ id: 'c', modalidade: 'Package', prazo: '3 dias', modo: 'remessa', valor: 5000, valoresVolumes: {}, assinatura: assinaturaFrete(base), registradaEm: new Date().toISOString(), oficial: true }], cotacaoId: 'c' };
}
const PRIMEIRA: ContextoCredito = { primeiraCompra: true, recebido: 0 };
const RECORRENTE: ContextoCredito = { primeiraCompra: false, recebido: 0 };
const codigos = (p: Pedido, ctx: ContextoCredito, faturar = false) => avaliarPoliticaCredito(p, ctx, { faturar }).bloqueios.map(b => b.codigo);
function aprovado(p: Pedido, tipo: 'financeiro' | 'excecao' = 'financeiro'): Pedido {
  return { ...p, credito: { tipo, usuarioId: USUARIO, em: '2026-12-02T12:00:00.000Z', motivo: tipo === 'excecao' ? 'Cliente antigo fora do painel' : '', assinatura: assinaturaCredito(p) } };
}

describe('Política de crédito · cadastro', () => {
  it('valida dígitos do CNPJ', () => {
    expect(cnpjValido('11.222.333/0001-81')).toBe(true);
    expect(cnpjValido('11222333000182')).toBe(false);
    expect(cnpjValido('00000000000000')).toBe(false);
    expect(cnpjValido('123.456.789-09')).toBe(false);
  });
  it('boleto sem cadastro completo aponta o que falta', () => {
    const p = pedido(30, 'boleto', { faturamento: { ...CADASTRO, cnpj: '', email: '' } });
    const regra = avaliarPoliticaCredito(p, RECORRENTE).bloqueios.find(b => b.codigo === 'cadastro');
    expect(regra?.mensagem).toMatch(/CNPJ válido, e-mail/);
  });
});

describe('Política de crédito · primeira compra', () => {
  it('primeira compra não tem pedido mínimo (bloqueio retirado em 02/12/2026)', () => {
    expect(codigos(pedido(4), PRIMEIRA)).toEqual([]); // R$ 226,80
    expect(avisoPoliticaCredito('confirmado', pedido(4), PRIMEIRA)).toBeNull();
  });
  it('cliente com compra anterior não tem mínimo', () => expect(codigos(pedido(5), RECORRENTE)).toEqual([]));
  it('boleto de R$ 1.500 a R$ 5.000 só precisa da aprovação do Financeiro', () => {
    const p = pedido(80, 'boleto'); // R$ 4.536,00
    expect(codigos(p, PRIMEIRA)).toEqual(['aprovacao']);
    expect(codigos(aprovado(p), PRIMEIRA)).toEqual([]);
  });
  it('acima de R$ 5.000 não exige entrada nem prazos fixos (trava retirada em 02/12/2026)', () => {
    const p = pedido(100, 'boleto'); // R$ 5.670,00
    expect(codigos(p, PRIMEIRA)).toEqual(['aprovacao']);
    expect(codigos(aprovado(p), PRIMEIRA)).toEqual([]);
    expect(codigos(p, RECORRENTE)).toEqual(['aprovacao']);
  });
});

describe('Política de crédito · entrada no boleto', () => {
  it('boletos cobram só o saldo e a proposta mostra a entrada', () => {
    const p = pedido(100, 'boleto', {});
    const comEntrada = { ...p, pagamento: { ...p.pagamento, entrada: 200_000, diasBoleto: ['21', '28'] } };
    const r = calcularPedido(comEntrada);
    expect(r.entrada).toBe(200_000);
    expect(r.parcelas.reduce((s, v) => s + v, 0)).toBe(r.total - 200_000);
    expect(linhasProposta({ numero: 'MIMO-1', versao: 1, cliente: 'Cliente Fictício', pedido: comEntrada }).join('\n')).toMatch(/Entrada de R\$\s2\.000,00 via Pix ou cartão · Saldo em Boleto/);
  });
  it('entrada só vale no boleto e não pode cobrir o pedido inteiro', () => {
    const p = pedido(30, 'pix');
    expect(calcularPedido({ ...p, pagamento: { ...p.pagamento, entrada: 50_000 } }).entrada).toBe(0);
    const b = pedido(30, 'boleto');
    expect(() => calcularPedido({ ...b, pagamento: { ...b.pagamento, entrada: calcularPedido(b).total } })).toThrow(/entrada/);
  });
  it('faturar exige a entrada recebida', () => {
    const p = aprovado({ ...pedido(100, 'boleto'), pagamento: { ...pedido(100, 'boleto').pagamento, entrada: 200_000, diasBoleto: ['21', '28'] } });
    expect(codigos(p, PRIMEIRA, true)).toEqual(['recebimento_entrada']);
    expect(codigos(p, { primeiraCompra: true, recebido: 200_000 }, true)).toEqual([]);
  });
});

describe('Política de crédito · aprovações', () => {
  it('aprovação deixa de valer quando valores, pagamento ou endereço mudam', () => {
    const p = aprovado(pedido(40, 'boleto'));
    expect(codigos(p, RECORRENTE)).toEqual([]);
    expect(codigos({ ...p, endereco: 'Outro endereço, 2' }, RECORRENTE)).toEqual(['aprovacao']);
    expect(codigos({ ...p, pagamento: { ...p.pagamento, diasBoleto: ['28', '35'] } }, RECORRENTE)).toEqual(['aprovacao']);
  });
  it('exceção da Diretoria libera regras, mas nunca dispensa recebimento do cartão', () => {
    const abaixo = aprovado(pedido(10, 'cartao'), 'excecao');
    expect(codigos(abaixo, PRIMEIRA)).toEqual([]);
    expect(codigos(abaixo, PRIMEIRA, true)).toEqual(['cartao']);
    expect(codigos(abaixo, { primeiraCompra: true, recebido: calcularPedido(abaixo).total }, true)).toEqual([]);
  });
  it('quem pode aprovar', () => {
    const p = pedido(40, 'boleto');
    expect(erroAprovarCredito('vendedor', 'financeiro', 'confirmado', p, RECORRENTE, '')).toMatch(/Financeiro/);
    expect(erroAprovarCredito('administrativo', 'financeiro', 'confirmado', p, RECORRENTE, '')).toBeNull();
    expect(erroAprovarCredito('administrativo', 'financeiro', 'confirmado', { ...p, faturamento: { ...CADASTRO, inscricaoEstadual: '' } }, RECORRENTE, '')).toMatch(/inscrição estadual/);
    expect(erroAprovarCredito('administrativo', 'financeiro', 'confirmado', pedido(40, 'pix'), RECORRENTE, '')).toMatch(/Só pedidos no boleto/);
    expect(erroAprovarCredito('administrativo', 'excecao', 'confirmado', p, RECORRENTE, 'Motivo bem explicado')).toMatch(/Diretoria/);
    expect(erroAprovarCredito('gestor', 'excecao', 'confirmado', p, RECORRENTE, 'curto')).toMatch(/motivo/);
    expect(erroAprovarCredito('gestor', 'excecao', 'faturado', p, RECORRENTE, 'Motivo bem explicado')).toMatch(/não faturado/);
  });
  it('comparação de versões registra entrada e aprovação', () => {
    const p = pedido(40, 'boleto');
    const nomes = compararVersoes(p, aprovado({ ...p, pagamento: { ...p.pagamento, entrada: 10_000 } })).map(d => d.campo);
    expect(nomes).toEqual(expect.arrayContaining(['Entrada (R$)', 'Aprovação de crédito']));
  });
});

describe('Política de crédito · estados do pedido', () => {
  it('política nunca bloqueia confirmar nem faturar: só avisa', () => {
    const p = pedido(40, 'boleto');
    expect(erroTransicao('gestor', 'rascunho', 'confirmado', p, null)).toBeNull();
    expect(avisoPoliticaCredito('confirmado', p, RECORRENTE)).toBe('Política de crédito (aviso): Boleto exige aprovação de crédito do Financeiro.');
    expect(avisoPoliticaCredito('confirmado', aprovado(p), RECORRENTE)).toBeNull();
    expect(avisoPoliticaCredito('faturado', p, RECORRENTE)).toMatch(/Política de crédito/);
    const cartao = { ...pedido(40), pagamento: { ...pedido(40).pagamento, forma: 'cartao' as const } };
    expect(avisoPoliticaCredito('faturado', cartao, { ...RECORRENTE, recebido: 0 })).toMatch(/autorização/);
  });
  it('enviar e entregar não reavaliam a política', () => expect(avisoPoliticaCredito('enviado', pedido(1, 'boleto'), PRIMEIRA)).toBeNull());
});

describe('Política de crédito · avisos', () => {
  it('lembra o desconto permanente do Pix só quando o desconto geral não cobre os 5%', () => {
    const semDesconto = pedido(30);
    expect(avaliarPoliticaCredito(semDesconto, RECORRENTE).avisos).toContain('Pix tem 5% de desconto.');
    expect(avaliarPoliticaCredito(pedido(30, 'pix', { descontoGeral: { modo: 'percentual', valor: 500 }, descontoPixAutomatico: true }), RECORRENTE).avisos).toEqual([]);
    expect(avaliarPoliticaCredito({ ...semDesconto, descontoGeral: { modo: 'percentual', valor: 800 } }, RECORRENTE).avisos).toEqual([]);
    // Fixo: 30 × R$ 56,70 = R$ 1.701,00; 5% = R$ 85,05.
    expect(avaliarPoliticaCredito({ ...semDesconto, descontoGeral: { modo: 'fixo', valor: 8505 } }, RECORRENTE).avisos).toEqual([]);
    expect(avaliarPoliticaCredito({ ...semDesconto, descontoGeral: { modo: 'fixo', valor: 8504 } }, RECORRENTE).avisos).toContain('Pix tem 5% de desconto.');
    expect(avaliarPoliticaCredito(pedido(30, 'cartao'), RECORRENTE).avisos).toEqual([]);
  });
  it('boleto com frete do cliente não antecipado gera aviso, não bloqueio', () => {
    const a = avaliarPoliticaCredito(aprovado(pedido(40, 'boleto')), RECORRENTE);
    expect(a.bloqueios).toEqual([]);
    expect(a.avisos.join(' ')).toMatch(/frete antecipado/);
  });
});

describe('Política de crédito · primeira compra pelo histórico', () => {
  const outro = '00000000-0000-4000-8000-000000000002';
  const hist = [
    { id: 'a', lead_id: outro, status: 'faturado', cnpj: '11222333000181' },
    { id: 'b', lead_id: LEAD, status: 'cancelado', cnpj: '' },
  ];
  it('reconhece compra anterior pelo CNPJ, mesmo em outro lead e com máscara', () => {
    expect(ehPrimeiraCompra(null, LEAD, '11.222.333/0001-81', hist)).toBe(false);
  });
  it('cancelado e o próprio pedido não contam', () => {
    expect(ehPrimeiraCompra(null, LEAD, '', hist)).toBe(true);
    expect(ehPrimeiraCompra('a', outro, '11222333000181', hist)).toBe(true);
  });
  it('reconhece compra anterior pelo mesmo lead', () => {
    expect(ehPrimeiraCompra(null, outro, '', hist)).toBe(false);
  });
});
