import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const empresa = "10000000-0000-4000-8000-000000000001";
const admin = "20000000-0000-4000-8000-000000000001";
const gestor = "20000000-0000-4000-8000-000000000002";
const vendedor = "20000000-0000-4000-8000-000000000003";
const versao = "a".repeat(64);
const mudancas = [{ itemId: 1, anterior: "5.102", novo: "6.102" }];

it("alteração real de CFOP só no pedido de teste autorizado, uma única vez, com reserva antes do envio", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE FUNCTION auth.uid() RETURNS uuid STABLE LANGUAGE sql AS $$ SELECT nullif(current_setting('app.uid',true),'')::uuid $$;
      CREATE TYPE public.empresa_papel AS ENUM ('administrador','gestor','vendedor','marketing','administrativo');
      CREATE TABLE public.empresas(id uuid PRIMARY KEY,slug text,ativa boolean);
      CREATE TABLE public.empresa_membros(empresa_id uuid,user_id uuid,papel public.empresa_papel,ativo boolean);
      GRANT SELECT ON public.empresas TO authenticated;
      INSERT INTO public.empresas VALUES ('${empresa}','mimo',true);
      INSERT INTO auth.users VALUES ('${admin}'),('${gestor}'),('${vendedor}');
      INSERT INTO public.empresa_membros VALUES ('${empresa}','${admin}','administrador',true),('${empresa}','${gestor}','gestor',true),('${empresa}','${vendedor}','vendedor',true);
    `);
    const base = readFileSync("drizzle/migrations/0007_mimo_base_acesso.sql", "utf8");
    await db.exec(
      base.slice(
        base.indexOf("CREATE OR REPLACE FUNCTION public.empresa_papel_de"),
        base.indexOf("-- empresas: membros leem"),
      ),
    );
    await db.exec(readFileSync("drizzle/migrations/0074_mimo_omie_cfop_pedido_teste.sql", "utf8"));
    let chave = 0;
    const previa = async (pedido: number, user = gestor) =>
      (
        await db.query<{ id: string }>(
          "SELECT public.mimo_omie_preparar($1,$2,$3,$4,$5::jsonb,$6) AS id",
          [
            empresa,
            user,
            pedido,
            versao,
            JSON.stringify(mudancas),
            String(++chave).padStart(64, "0"),
          ],
        )
      ).rows[0].id;
    const autorizar = (pedido: number, user = admin) =>
      db.query("SELECT public.mimo_omie_teste_autorizar($1,$2,$3)", [empresa, user, pedido]);
    const reservar = async (id: string, user = gestor, hash = versao) =>
      (
        await db.query<{ r: string }>(
          "SELECT public.mimo_omie_escrita_reservar($1,$2,$3,$4) AS r",
          [empresa, user, id, hash],
        )
      ).rows[0].r;
    const concluir = async (id: string, resultado: string, detalhe: unknown = [], user = gestor) =>
      (
        await db.query<{ r: boolean }>(
          "SELECT public.mimo_omie_escrita_concluir($1,$2,$3,$4,$5::jsonb) AS r",
          [empresa, user, id, resultado, JSON.stringify(detalhe)],
        )
      ).rows[0].r;
    // service_role não lê a tabela diretamente: a conferência usa o dono do banco.
    const teste = async () => {
      await db.exec("RESET ROLE");
      const r = await db.query<{ pedido_id: number; resultado: string | null; reservado: boolean }>(
        "SELECT pedido_id::int,resultado,reservado_em IS NOT NULL AS reservado FROM public.mimo_omie_escrita_teste",
      );
      await db.exec("SET ROLE service_role");
      return r.rows[0];
    };

    await db.exec("SET ROLE service_role");
    // Sem autorização, nenhuma prévia pode virar escrita.
    const p1 = await previa(500);
    expect(await reservar(p1)).toBe("nao_autorizado");
    // Só administrador autoriza; gestor e vendedor não.
    await expect(autorizar(500, gestor)).rejects.toThrow(/Acesso negado/);
    await expect(autorizar(500, vendedor)).rejects.toThrow(/Acesso negado/);
    await autorizar(500);
    // Outro pedido, outro ator, versão diferente: recusados sem consumir a autorização.
    expect(await reservar(await previa(501))).toBe("nao_autorizado");
    await expect(reservar(p1, admin)).rejects.toThrow(/Acesso negado/);
    expect(await reservar(p1, gestor, "b".repeat(64))).toBe("obsoleta");
    expect(await teste()).toMatchObject({ pedido_id: 500, resultado: null, reservado: false });

    // O Omie recusou: nada foi gravado, a autorização volta a valer com uma prévia nova.
    expect(await reservar(p1)).toBe("reservada");
    expect(await reservar(p1)).toBe("previa_usada");
    expect(await reservar(await previa(500))).toBe("teste_usado");
    expect(await concluir(p1, "recusada", [{ mensagem: "Tag recusada" }])).toBe(true);
    expect(await concluir(p1, "aplicada")).toBe(false);
    const p2 = await previa(500);
    expect(await reservar(p2)).toBe("reservada");
    // Reservado e sem resultado (processo caiu): nada mais é enviado nem reautorizado.
    await expect(autorizar(500)).rejects.toThrow(/Teste ja utilizado/);
    expect(await reservar(await previa(500))).toBe("teste_usado");
    await expect(concluir(p2, "qualquer")).rejects.toThrow(/Resultado invalido/);
    expect(
      await concluir(p2, "divergente", [
        { caminho: "item 1 › imposto.icms.aliquota", antes: "18", depois: "0" },
      ]),
    ).toBe(true);
    // Depois de uma alteração que chegou ao Omie, o teste está gasto.
    await expect(autorizar(777)).rejects.toThrow(/Teste ja utilizado/);
    expect(await reservar(await previa(500))).toBe("teste_usado");
    expect(await teste()).toMatchObject({
      pedido_id: 500,
      resultado: "divergente",
      reservado: true,
    });
    await db.exec("RESET ROLE");
    expect(
      (
        await db.query<{ resultado: string }>(
          "SELECT resultado FROM public.mimo_omie_auditoria WHERE previa_id IN ($1,$2) ORDER BY created_at",
          [p1, p2],
        )
      ).rows.map((r) => r.resultado),
    ).toEqual([
      "previa",
      "escrita_reservada",
      "recusada",
      "previa",
      "escrita_reservada",
      "divergente",
    ]);

    // Navegador: gestão lê o teste, vendedor não, ninguém grava nem chama as funções.
    await db.exec(`SET ROLE authenticated; SELECT set_config('app.uid','${gestor}',false)`);
    expect((await db.query("SELECT 1 FROM public.mimo_omie_escrita_teste")).rows).toHaveLength(1);
    await expect(
      db.query("UPDATE public.mimo_omie_escrita_teste SET resultado=NULL"),
    ).rejects.toThrow(/permission denied/);
    await expect(autorizar(500)).rejects.toThrow(/permission denied/);
    await db.exec(`SELECT set_config('app.uid','${vendedor}',false)`);
    expect((await db.query("SELECT 1 FROM public.mimo_omie_escrita_teste")).rows).toHaveLength(0);
  } finally {
    await db.close();
  }
});
