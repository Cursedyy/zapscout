import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { CATALOGO, novoPedido, pedidoSchema } from './mimo-pedido';
import { PEDIDO_MINIMO_LINK } from './mimo-pedido-publico';

// Banco isolado (PGlite): trava dos pedidos da 0014/0064 + SQL preparado do link público.
const sql0014 = readFileSync('drizzle/migrations/0014_mimo_tira_pedido.sql', 'utf8');
const sqlBrindes = readFileSync('docs/migracoes-preparadas/mimo-tira-brindes-envio-separado.sql', 'utf8');
const sqlLink = readFileSync('docs/migracoes-preparadas/mimo-link-publico-pedido.sql', 'utf8');
const sqlAvisoMinimo = readFileSync('docs/migracoes-preparadas/mimo-link-publico-aviso-minimo.sql', 'utf8');
const sqlDados = readFileSync('docs/migracoes-preparadas/mimo-link-publico-dados.sql', 'utf8');

function trecho(fonte: string, inicio: string, fim: string) {
  const a = fonte.indexOf(inicio);
  const b = fonte.indexOf(fim, a);
  if (a < 0 || b < 0) throw new Error(`Trecho não encontrado: ${inicio}`);
  return fonte.slice(a, b + fim.length);
}

const EMPRESA = '00000000-0000-4000-8000-0000000000e1';
const LEAD = '00000000-0000-4000-8000-0000000000a1';
const ATOR = '00000000-0000-4000-8000-0000000000f1';
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const produtos = CATALOGO.slice(0, 2).map(p => ({ ...p, ativo: true, preco: p.preco ?? 10000 }));

async function banco() {
  const db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.empresas(id uuid PRIMARY KEY);
    CREATE TABLE public.mimo_leads(id uuid PRIMARY KEY, empresa_id uuid, nome_empresa text, nome_contato text, responsavel_id uuid);
    CREATE TABLE public.mimo_tira_config(empresa_id uuid PRIMARY KEY, catalogo jsonb NOT NULL DEFAULT '[]');
    CREATE FUNCTION public.tem_papel_empresa(uuid,uuid,text[]) RETURNS boolean LANGUAGE sql AS 'SELECT true';`);
  await db.exec(trecho(sql0014, 'CREATE TABLE public.mimo_tira_pedidos (', '\n);'));
  await db.exec(trecho(sql0014, 'CREATE FUNCTION public.mimo_tira_assinatura_ok', '$$;'));
  await db.exec(trecho(sql0014, 'CREATE FUNCTION public.mimo_tira_transicao_ok', '$$;'));
  await db.exec(sqlBrindes);
  await db.exec('CREATE TRIGGER tira_guard BEFORE INSERT OR UPDATE OR DELETE ON public.mimo_tira_pedidos FOR EACH ROW EXECUTE FUNCTION public.mimo_tira_guard();');
  // O SQL do link usa o enum empresa_papel só na criação do link; aqui o link é inserido direto.
  await db.exec(sqlLink.replace(/::public\.empresa_papel\[\]/g, '::text[]'));
  await db.query('INSERT INTO public.empresas VALUES ($1)', [EMPRESA]);
  await db.query('INSERT INTO public.mimo_leads VALUES ($1,$2,$3,$3,NULL)', [LEAD, EMPRESA, 'Lead sintético']);
  await db.query('INSERT INTO public.mimo_tira_config VALUES ($1,$2::jsonb)', [EMPRESA, JSON.stringify(produtos)]);
  return db;
}

async function link(db: PGlite, token: string) {
  await db.query(
    `INSERT INTO public.mimo_tira_links_pedido(empresa_id,lead_id,token_hash,expira_em,criado_por) VALUES ($1,$2,$3,now()+interval '1 day',$4)`,
    [EMPRESA, LEAD, hash(token), ATOR],
  );
}

describe('pedido pelo link público entra aguardando pagamento', () => {
  it('pedido incompleto, abaixo do mínimo, vai para aguardando pagamento com avisos', async () => {
    const db = await banco();
    try {
      const versaoAnterior = sqlLink.replace(
        /jsonb_build_array\('Abaixo do mínimo de R\$ '[^\n]+(?=; END IF;)/,
        "jsonb_build_array('Abaixo do mínimo de R$ 1.500,00')",
      );
      expect(versaoAnterior).not.toBe(sqlLink);
      await db.exec(versaoAnterior.replace(/::public\.empresa_papel\[\]/g, '::text[]'));
      await db.exec(sqlAvisoMinimo);
      await db.exec(sqlAvisoMinimo);
      await link(db, 'token-1');
      const r = await db.query<{ status: string; documento: { status: string; origem: string; observacoes: string } }>(
        'SELECT status, documento FROM public.mimo_tira_link_enviar($1,$2::jsonb,$3)',
        [hash('token-1'), JSON.stringify({ [produtos[0].codigo]: 1 }), PEDIDO_MINIMO_LINK],
      );
      expect(r.rows[0]?.status).toBe('aguardando_pagamento');
      expect(r.rows[0]?.documento.status).toBe('aguardando_pagamento');
      expect(r.rows[0]?.documento.origem).toBe('link_publico');
      expect(r.rows[0]?.documento.observacoes).toContain('Abaixo do mínimo de R$ 500,00');
      // Link de uso único.
      await expect(
        db.query('SELECT * FROM public.mimo_tira_link_enviar($1,$2::jsonb,$3)', [hash('token-1'), '{}', PEDIDO_MINIMO_LINK]),
      ).rejects.toThrow(/link indisponível/);
    } finally {
      await db.close();
    }
  });

  it('grava os dados do cliente no pedido; dado faltando não gasta o link', async () => {
    const db = await banco();
    try {
      await db.exec(sqlDados);
      await link(db, 'token-2');
      const dados = { razaoSocial: 'Loja Fictícia LTDA', cnpj: '11222333000181', inscricaoEstadual: 'isento', email: 'a@example.com', telefone: '51999990000', cep: '90000000', endereco: 'Rua Teste, 10, Centro, Porto Alegre/RS', suframa: '12345678', formaPagamento: 'cartao' };
      const enviar = (d: object) =>
        db.query<{ status: string; total: number; documento: Record<string, unknown> }>(
          'SELECT status, total::integer AS total, documento FROM public.mimo_tira_link_enviar_dados($1,$2::jsonb,$3,$4::jsonb)',
          [hash('token-2'), JSON.stringify({ [produtos[0].codigo]: 2 }), PEDIDO_MINIMO_LINK, JSON.stringify(d)],
        );
      await expect(enviar({ ...dados, razaoSocial: ' ' })).rejects.toThrow(/dados incompletos/);
      const r = (await enviar(dados)).rows[0];
      expect(r).toMatchObject({ status: 'aguardando_pagamento', total: 2 * produtos[0].preco });
      const { razaoSocial, cnpj, inscricaoEstadual, email, telefone } = dados;
      expect(r.documento).toMatchObject({ origem: 'link_publico', faturamento: { razaoSocial, cnpj, inscricaoEstadual, email, telefone }, destinoCep: dados.cep, endereco: dados.endereco, pagamento: { forma: 'cartao', parcelas: 1 } });
      expect(r.documento.observacoes).toContain('SUFRAMA informada pelo cliente: 12345678');
      // O editor do painel precisa abrir esse documento.
      expect(pedidoSchema.safeParse(r.documento).error?.issues ?? []).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('a exceção vale só para a marca do link em aguardando pagamento', async () => {
    const db = await banco();
    try {
      const item = { id: 'i1', codigo: produtos[0].codigo, nome: produtos[0].nome, unidade: 'Unidade', tipo: 'barrinha', quantidade: 1, precoOriginal: 10000, precoNegociado: 10000, desconto: { modo: 'percentual', valor: 0 }, brinde: false, custoInterno: null, pesoG: null };
      const base = { ...novoPedido(), leadId: LEAD, itens: [item], taxaBps: 0 };
      const inserir = (doc: object, status: string) =>
        db.query(
          'INSERT INTO public.mimo_tira_pedidos(id,empresa_id,lead_id,documento,total,produtos,frete,status) VALUES (gen_random_uuid(),$1,$2,$3::jsonb,10000,10000,0,$4)',
          [EMPRESA, LEAD, JSON.stringify({ ...doc, status }), status],
        );
      // Sem a marca: a trava continua exigindo frete, endereço e cotação.
      await expect(inserir(base, 'aguardando_pagamento')).rejects.toThrow(/pedido incompleto/);
      // Com a marca, mas confirmado: regras normais.
      await expect(inserir({ ...base, origem: 'link_publico' }, 'confirmado')).rejects.toThrow(/pedido incompleto/);
      // Com a marca em aguardando pagamento: aceito.
      await expect(inserir({ ...base, origem: 'link_publico' }, 'aguardando_pagamento')).resolves.toBeTruthy();
    } finally {
      await db.close();
    }
  });
});
