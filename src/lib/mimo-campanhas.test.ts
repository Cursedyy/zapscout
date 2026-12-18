import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { arteDaRede, campanhaMimoSchema, redesSemArte, situacaoCampanha } from "./mimo-campanhas";

const campanha = {
  nome: "Promoção de novembro",
  inicio: "2026-11-01",
  fim: "2026-11-30",
  produtos: "Kit comercial",
  condicoes: "R$ 99,00 à vista",
  status: "publicada" as const,
};
it("valida vigência real, condições para publicar e versão ao editar", () => {
  expect(campanhaMimoSchema.safeParse(campanha).success).toBe(true);
  for (const dados of [
    { ...campanha, fim: "2026-10-31" },
    { ...campanha, inicio: "2026-02-30" },
    { ...campanha, condicoes: "" },
    { ...campanha, id: "30000000-0000-4000-8000-000000000001" },
  ])
    expect(campanhaMimoSchema.safeParse(dados).success).toBe(false);
  expect(
    campanhaMimoSchema.safeParse({ ...campanha, status: "rascunho", produtos: "", condicoes: "" })
      .success,
  ).toBe(true);
});
it("inclui os dois dias da vigência e distingue campanhas programadas e encerradas", () => {
  expect(situacaoCampanha(campanha, "2026-10-31")).toBe("Programada");
  expect(situacaoCampanha(campanha, "2026-11-01")).toBe("Em vigor");
  expect(situacaoCampanha(campanha, "2026-11-30")).toBe("Em vigor");
  expect(situacaoCampanha(campanha, "2026-12-01")).toBe("Encerrada");
});
it("escolhe a arte da rede, depois a geral, só em campanha publicada e em vigor", () => {
  const arte = (nome: string, path: string) => ({ nome, path });
  const c = (
    inicio: string,
    fim: string,
    imagens: ReturnType<typeof arte>[],
    status = "publicada",
  ) => ({ nome: "C", status: status as "publicada", inicio, fim, imagens });
  const jan = c("2027-01-01", "2027-01-31", [arte("Geral", "g"), arte("Cia da Saúde", "cia")]);
  const dia = "2027-01-04";
  expect(arteDaRede([jan], "CIA DA SAUDE ", dia)?.path).toBe("cia");
  expect(arteDaRede([jan], "Bio Mundo", dia)?.path).toBe("g");
  expect(arteDaRede([jan], "", dia)?.path).toBe("g");
  expect(arteDaRede([jan], "Bio Mundo", "2027-02-01")).toBeNull();
  expect(arteDaRede([{ ...jan, status: "rascunho" }], "Bio Mundo", dia)).toBeNull();
  // A arte própria, mesmo em outra campanha, vale mais que a geral mais recente.
  const nova = c("2027-01-03", "2027-01-10", [arte("Geral", "g2")]);
  expect(arteDaRede([jan, nova], "Cia da Saúde", dia)?.path).toBe("cia");
  expect(arteDaRede([jan, nova], "Fitland", dia)?.path).toBe("g2");
  const soCia = c("2027-01-01", "2027-01-31", [arte("Cia da Saúde", "cia")]);
  expect(redesSemArte([soCia], ["Fitland", "Fitland", "", "Cia da Saúde"], dia)).toEqual([
    "Fitland",
    "lojas sem rede",
  ]);
});
it("aceita uma arte só por rede", () => {
  const u = "10000000-0000-4000-8000-000000000001";
  const a = (nome: string) => ({ nome, path: `${u}/${u}/${u}.png` });
  const ok = (imagens: unknown) => campanhaMimoSchema.safeParse({ ...campanha, imagens }).success;
  expect(ok([a("Geral"), a("Fitland")])).toBe(true);
  expect(ok([a("Fitland"), a("FITLAND")])).toBe(false);
  expect(ok([{ nome: "Geral", path: "outra/pasta.png" }])).toBe(false);
});
describe("campanhas: permissões no PostgreSQL", () => {
  it("isola empresas, protege rascunhos, impede escrita de vendedor e preserva edição concorrente", async () => {
    const db = new PGlite();
    const empresa = "10000000-0000-4000-8000-000000000001",
      outra = "10000000-0000-4000-8000-000000000002";
    const admin = "20000000-0000-4000-8000-000000000001",
      vendedor = "20000000-0000-4000-8000-000000000002",
      externo = "20000000-0000-4000-8000-000000000003";
    const user = (id: string) =>
      db.exec(`RESET ROLE; SET request.jwt.claim.sub='${id}'; SET ROLE authenticated;`);
    try {
      await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
        CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.sub',true)::uuid $$;
        GRANT USAGE ON SCHEMA public,auth TO authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
        CREATE TYPE public.empresa_papel AS ENUM('administrador','gestor','marketing','vendedor');
        CREATE TABLE public.empresas(id uuid PRIMARY KEY,slug text,ativa boolean); CREATE TABLE public.empresa_membros(empresa_id uuid,user_id uuid,papel public.empresa_papel,ativo boolean);
        CREATE FUNCTION public.is_membro_empresa(e uuid,u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.empresa_membros WHERE empresa_id=e AND user_id=u AND ativo) $$;
        CREATE FUNCTION public.tem_papel_empresa(e uuid,u uuid,p public.empresa_papel[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.empresa_membros WHERE empresa_id=e AND user_id=u AND ativo AND papel=ANY(p)) $$;
        GRANT SELECT ON public.empresas TO authenticated;
        INSERT INTO auth.users VALUES('${admin}'),('${vendedor}'),('${externo}');
        INSERT INTO public.empresas VALUES('${empresa}','mimo',true),('${outra}','outra',true);
        INSERT INTO public.empresa_membros VALUES('${empresa}','${admin}','administrador',true),('${empresa}','${vendedor}','vendedor',true),('${outra}','${externo}','administrador',true);`);
      await db.exec(
        readFileSync("docs/migracoes-preparadas/mimo-campanhas-comerciais.sql", "utf8"),
      );
      await user(admin);
      const insert = `INSERT INTO public.mimo_campanhas_comerciais(empresa_id,nome,inicio,fim,produtos,condicoes,status) VALUES($1,'Promoção','2026-11-01','2026-11-30','Kit','R$ 99',$2) RETURNING id`;
      const id = (await db.query<{ id: string }>(insert, [empresa, "publicada"])).rows[0].id;
      await db.query(insert, [empresa, "rascunho"]);
      await user(vendedor);
      expect((await db.query("SELECT * FROM public.mimo_campanhas_comerciais")).rows).toHaveLength(
        1,
      );
      await expect(db.query(insert, [empresa, "publicada"])).rejects.toThrow();
      expect(
        (await db.query("UPDATE public.mimo_campanhas_comerciais SET nome='Alterada' RETURNING id"))
          .rows,
      ).toHaveLength(0);
      await user(externo);
      expect((await db.query("SELECT * FROM public.mimo_campanhas_comerciais")).rows).toHaveLength(
        0,
      );
      await expect(db.query(insert, [outra, "publicada"])).rejects.toThrow();
      await user(admin);
      const atualizado = await db.query<{ versao: number; updated_by: string }>(
        "UPDATE public.mimo_campanhas_comerciais SET nome='Atualizada' WHERE id=$1 AND versao=1 RETURNING versao,updated_by",
        [id],
      );
      expect(atualizado.rows[0]).toEqual({ versao: 2, updated_by: admin });
      expect(
        (
          await db.query(
            "UPDATE public.mimo_campanhas_comerciais SET nome='Obsoleta' WHERE id=$1 AND versao=1 RETURNING id",
            [id],
          )
        ).rows,
      ).toHaveLength(0);
      await expect(
        db.query("UPDATE public.mimo_campanhas_comerciais SET empresa_id=$1 WHERE id=$2", [
          outra,
          id,
        ]),
      ).rejects.toThrow();
      await expect(
        db.query("UPDATE public.mimo_campanhas_comerciais SET fim='2026-10-01' WHERE id=$1", [id]),
      ).rejects.toThrow();
      await expect(db.query("DELETE FROM public.mimo_campanhas_comerciais")).rejects.toThrow();
    } finally {
      await db.close();
    }
  }, 60000);
});
