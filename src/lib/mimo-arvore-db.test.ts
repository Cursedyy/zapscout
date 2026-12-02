import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CANAIS_ARVORE, MODELO_ARVORE, arvoreSchema } from "./mimo-arvore";

// Documento fictício no modelo novo: a função do banco valida linhas, canais e versão.
const dados = arvoreSchema.parse({
  modelo: MODELO_ARVORE,
  nome: "Teste",
  canais: CANAIS_ARVORE.map((canal) => ({
    canal,
    impostos: "0.1",
    fidc: "0",
    logistica: "0",
    comissao: "0",
    rsnf: "0",
    outros: "0",
  })),
  linhas: CANAIS_ARVORE.map((canal) => ({
    codigo: "X001",
    produto: "Produto teste",
    canal,
    custo: "1",
    preco: "3",
    sugerido: null,
    observacao: "",
  })),
  formacao: { uf: "", cliente: "", varejoDireto: null, distribuidor: null, varejoIndireto: null },
});

it("árvore nova: TikTok Shop só passa com a migração 0069, que mantém as demais regras", async () => {
  const db = new PGlite();
  const emp = "10000000-0000-4000-8000-000000000001";
  const admin = "20000000-0000-4000-8000-000000000001",
    vendedor = "20000000-0000-4000-8000-000000000002";
  const como = (id: string) =>
    db.exec(`RESET ROLE; SET request.jwt.claim.sub='${id}'; SET ROLE authenticated;`);
  const salvar = async (id: string | null, versao: number, hash: string | null = null) =>
    (
      await db.query<{ id: string }>(
        "select public.mimo_pricing_salvar($1,$2,$3,'base',$4,$5,$6) id",
        [emp, id, versao, JSON.stringify(dados), hash, hash && "Planilha teste.xlsx"],
      )
    ).rows[0].id;
  try {
    await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.sub',true)::uuid $$;
 GRANT USAGE ON SCHEMA auth,public TO authenticated;CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor','marketing','administrativo');
 CREATE TABLE empresas(id uuid PRIMARY KEY,slug text,ativa boolean);CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel,ativo boolean);
 CREATE TABLE mimo_carteira_unidades(id uuid PRIMARY KEY,empresa_id uuid);
 CREATE FUNCTION tem_papel_empresa(e uuid,u uuid,p empresa_papel[]) RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE AS $$ SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo AND papel=ANY(p)) $$;
 GRANT SELECT ON empresas TO authenticated;
 INSERT INTO empresas VALUES('${emp}','mimo',true);
 INSERT INTO auth.users VALUES ('${admin}'),('${vendedor}');
 INSERT INTO empresa_membros VALUES ('${emp}','${admin}','administrador',true),('${emp}','${vendedor}','vendedor',true);`);
    await db.exec(readFileSync("docs/migracoes-preparadas/mimo-pricing.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0021_mimo_pricing_utf8.sql", "utf8"));
    await como(admin);
    await expect(salvar(null, 0)).rejects.toThrow("SKU/canal inválido");

    await db.exec("RESET ROLE");
    await db.exec(readFileSync("drizzle/migrations/0069_mimo_arvore_tiktok_shop.sql", "utf8"));
    await como(admin);
    const id = await salvar(null, 0, "hash-planilha");
    await expect(salvar(id, 1, "hash-planilha")).rejects.toThrow("Arquivo já importado");
    await salvar(id, 1);
    await expect(salvar(id, 1)).rejects.toThrow("Estudo alterado");
    const salvo = await db.query<{ dados: { modelo: number; linhas: unknown[] } }>(
      "select dados from mimo_pricing_documentos",
    );
    expect(salvo.rows[0].dados.modelo).toBe(MODELO_ARVORE);
    expect(salvo.rows[0].dados.linhas).toHaveLength(6);
    await como(vendedor);
    await expect(salvar(id, 2)).rejects.toThrow("Acesso negado");
    expect((await db.query("select * from mimo_pricing_documentos")).rows).toHaveLength(0);
  } finally {
    await db.close();
  }
}, 60000);
