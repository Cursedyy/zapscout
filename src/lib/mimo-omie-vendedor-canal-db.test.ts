import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Banco isolado (PGlite) com a migração 0082: canal de cada vendedor do Omie. Dados sintéticos.
it("0082: só administração/gestão grava o canal do vendedor, com histórico, e lê pela RLS", async () => {
  const db = new PGlite();
  const emp = "10000000-0000-4000-8000-000000000001";
  const outra = "10000000-0000-4000-8000-000000000002";
  const admin = "20000000-0000-4000-8000-000000000001",
    gestor = "20000000-0000-4000-8000-000000000002",
    vendedor = "20000000-0000-4000-8000-000000000003";
  const como = (id: string) =>
    db.exec(`RESET ROLE; SET request.jwt.claim.sub='${id}'; SET ROLE authenticated;`);
  const definir = (empresa: string, codigo: number, canal: string | null) =>
    db.query("select public.mimo_omie_vendedor_canal_definir($1,$2,$3,$4)", [empresa, codigo, "Vendedor", canal]);
  const canais = async () =>
    (await db.query<{ vendedor_codigo: string; canal: string }>(
      "select vendedor_codigo::text, canal from mimo_omie_vendedor_canal order by vendedor_codigo",
    )).rows.map((r) => [Number(r.vendedor_codigo), r.canal]);
  try {
    await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.sub',true)::uuid $$;
 GRANT USAGE ON SCHEMA auth,public TO authenticated;CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor','marketing','administrativo');
 CREATE TABLE empresas(id uuid PRIMARY KEY,slug text,ativa boolean);CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel,ativo boolean);
 CREATE FUNCTION tem_papel_empresa(e uuid,u uuid,p empresa_papel[]) RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE AS $$ SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo AND papel=ANY(p)) $$;
 INSERT INTO empresas VALUES('${emp}','mimo',true),('${outra}','outra',true);
 INSERT INTO empresa_membros VALUES ('${emp}','${admin}','administrador',true),('${emp}','${gestor}','gestor',true),('${emp}','${vendedor}','vendedor',true),('${outra}','${admin}','administrador',true);`);
    const sql = readFileSync("drizzle/migrations/0082_mimo_omie_vendedor_canal.sql", "utf8");
    await db.exec(sql);
    await db.exec(sql); // idempotente

    await como(admin);
    await definir(emp, 4100745497, "venda_direta");
    await definir(emp, 4157829862, "venda_indireta");
    await definir(emp, 4157829862, "tele_vendas");
    await como(gestor);
    await definir(emp, 4125767177, "ignorar");
    await definir(emp, 4125767177, null);
    await expect(definir(emp, 1, "ecommerce")).rejects.toThrow("Valor inválido");
    await expect(definir(emp, 0, "venda_direta")).rejects.toThrow("Valor inválido");
    expect(await canais()).toEqual([[4100745497, "venda_direta"], [4157829862, "tele_vendas"]]);

    await como(vendedor);
    await expect(definir(emp, 4100745497, "venda_indireta")).rejects.toThrow("Acesso negado");
    expect(await canais()).toEqual([]);
    await expect(db.query("insert into mimo_omie_vendedor_canal(empresa_id,vendedor_codigo,canal) values ($1,9,'venda_direta')", [emp])).rejects.toThrow();

    // Empresa que não é a MiMo: recusada mesmo para quem é administrador nela.
    await como(admin);
    await expect(definir(outra, 9, "venda_direta")).rejects.toThrow("Acesso negado");

    await db.exec("RESET ROLE");
    const hist = await db.query<{ canal: string | null }>("select canal from mimo_omie_vendedor_canal_historico order by id");
    expect(hist.rows.map((r) => r.canal)).toEqual(["venda_direta", "venda_indireta", "tele_vendas", "ignorar", null]);
  } finally {
    await db.close();
  }
}, 60000);
