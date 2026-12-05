import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";
import {
  documentoDreVazio,
  ENTRADAS_DRE,
  METAS_PERCENTUAIS_DRE,
  TRIBUTOS_DRE,
} from "./mimo-televendas-dre";
import { montarOperacionalTelevendas } from "./mimo-televendas";
const empresa = "00000000-0000-0000-0000-000000000001",
  ator = "00000000-0000-0000-0000-000000000002",
  vendedor = "00000000-0000-0000-0000-000000000003";
async function setup() {
  const db = new PGlite();
  await db.exec(
    `create role anon;create role authenticated;create role service_role bypassrls;create table empresas(id uuid primary key,slug text,ativa boolean);create table empresa_membros(empresa_id uuid,user_id uuid,papel text,ativo boolean);create schema auth;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;create type empresa_papel as enum ('administrador','gestor','vendedor');create function tem_papel_empresa(uuid,uuid,empresa_papel[]) returns boolean language sql stable security definer as $$select exists(select 1 from empresa_membros where empresa_id=$1 and user_id=$2 and ativo and papel::empresa_papel=any($3))$$;grant select on empresas to authenticated;insert into empresas values('${empresa}','mimo',true);insert into empresa_membros values('${empresa}','${ator}','gestor',true),('${empresa}','${vendedor}','vendedor',true);`,
  );
  await db.exec(readFileSync("docs/migracoes-preparadas/mimo-televendas.sql", "utf8"));
  return db;
}
function completo() {
  const d = documentoDreVazio("2001-02-01");
  for (const l of [d.orcado, d.realizado]) {
    for (const k of ENTRADAS_DRE) l.valores[k] = "0";
    for (const k of METAS_PERCENTUAIS_DRE) l.metasPercentuais[k] = "0";
    for (const k of TRIBUTOS_DRE) l.tributos[k] = { taxa: null, apurado: "0" };
    l.clientes = 0;
    l.margemAntesDeducoes = "0";
  }
  return d;
}
const gravar = (db: PGlite, versao: number, acao: string, dados: unknown, user = ator) =>
  db.query<{ versao: number; estado: string }>(
    "select * from mimo_televendas_gravar($1,$2,'2001-02-01',$3,$4,$5::jsonb)",
    [empresa, user, versao, acao, JSON.stringify(dados)],
  );
it("SQL executável: versões, validação explícita e histórico preservado", async () => {
  const db = await setup();
  try {
    const dados = { documento: completo(), metas: {}, fonte: "Financeiro sintético" };
    await db.exec("set role service_role");
    expect((await gravar(db, 0, "salvar", dados)).rows[0].versao).toBe(1);
    await expect(gravar(db, 0, "salvar", dados)).rejects.toThrow(/Versao/);
    await expect(gravar(db, 1, "validar", {})).rejects.toThrow(/Comprovacao/);
    const validacao = {
      responsavelFinanceiro: "Pessoa de teste",
      comprovacao: "Referência sintética",
      operacional: montarOperacionalTelevendas("2001-02-01", [], [], []),
    };
    expect((await gravar(db, 1, "validar", validacao)).rows[0].estado).toBe("validado");
    await expect(gravar(db, 2, "salvar", dados)).rejects.toThrow(/motivo/);
    expect(
      (await gravar(db, 2, "salvar", { ...dados, motivo: "Correção sintética" })).rows[0].versao,
    ).toBe(3);
    const h = await db.query<{ registro: { estado: string; comprovacao: string } }>(
      "select registro from mimo_televendas_historico where versao=2",
    );
    expect(h.rows[0].registro.estado).toBe("validado");
    expect(h.rows[0].registro.comprovacao).toBe(validacao.comprovacao);
    await expect(db.exec("delete from mimo_televendas_historico")).rejects.toThrow(
      /permission denied/,
    );
    await expect(db.exec("update mimo_televendas_meses set versao=99")).rejects.toThrow(
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});
it("SQL nega outros papéis, leitura de custos, escrita direta e entradas incompletas", async () => {
  const db = await setup();
  try {
    const dados = { documento: completo(), metas: {}, fonte: "Financeiro sintético" };
    await expect(gravar(db, 0, "salvar", dados, vendedor)).rejects.toThrow(/Acesso/);
    await expect(gravar(db, 0, "salvar", { ...dados, documento: [] })).rejects.toThrow(/Documento/);
    const negativo = completo();
    negativo.realizado.valores.cmv = "-1";
    await expect(gravar(db, 0, "salvar", { ...dados, documento: negativo })).rejects.toThrow(
      /Valor/,
    );
    await gravar(db, 0, "salvar", { ...dados, documento: documentoDreVazio("2001-02-01") });
    await expect(gravar(db, 1, "validar", {})).rejects.toThrow(/incompleta/);
    await db.exec(`set role authenticated;set test.actor='${vendedor}'`);
    expect((await db.query("select * from mimo_televendas_meses")).rows).toEqual([]);
    expect((await db.query("select * from mimo_televendas_historico")).rows).toEqual([]);
    await expect(gravar(db, 1, "salvar", dados)).rejects.toThrow(/permission denied/);
    await db.exec(`set test.actor='${ator}'`);
    expect((await db.query("select * from mimo_televendas_meses")).rows).toHaveLength(1);
    const outraEmpresa = "00000000-0000-0000-0000-000000000004";
    const outroGestor = "00000000-0000-0000-0000-000000000005";
    await db.exec(
      `reset role;insert into empresas values('${outraEmpresa}','outra',true);insert into empresa_membros values('${outraEmpresa}','${outroGestor}','gestor',true)`,
    );
    await expect(gravar(db, 1, "salvar", dados, outroGestor)).rejects.toThrow(/Acesso/);
    await db.exec(`set role authenticated;set test.actor='${outroGestor}'`);
    expect((await db.query("select * from mimo_televendas_meses")).rows).toEqual([]);
    expect((await db.query("select * from mimo_televendas_historico")).rows).toEqual([]);
    await db.exec("reset role;update empresa_membros set ativo=false");
    await expect(gravar(db, 1, "salvar", dados)).rejects.toThrow(/Acesso/);
  } finally {
    await db.close();
  }
});
