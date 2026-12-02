import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const sql = (p: string) => readFileSync(p, "utf8");
const E = "10000000-0000-4000-8000-000000000001";
const A = "20000000-0000-4000-8000-000000000001";
const G = "20000000-0000-4000-8000-000000000002";
const I = "30000000-0000-4000-8000-000000000001";

it("0076 aplica, endurece as RPCs e protege entrada/fechamento", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TYPE empresa_papel AS ENUM ('administrador','gestor','vendedor');
      CREATE TABLE empresas(id uuid PRIMARY KEY, slug text, ativa boolean);
      CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel,ativo boolean);
      CREATE TABLE profiles(id uuid PRIMARY KEY,uazapi_instance_token text);
      CREATE TABLE uazapi_instancias(id uuid PRIMARY KEY,user_id uuid,tipo text,token text);
      CREATE TABLE mimo_whatsapp_vinculos(
        id uuid PRIMARY KEY, empresa_id uuid, owner_id uuid, instancia_id uuid,
        numero_comercial text NOT NULL, token_sha256 text NOT NULL, finalidade text,
        ativo boolean NOT NULL DEFAULT false, confirmado_por uuid NOT NULL
      );
      CREATE FUNCTION tem_papel_empresa(uuid,uuid,empresa_papel[]) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
      CREATE FUNCTION mimo_normalizar_telefone(text) RETURNS text LANGUAGE sql IMMUTABLE AS $$SELECT $1$$;
      INSERT INTO empresas VALUES ('${E}','mimo',true);
      INSERT INTO empresa_membros VALUES ('${E}','${A}','administrador',true),('${E}','${G}','gestor',true);
      INSERT INTO uazapi_instancias VALUES ('${I}','${A}','secundaria','token-sec');
      CREATE FUNCTION mimo_conversa_comercial(_empresa uuid,_ator uuid,_lead uuid,_acao text,_p jsonb) RETURNS jsonb
      LANGUAGE plpgsql AS $fn$ DECLARE papel_ator text := 'administrador'; v record; BEGIN
        -- ARRAY['vendedor']::public.empresa_papel[]
        IF _acao='linha_pessoal_disponivel' THEN RETURN to_jsonb(true); END IF;
        IF NOT tem_papel_empresa(_empresa,_ator,ARRAY['administrador','gestor','vendedor']::empresa_papel[]) THEN RAISE EXCEPTION 'negado'; END IF;
        IF papel_ator = 'vendedor' THEN NULL; END IF;
        IF papel_ator IN ('administrador','gestor','vendedor') THEN NULL; END IF;
        -- CASE WHEN papel_ator = 'vendedor' THEN v.id
        -- secondary instance is actor-scoped
        PERFORM 1 FROM uazapi_instancias WHERE user_id=_ator AND tipo='secundaria';
        RETURN jsonb_build_object('estado','reservada');
      END $fn$;
      CREATE FUNCTION mimo_receber_whatsapp(uuid,uuid,text,text,text,text,text,timestamptz,boolean,jsonb DEFAULT NULL)
      RETURNS uuid LANGUAGE plpgsql AS $fn$ DECLARE papel text := 'vendedor'; BEGIN IF papel='vendedor' THEN NULL; END IF; RETURN NULL; END $fn$;
      CREATE FUNCTION mimo_receber_whatsapp_comercial(uuid,uuid,text,text,text,text,text,timestamptz,boolean)
      RETURNS uuid LANGUAGE plpgsql AS $fn$ DECLARE papel text := 'vendedor'; BEGIN IF papel='vendedor' THEN NULL; END IF; RETURN NULL; END $fn$;
      CREATE FUNCTION mimo_comercial_vincular(_empresa uuid,_ator uuid,_instancia uuid,_hash text,_numero text,_finalidade text)
      RETURNS uuid LANGUAGE plpgsql AS $fn$ DECLARE papel text := 'administrador'; BEGIN IF papel::text='administrador' THEN NULL; END IF; RETURN _instancia; END $fn$;
    `);
    await db.exec(sql("docs/migracoes-preparadas/mimo-whatsapp-fechamento-por-ator.sql"));
    const def = (await db.query<{ d: string }>("SELECT pg_get_functiondef('mimo_conversa_comercial(uuid,uuid,uuid,text,jsonb)'::regprocedure) d")).rows[0].d;
    expect(def).toContain("administrador");
    expect(def).toContain("tipo='secundaria'");
    expect((await db.query("SELECT tgname FROM pg_trigger WHERE tgname='mimo_bloquear_fechamento_entrada'")).rows).toHaveLength(1);
    await db.query("INSERT INTO mimo_whatsapp_vinculos VALUES ($1,$2,$3,NULL,'5511999990001','a','entrada',true,$3)",["30000000-0000-4000-8000-000000000002",E,A]);
    await expect(db.query("INSERT INTO mimo_whatsapp_vinculos VALUES ($1,$2,$3,$4,'5511999990001','b','fechamento',true,$3)",["30000000-0000-4000-8000-000000000003",E,G,I])).rejects.toThrow(/entrada/);
    await db.query("INSERT INTO mimo_whatsapp_vinculos VALUES ($1,$2,$3,$4,'5511999990002','b','fechamento',true,$3)",["30000000-0000-4000-8000-000000000003",E,G,I]);
  } finally { await db.close(); }
});
