import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("0079: auditoria do agente é só inclusão, por empresa, escrita por gestão e lida por gestão", async () => {
  const db = new PGlite();
  const e = "10000000-0000-4000-8000-000000000001",
    outra = "10000000-0000-4000-8000-000000000002",
    adm = "20000000-0000-4000-8000-000000000001",
    vend = "20000000-0000-4000-8000-000000000002",
    conv = "30000000-0000-4000-8000-000000000001",
    convOutra = "30000000-0000-4000-8000-000000000002";
  try {
    await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;CREATE SCHEMA auth;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('app.uid',true),'')::uuid$$;
 CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor','marketing','administrativo');
 CREATE TABLE empresas(id uuid PRIMARY KEY,slug text,ativa boolean);
 CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel,ativo boolean);
 CREATE FUNCTION tem_papel_empresa(e uuid,u uuid,p empresa_papel[]) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo AND papel=ANY(p))$$;
 CREATE TABLE mimo_agente_conversas(id uuid PRIMARY KEY,empresa_id uuid NOT NULL);
 INSERT INTO empresas VALUES('${e}','mimo',true),('${outra}','outra',true);
 INSERT INTO empresa_membros VALUES('${e}','${adm}','administrador',true),('${e}','${vend}','vendedor',true);
 INSERT INTO mimo_agente_conversas VALUES('${conv}','${e}'),('${convOutra}','${outra}');
 GRANT USAGE ON SCHEMA public,auth TO authenticated,service_role;`);
    const sql = readFileSync("drizzle/migrations/0079_mimo_agente_auditoria.sql", "utf8");
    await db.exec(sql);
    await db.exec(sql); // idempotent
    const iniciar = (ator: string) =>
      db.query<{ id: string }>(
        "SELECT mimo_agente_auditoria_iniciar($1,$2,'2026-11-27T03:00Z','2026-12-03T15:00Z',3,3) id",
        [e, ator],
      );
    await expect(iniciar(vend)).rejects.toThrow("Acesso negado");
    const aud = (await iniciar(adm)).rows[0].id;
    const item = (c: string) =>
      JSON.stringify([
        {
          conversa_id: c,
          oportunidade: "alta",
          avaliacao: "modelo",
          motivo: "Quer revender",
          proxima_acao: "Ligar",
          sinais: ["parada_tecnica", "interesse_comercial"],
          estado: "humano",
          motivo_conversa: "limite_de_uso",
          etapa: "perdido",
          ultima_mensagem_em: "2026-12-02T12:00:00Z",
        },
      ]);
    const registrar = (ator: string, itens: string, auditoria = aud) =>
      db.query<{ n: number }>(
        "SELECT mimo_agente_auditoria_itens_registrar($1,$2,$3,$4::jsonb) n",
        [e, ator, auditoria, itens],
      );
    expect((await registrar(adm, item(conv))).rows[0].n).toBe(1);
    expect((await registrar(adm, item(conv))).rows[0].n).toBe(0); // repeated batch ignored
    await expect(registrar(adm, item(convOutra))).rejects.toThrow("fora da empresa");
    await expect(registrar(vend, item(conv))).rejects.toThrow("Acesso negado");
    await expect(
      registrar(adm, item(conv), "40000000-0000-4000-8000-000000000009"),
    ).rejects.toThrow("inválida");
    await expect(db.exec("UPDATE mimo_agente_auditoria_itens SET motivo='x'")).rejects.toThrow(
      "somente inclusão",
    );
    await expect(db.exec("DELETE FROM mimo_agente_auditorias")).rejects.toThrow("somente inclusão");

    await db.exec(`SET app.uid='${adm}';SET ROLE authenticated`);
    expect((await db.query("SELECT * FROM mimo_agente_auditorias")).rows).toHaveLength(1);
    expect(
      (await db.query<{ sinais: string[] }>("SELECT sinais FROM mimo_agente_auditoria_itens"))
        .rows[0].sinais,
    ).toEqual(["parada_tecnica", "interesse_comercial"]);
    await expect(
      db.exec(
        `INSERT INTO mimo_agente_auditorias(empresa_id,ator_id,periodo_inicio,periodo_fim,candidatas,auditadas) VALUES('${e}','${adm}',now(),now()+interval '1 day',0,0)`,
      ),
    ).rejects.toThrow("permission denied");
    await expect(
      db.query("SELECT mimo_agente_auditoria_iniciar($1,$2,now(),now()+interval '1 day',0,0)", [
        e,
        adm,
      ]),
    ).rejects.toThrow("permission denied");
    await db.exec(`RESET ROLE;SET app.uid='${vend}';SET ROLE authenticated`);
    expect((await db.query("SELECT * FROM mimo_agente_auditorias")).rows).toEqual([]);
    expect((await db.query("SELECT * FROM mimo_agente_auditoria_itens")).rows).toEqual([]);
    await db.exec("RESET ROLE");
  } finally {
    await db.close();
  }
});
