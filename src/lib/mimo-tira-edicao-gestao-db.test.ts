import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CATALOGO, novoPedido } from "./mimo-pedido";

// Banco isolado (PGlite): trava dos pedidos (0014 + brindes + link público), salvar do canal de venda
// e o patch da edição pela gestão. Dados sintéticos.
const sql0014 = readFileSync("drizzle/migrations/0014_mimo_tira_pedido.sql", "utf8");
const sqlBrindes = readFileSync(
  "docs/migracoes-preparadas/mimo-tira-brindes-envio-separado.sql",
  "utf8",
);
const sqlLink = readFileSync("docs/migracoes-preparadas/mimo-link-publico-pedido.sql", "utf8");
const sqlCanal = readFileSync("docs/migracoes-preparadas/mimo-vendas-por-canal.sql", "utf8");
const sqlPatch = readFileSync("docs/migracoes-preparadas/mimo-tira-edicao-gestao.sql", "utf8");
const semEnum = (s: string) => s.replace(/::public\.empresa_papel\[\]/g, "::text[]");

function trecho(fonte: string, inicio: string, fim: string) {
  const a = fonte.indexOf(inicio);
  const b = fonte.indexOf(fim, a);
  if (a < 0 || b < 0) throw new Error(`Trecho não encontrado: ${inicio}`);
  return fonte.slice(a, b + fim.length);
}

const EMPRESA = "00000000-0000-4000-8000-0000000000e1";
const LEAD = "00000000-0000-4000-8000-0000000000a1";
const ATOR = "00000000-0000-4000-8000-0000000000f1";
const FATURADO = "00000000-0000-4000-8000-0000000000b1";
const CANCELADO = "00000000-0000-4000-8000-0000000000b2";
const produto = { ...CATALOGO[0], ativo: true, preco: CATALOGO[0].preco ?? 10000 };
const item = (quantidade: number) => ({
  id: "i1",
  codigo: produto.codigo,
  nome: produto.nome,
  unidade: "Unidade",
  tipo: "barrinha",
  quantidade,
  precoOriginal: 10000,
  precoNegociado: 10000,
  desconto: { modo: "percentual", valor: 0 },
  brinde: false,
  custoInterno: null,
  pesoG: null,
});
const documento = (status: string, quantidade = 1, observacoes = "") => {
  const p = novoPedido();
  return {
    ...p,
    leadId: LEAD,
    itens: [item(quantidade)],
    status,
    observacoes,
    fretePagador: "cliente",
    canalVenda: "tele_vendas",
    pagamento: { ...p.pagamento, forma: "boleto", taxaBps: 0, faturadoEm: "2026-12-04" },
  };
};

let db: PGlite;
const gestao = (sim: boolean) =>
  db.query(`SELECT set_config('teste.gestao', $1, false)`, [sim ? "on" : "off"]);
const versao = async (id: string) =>
  (
    await db.query<{ versao: number }>("SELECT versao FROM public.mimo_tira_pedidos WHERE id=$1", [
      id,
    ])
  ).rows[0].versao;
const salvar = async (id: string, doc: object) => {
  const v = await versao(id);
  return db.query(
    `SELECT (r).status, (r).versao, (r).total FROM (SELECT public.mimo_tira_salvar($1,$2,$3,$4,$5::jsonb,
       (t->>'total')::bigint,(t->>'produtos')::bigint,(t->>'frete')::bigint) r
       FROM (SELECT public.mimo_tira_totais($5::jsonb) t) x) y`,
    [EMPRESA, ATOR, id, v, JSON.stringify(doc)],
  );
};
const inserir = (id: string, status: string, extra = "") =>
  db.query(
    `INSERT INTO public.mimo_tira_pedidos(id,empresa_id,lead_id,documento,total,produtos,frete,status${extra ? ",cancelado_em,cancelado_por,motivo_cancelamento" : ""})
     SELECT $1,$2,$3,$4::jsonb,(t->>'total')::bigint,(t->>'produtos')::bigint,(t->>'frete')::bigint,$5${extra}
     FROM (SELECT public.mimo_tira_totais($4::jsonb) t) x`,
    [id, EMPRESA, LEAD, JSON.stringify(documento(status)), status],
  );

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.empresas(id uuid PRIMARY KEY);
    CREATE TABLE public.mimo_leads(id uuid PRIMARY KEY, empresa_id uuid, nome_empresa text, nome_contato text, responsavel_id uuid);
    CREATE TABLE public.mimo_tira_config(empresa_id uuid PRIMARY KEY, catalogo jsonb NOT NULL DEFAULT '[]', taxas jsonb);
    CREATE FUNCTION public.tem_papel_empresa(uuid,uuid,text[]) RETURNS boolean LANGUAGE sql AS
      $$ SELECT coalesce(current_setting('teste.gestao', true), '') = 'on' $$;`);
  await db.exec(trecho(sql0014, "CREATE TABLE public.mimo_tira_pedidos (", "\n);"));
  await db.exec(trecho(sql0014, "CREATE FUNCTION public.mimo_tira_assinatura_ok", "$$;"));
  await db.exec(trecho(sql0014, "CREATE FUNCTION public.mimo_tira_transicao_ok", "$$;"));
  await db.exec(sqlBrindes);
  await db.exec(
    "CREATE TRIGGER tira_guard BEFORE INSERT OR UPDATE OR DELETE ON public.mimo_tira_pedidos FOR EACH ROW EXECUTE FUNCTION public.mimo_tira_guard();",
  );
  await db.exec(semEnum(sqlLink));
  // Pronto (frete/cotação) não é o que se testa aqui; ator e versões são do 0014 e ficam simplificados.
  await db.exec(`CREATE OR REPLACE FUNCTION public.mimo_tira_pronto(_d jsonb) RETURNS boolean LANGUAGE sql AS 'SELECT true';
    CREATE FUNCTION public.mimo_tira_ator(uuid,uuid,uuid,boolean) RETURNS text LANGUAGE sql AS $$ SELECT 'x' $$;
    CREATE FUNCTION public.mimo_tira_versionar(p public.mimo_tira_pedidos,uuid,text,jsonb) RETURNS void LANGUAGE sql AS $$ SELECT $$;`);
  await db.exec(sqlCanal);
  await db.exec(semEnum(sqlPatch));
  await db.exec(semEnum(sqlPatch)); // idempotente
  await db.query("INSERT INTO public.empresas VALUES ($1)", [EMPRESA]);
  await db.query("INSERT INTO public.mimo_leads VALUES ($1,$2,$3,$3,NULL)", [
    LEAD,
    EMPRESA,
    "Lead sintético",
  ]);
  await db.query("INSERT INTO public.mimo_tira_config(empresa_id,catalogo) VALUES ($1,$2::jsonb)", [
    EMPRESA,
    JSON.stringify([produto]),
  ]);
  await inserir(FATURADO, "faturado");
  await inserir(CANCELADO, "cancelado", `,now(),'${ATOR}','Cancelado sintético'`);
});
afterAll(() => db?.close());

describe("gestão edita o pedido em qualquer estado", () => {
  it("quem não é gestão continua sem editar pedido faturado", async () => {
    await gestao(false);
    await expect(salvar(FATURADO, documento("faturado", 2))).rejects.toThrow(
      /estado exige ação própria/,
    );
  });

  it("gestão edita o faturado sem mudar o estado; mudar o estado pelo salvar continua bloqueado", async () => {
    await gestao(true);
    await expect(salvar(FATURADO, documento("confirmado", 2))).rejects.toThrow(/edição bloqueada/);
    const r = await salvar(FATURADO, documento("faturado", 2, "Corrigido pela gestão"));
    expect(r.rows[0]).toMatchObject({ status: "faturado", versao: 2, total: 20000 });
  });

  it("fora da RPC (e sem a marca da transação) a trava do faturado continua", async () => {
    await expect(
      db.query(
        `UPDATE public.mimo_tira_pedidos SET documento = documento || '{"observacoes":"x"}' WHERE id=$1`,
        [FATURADO],
      ),
    ).rejects.toThrow(/valores comerciais bloqueados/);
    // A marca vale só para o pedido da transação.
    await expect(
      db.exec(`BEGIN; SELECT set_config('mimo.tira_edicao_gestao', '${CANCELADO}', true);
        UPDATE public.mimo_tira_pedidos SET documento = documento || '{"observacoes":"x"}' WHERE id='${FATURADO}'; COMMIT;`),
    ).rejects.toThrow(/valores comerciais bloqueados/);
    await db.exec("ROLLBACK");
  });

  it("gestão edita até pedido cancelado; os outros não", async () => {
    await gestao(false);
    await expect(salvar(CANCELADO, documento("cancelado", 3))).rejects.toThrow(
      /estado exige ação própria/,
    );
    await gestao(true);
    const r = await salvar(CANCELADO, documento("cancelado", 3));
    expect(r.rows[0]).toMatchObject({ status: "cancelado", total: 30000 });
  });

  it("mudança de estado segue a regra de transição", async () => {
    await expect(
      db.query(
        `UPDATE public.mimo_tira_pedidos SET status='rascunho', documento = documento || '{"status":"rascunho"}' WHERE id=$1`,
        [FATURADO],
      ),
    ).rejects.toThrow(/transição não permitida/);
  });
});
