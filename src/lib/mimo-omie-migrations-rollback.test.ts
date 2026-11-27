import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("aplica e reverte o pacote de migração Omie em banco local", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE TABLE public.empresas(id uuid PRIMARY KEY);
      CREATE TABLE public.mimo_tira_pedidos (
        id uuid PRIMARY KEY, empresa_id uuid, lead_id uuid, versao integer,
        status text, documento jsonb, pix jsonb
      );
      CREATE FUNCTION public.mimo_tira_ator(uuid,uuid,uuid,boolean) RETURNS text LANGUAGE sql AS
        $$ SELECT 'administrador'::text $$;
      CREATE FUNCTION public.mimo_tira_status(uuid,uuid,uuid,integer,text,text,text)
      RETURNS public.mimo_tira_pedidos LANGUAGE sql AS
        $$ UPDATE public.mimo_tira_pedidos SET status=$5, versao=versao+1
          WHERE id=$3 AND versao=$4 RETURNING * $$;
    `);
    await db.exec(readFileSync("docs/migracoes-preparadas/mimo-omie-envio-pedido.sql", "utf8"));
    await db.exec(
      readFileSync("docs/migracoes-preparadas/mimo-omie-faturamento-producao.sql", "utf8"),
    );
    expect(
      (
        await db.query<{ existe: boolean }>(
          "SELECT to_regclass('public.mimo_omie_envios') IS NOT NULL AS existe",
        )
      ).rows,
    ).toEqual([{ existe: true }]);

    await db.exec(
      readFileSync(
        "docs/migracoes-preparadas/mimo-omie-confirmacao-manual-rollback.sql",
        "utf8",
      ),
    );
    expect(
      (
        await db.query<{ existe: boolean }>(
          "SELECT to_regclass('public.mimo_omie_envios') IS NOT NULL AS existe",
        )
      ).rows,
    ).toEqual([{ existe: false }]);
  } finally {
    await db.close();
  }
});
