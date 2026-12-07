import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { calcularPedido, CATALOGO, itemDeProduto, novoPedido, novoPedidoComercial, pedidoSchema, pendenciasPedido, type Pedido } from '@/lib/mimo-pedido';
import { atualizarPedidoAutomatico } from '@/lib/mimo-pedido-automatico';
import { linhasProposta } from '@/lib/mimo-proposta';

const M001 = CATALOGO.find(p => p.codigo === 'M001')!;
const suframa = { inscricao: '123456789', bps: 700 as const };
const com = (p: Pedido, n = 10): Pedido => ({ ...p, itens: [itemDeProduto(M001, n)], suframa });

describe('Desconto SUFRAMA', () => {
  it('abate 7% e depois os 5% do Pix', () => {
    const r = calcularPedido(com(novoPedidoComercial()));
    expect(r.descontoSuframa).toBe(3969); // 7% de 567,00
    expect(r.produtos).toBe(50094); // 527,31 - 26,37
  });
  it('desconto fixo é abatido depois do SUFRAMA', () => {
    expect(calcularPedido({ ...com(novoPedido()), descontoGeral: { modo: 'fixo', valor: 10000 } }).produtos).toBe(42731);
  });
  it('exige inscrição para confirmar e recusa outro percentual', () => {
    expect(pendenciasPedido({ ...com(novoPedido()), suframa: { ...suframa, inscricao: '' } }).join()).toMatch(/SUFRAMA/);
    expect(pendenciasPedido(com(novoPedido())).join()).not.toMatch(/SUFRAMA/);
    expect(pedidoSchema.safeParse({ ...com(novoPedido()), suframa: { ...suframa, bps: 900 } }).success).toBe(false);
  });
  it('atualiza o valor declarado ao marcar e desmarcar', () => {
    const p = atualizarPedidoAutomatico(novoPedido(), { itens: [itemDeProduto(M001, 10)] });
    const marcado = atualizarPedidoAutomatico(p, { suframa });
    expect(marcado.declarado).toBe(52731);
    expect(atualizarPedidoAutomatico(marcado, { suframa: undefined }).declarado).toBe(56700);
  });
  it('aparece separado na proposta', () => {
    const t = linhasProposta({ numero: '1', versao: 1, cliente: 'Fictício', pedido: com(novoPedidoComercial()) }).join(' | ');
    expect(t).toMatch(/SUFRAMA .7%, inscrição 123456789.: R[$].39,69/);
    expect(t).toMatch(/Descontos: R[$].26,37/);
  });
  it('o banco (migração 0087) confere os mesmos totais', async () => {
    const db = new PGlite();
    try {
      await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE TABLE public.mimo_leads(id uuid PRIMARY KEY,empresa_id uuid);');
      await db.exec(readFileSync('docs/migracoes-preparadas/mimo-tira-brindes-envio-separado.sql', 'utf8'));
      await db.exec(readFileSync('drizzle/migrations/0087_mimo_tira_desconto_suframa.sql', 'utf8'));
      const sql = async (p: unknown) => (await db.query<{ t: number }>("SELECT (public.mimo_tira_totais($1::jsonb)->>'total')::int t", [JSON.stringify(p)])).rows[0]?.t;
      for (let n = 1; n <= 40; n++) for (const b of [novoPedido(), novoPedidoComercial()]) {
        const p = com(b, n);
        expect(await sql(p)).toBe(calcularPedido(p).total);
        const sem = { ...p, suframa: undefined };
        expect(await sql(sem)).toBe(calcularPedido(sem).total);
      }
      await expect(sql({ ...com(novoPedido()), suframa: { ...suframa, bps: 5000 } })).rejects.toThrow(/SUFRAMA/);
    } finally { await db.close(); }
  });
});
