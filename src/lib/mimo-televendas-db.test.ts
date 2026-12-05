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
const sqlTele = readFileSync("docs/migracoes-preparadas/mimo-televendas.sql", "utf8");
async function setup(antesSql = "", aplicar = true) {
  const db = new PGlite();
  await db.exec(
    `create role anon;create role authenticated;create role service_role bypassrls;create table empresas(id uuid primary key,slug text,ativa boolean);create table empresa_membros(empresa_id uuid,user_id uuid,papel text,ativo boolean);create schema auth;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;create type empresa_papel as enum ('administrador','gestor','vendedor');create function tem_papel_empresa(uuid,uuid,empresa_papel[]) returns boolean language sql stable security definer as $$select exists(select 1 from empresa_membros where empresa_id=$1 and user_id=$2 and ativo and papel::empresa_papel=any($3))$$;grant select on empresas to authenticated;insert into empresas values('${empresa}','mimo',true);insert into empresa_membros values('${empresa}','${ator}','gestor',true),('${empresa}','${vendedor}','vendedor',true);`,
  );
  if (antesSql) await db.exec(antesSql);
  if (aplicar) await db.exec(sqlTele);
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

const defaultsCloud = `
 create role sandbox_exec login bypassrls;
 create role dre_grupo_tecnico;
 grant dre_grupo_tecnico to sandbox_exec;
 grant usage on schema public to sandbox_exec;
 alter default privileges in schema public grant select,insert on tables to sandbox_exec;
 alter default privileges in schema public grant all on tables to dre_grupo_tecnico;
 alter default privileges in schema public grant execute on functions to sandbox_exec,dre_grupo_tecnico;
 create table public.objeto_fora_dre(id integer);
 create function public.funcao_fora_dre() returns integer language sql as $$select 1$$;
`;
it("defaults Cloud e grupo herdado são removidos somente dos quatro objetos DRE", async () => {
  const db = await setup(defaultsCloud, false);
  try {
    const defaultsAntes = await db.query(
      "select defaclobjtype,defaclacl::text from pg_default_acl order by oid",
    );
    await db.exec(sqlTele);
    expect(
      await db.query("select defaclobjtype,defaclacl::text from pg_default_acl order by oid"),
    ).toEqual(defaultsAntes);
    const tabelas = ["mimo_televendas_meses", "mimo_televendas_historico"];
    const funcoes = [
      "mimo_televendas_gravar(uuid,uuid,date,integer,text,jsonb)",
      "mimo_televendas_verificar(jsonb,jsonb,date,boolean)",
    ];
    // Compare the effective privilege matrix, including defaults inherited through a group.
    for (const papel of [
      "sandbox_exec",
      "dre_grupo_tecnico",
      "anon",
      "authenticated",
      "service_role",
    ]) {
      for (const tabela of tabelas) {
        const r = await db.query<{ ler: boolean; gravar: boolean }>(
          "select has_table_privilege($1,$2,'SELECT') ler,has_table_privilege($1,$2,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') gravar",
          [papel, `public.${tabela}`],
        );
        expect(r.rows[0]).toEqual({
          ler: ["authenticated", "service_role"].includes(papel),
          gravar: false,
        });
      }
      for (const funcao of funcoes) {
        const r = await db.query<{ executar: boolean }>(
          "select has_function_privilege($1,$2,'EXECUTE') executar",
          [papel, `public.${funcao}`],
        );
        expect(r.rows[0].executar).toBe(
          papel === "service_role" && funcao.startsWith("mimo_televendas_gravar"),
        );
      }
    }
    const acl = await db.query<{ objeto: string; papel: string; privilegio: string }>(`
      select c.relname objeto,r.rolname papel,a.privilege_type privilegio from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee
      where c.oid in ('mimo_televendas_meses'::regclass,'mimo_televendas_historico'::regclass) and a.grantee<>c.relowner order by 1,2,3`);
    expect(acl.rows).toHaveLength(4);
    expect(
      acl.rows.every(
        (a) => a.privilegio === "SELECT" && ["authenticated", "service_role"].includes(a.papel),
      ),
    ).toBe(true);
    const intacto = await db.query<{
      ler: boolean;
      gravar: boolean;
      executar: boolean;
      herda: boolean;
      bypass: boolean;
    }>(
      `select has_table_privilege('sandbox_exec','objeto_fora_dre','SELECT') ler,has_table_privilege('sandbox_exec','objeto_fora_dre','INSERT') gravar,has_function_privilege('sandbox_exec','funcao_fora_dre()','EXECUTE') executar,pg_has_role('sandbox_exec','dre_grupo_tecnico','MEMBER') herda,(select rolbypassrls from pg_roles where rolname='sandbox_exec') bypass`,
    );
    expect(intacto.rows[0]).toEqual({
      ler: true,
      gravar: true,
      executar: true,
      herda: true,
      bypass: true,
    });

    await db.exec("set role service_role");
    const dados = { documento: completo(), metas: {}, fonte: "Financeiro sintético" };
    await gravar(db, 0, "salvar", dados);
    await expect(gravar(db, 0, "salvar", dados)).rejects.toThrow(/Versao/);
    await gravar(db, 1, "validar", {
      responsavelFinanceiro: "Pessoa sintética",
      comprovacao: "Referência sintética",
      operacional: montarOperacionalTelevendas("2001-02-01", [], [], []),
    });
    const fotografiaValidada = await db.query(
      "select registro from mimo_televendas_historico where versao=2",
    );
    await gravar(db, 2, "salvar", { ...dados, motivo: "Revisão sintética" });
    expect(await db.query("select registro from mimo_televendas_historico where versao=2")).toEqual(
      fotografiaValidada,
    );
    expect((await db.query("select * from mimo_televendas_historico")).rows).toHaveLength(3);
    for (const papel of ["sandbox_exec", "anon", "authenticated", "service_role"]) {
      await db.exec(`reset role;set role ${papel}`);
      for (const tabela of tabelas) {
        await expect(db.exec(`insert into ${tabela} default values`)).rejects.toThrow(
          /permission denied/,
        );
        await expect(db.exec(`update ${tabela} set versao=99`)).rejects.toThrow(
          /permission denied/,
        );
        await expect(db.exec(`delete from ${tabela}`)).rejects.toThrow(/permission denied/);
        if (["sandbox_exec", "anon"].includes(papel))
          await expect(db.query(`select * from ${tabela}`)).rejects.toThrow(/permission denied/);
      }
      await expect(
        db.query("select mimo_televendas_verificar('{}','{}','2001-02-01',false)"),
      ).rejects.toThrow(/permission denied/);
      if (papel !== "service_role")
        await expect(gravar(db, 3, "salvar", dados)).rejects.toThrow(/permission denied/);
    }
    await db.exec(`reset role;set role authenticated;set test.actor='${ator}'`);
    expect((await db.query("select * from mimo_televendas_meses")).rows).toHaveLength(1);
    await db.exec(`set test.actor='${vendedor}'`);
    expect((await db.query("select * from mimo_televendas_meses")).rows).toEqual([]);
    await db.exec(
      "reset role;update empresa_membros set papel='administrador' where papel='gestor';set role service_role",
    );
    expect((await gravar(db, 3, "salvar", dados)).rows[0].versao).toBe(4);
  } finally {
    await db.close();
  }
});

it.each(["authenticated", "service_role", "pg_read_all_data", "pg_write_all_data", "postgres"])(
  "recusa herança privilegiada via %s sem mudar o grafo global",
  async (papel) => {
    const db = await setup(
      `create role sandbox_exec login noinherit bypassrls;grant ${papel} to sandbox_exec;`,
      false,
    );
    try {
      await expect(db.exec(sqlTele)).rejects.toThrow(/sandbox_exec alcanca/);
      await db.exec("rollback");
      expect(
        (
          await db.query<{ existe: string | null }>(
            "select to_regclass('public.mimo_televendas_meses')::text existe",
          )
        ).rows[0].existe,
      ).toBeNull();
      expect(
        (
          await db.query<{ membro: boolean }>(
            "select pg_has_role('sandbox_exec',$1,'MEMBER') membro",
            [papel],
          )
        ).rows[0].membro,
      ).toBe(true);
    } finally {
      await db.close();
    }
  },
);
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
