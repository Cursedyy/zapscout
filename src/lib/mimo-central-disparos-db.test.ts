import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

// Esquema sintético mínimo: só o que 0073, 0091 e 0097 leem e escrevem.
const db = new PGlite();
const empresa = crypto.randomUUID(),
  outra = crypto.randomUUID(),
  admin = crypto.randomUUID(),
  gestor = crypto.randomUUID();
const vAgente = crypto.randomUUID(),
  vChip1 = crypto.randomUUID(),
  vChip2 = crypto.randomUUID(),
  vFechamento = crypto.randomUUID(),
  vOutra = crypto.randomUUID();
const como = (uid: string | null) =>
  db.query("SELECT set_config('teste.uid',$1,false)", [uid ?? ""]);
const tel = (n: number) => `55119${String(80000000 + n)}`;
// Terça 01/12/2026 10:00 em São Paulo.
const TERCA_10H = "2026-12-01T13:00:00Z";

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('teste.uid',true),'')::uuid$$;
    CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor');
    CREATE TABLE empresas(id uuid PRIMARY KEY);
    CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel);
    CREATE FUNCTION tem_papel_empresa(_e uuid,_u uuid,_p empresa_papel[]) RETURNS boolean LANGUAGE sql STABLE AS
      $$SELECT EXISTS(SELECT 1 FROM empresa_membros m WHERE m.empresa_id=_e AND m.user_id=_u AND m.papel=ANY(_p))$$;
    CREATE TABLE mimo_whatsapp_vinculos(id uuid PRIMARY KEY,empresa_id uuid,ativo boolean NOT NULL DEFAULT true,
      instancia_id uuid,finalidade text,numero_comercial text NOT NULL DEFAULT '');
    CREATE TABLE mimo_agente_config(empresa_id uuid PRIMARY KEY,vinculo_id uuid);
    CREATE TABLE mimo_leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,telefone_normalizado text);
    CREATE TABLE mimo_carteira_unidades(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid NOT NULL,nome text,
      situacao text NOT NULL DEFAULT 'Não abordado',updated_at timestamptz DEFAULT now(),UNIQUE(empresa_id,id));
    CREATE TABLE mimo_carteira_atividades(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,unidade_id uuid,tipo text,
      prazo timestamptz,descricao text,concluida_em timestamptz,resultado text,autor_id uuid);`);
  for (const m of [
    "0073_mimo_prospeccao_carteira",
    "0091_mimo_prospeccao_sair",
    "0097_mimo_central_disparos",
  ])
    await db.exec(readFileSync(`drizzle/migrations/${m}.sql`, "utf8"));
  await db.query("INSERT INTO auth.users VALUES($1),($2)", [admin, gestor]);
  await db.query("INSERT INTO empresas VALUES($1),($2)", [empresa, outra]);
  await db.query(
    "INSERT INTO empresa_membros VALUES($1,$2,'administrador'),($1,$3,'gestor'),($4,$2,'administrador')",
    [empresa, admin, gestor, outra],
  );
  await db.query(
    `INSERT INTO mimo_whatsapp_vinculos(id,empresa_id,instancia_id,finalidade,numero_comercial) VALUES
     ($1,$6,NULL,'entrada','5511900000001'),($2,$6,gen_random_uuid(),'entrada','5511900001111'),
     ($3,$6,gen_random_uuid(),'entrada','5511900002222'),($4,$6,gen_random_uuid(),'fechamento','5511900003333'),
     ($5,$7,gen_random_uuid(),'entrada','5511900004444')`,
    [vAgente, vChip1, vChip2, vFechamento, vOutra, empresa, outra],
  );
  await db.query("INSERT INTO mimo_agente_config VALUES($1,$2)", [empresa, vAgente]);
});

async function campanha(vinculo: string, telefones: number[], limite = 50) {
  await como(gestor);
  const destinos = [];
  for (const n of telefones) {
    const u = (
      await db.query<{ id: string }>(
        "INSERT INTO mimo_carteira_unidades(empresa_id,nome) VALUES($1,$2) RETURNING id",
        [empresa, `U${n}`],
      )
    ).rows[0]!.id;
    destinos.push({ unidade_id: u, telefone: tel(n) });
  }
  const r = await db.query<{ r: { id: string } }>("SELECT mimo_prospeccao_criar($1,$2) r", [
    empresa,
    JSON.stringify({
      nome: `Teste ${telefones[0]}`,
      mensagem: "Olá! Somos a MiMo, alimentos infantis.",
      vinculo_id: vinculo,
      limite_diario: limite,
      destinos,
    }),
  ]);
  const id = r.rows[0]!.r.id;
  await db.query("SELECT mimo_prospeccao_estado($1,$2,'ativa')", [empresa, id]);
  await como(null);
  return id;
}
const reservar = async (agora: string) =>
  (
    await db.query<{ id: string; reserva: string; telefone: string; vinculo_id: string }>(
      "SELECT * FROM mimo_prospeccao_reservar(6,$1)",
      [agora],
    )
  ).rows[0] ?? null;
const devolver = (t: { id: string; reserva: string }) =>
  db.query(
    "UPDATE mimo_prospeccao_envios SET estado='pendente',reserva=NULL,reservado_em=NULL WHERE id=$1",
    [t.id],
  );
const configurar = (vinculo: string, dados: object, usuario = admin, emp = empresa) =>
  db.query<{ r: Record<string, unknown> }>("SELECT mimo_disparo_chip_configurar($1,$2,$3,$4) r", [
    emp,
    usuario,
    vinculo,
    JSON.stringify(dados),
  ]);
const auditoria = async () =>
  (
    await db.query<{
      acao: string;
      resumo: string;
      usuario_id: string;
      antes: unknown;
      depois: unknown;
    }>("SELECT acao,resumo,usuario_id,antes,depois FROM mimo_disparo_auditoria ORDER BY created_at")
  ).rows;

describe("Central de disparos (0097)", () => {
  it("só o servidor acessa as tabelas e as funções da central", async () => {
    for (const papel of ["anon", "authenticated"]) {
      await db.exec(`SET ROLE ${papel}`);
      try {
        await expect(db.query("SELECT * FROM mimo_disparo_chips")).rejects.toThrow(/permission/);
        await expect(db.query("SELECT * FROM mimo_disparo_auditoria")).rejects.toThrow(
          /permission/,
        );
        await expect(configurar(vChip1, { pausado: true })).rejects.toThrow(/permission/);
        await expect(
          db.query("SELECT mimo_disparo_chip_aposentar($1,$2,$3)", [empresa, admin, vChip1]),
        ).rejects.toThrow(/permission/);
        await expect(
          db.query("SELECT mimo_disparo_auditar($1,$2,'x',NULL,'x')", [empresa, admin]),
        ).rejects.toThrow(/permission/);
      } finally {
        await db.exec("RESET ROLE");
      }
    }
  });

  it("só o administrador mexe; gestor, outra empresa, agente e fechamento são recusados", async () => {
    await expect(configurar(vChip1, { pausado: true }, gestor)).rejects.toThrow(
      "Só o administrador",
    );
    await expect(configurar(vChip1, { pausado: true }, admin, outra)).rejects.toThrow(
      "Chip de disparo não encontrado",
    );
    await expect(configurar(vAgente, { pausado: true })).rejects.toThrow(
      "Chip de disparo não encontrado",
    );
    await expect(configurar(vFechamento, { pausado: true })).rejects.toThrow(
      "Chip de disparo não encontrado",
    );
    await expect(configurar(vOutra, { pausado: true })).rejects.toThrow(
      "Chip de disparo não encontrado",
    );
    // Campo desconhecido, tipo errado e janela fora da regra.
    await expect(configurar(vChip1, { limite: 10 })).rejects.toThrow("Ajuste inválido");
    await expect(configurar(vChip1, { pausado: "sim" })).rejects.toThrow("Ajuste inválido");
    await expect(configurar(vChip1, { apelido: "x".repeat(41) })).rejects.toThrow("até 40");
    for (const janela of [
      { dias: [6], inicio: 9, fim: 12 },
      { dias: [1], inicio: 8, fim: 12 },
      { dias: [1], inicio: 9, fim: 19 },
      { dias: [1], inicio: 12, fim: 12 },
      { dias: [], inicio: 9, fim: 12 },
      { dias: [1], inicio: 9.5, fim: 12 },
      { dias: [1], inicio: 9, fim: 12, extra: 1 },
    ])
      await expect(configurar(vChip1, { janela })).rejects.toThrow("Janela fora da regra");
    expect(await auditoria()).toEqual([]);
  });

  it("pausar o chip segura todas as campanhas dele; retomar libera; tudo fica na auditoria", async () => {
    const c1 = await campanha(vChip1, [1, 2]);
    const c2 = await campanha(vChip2, [3]);
    const r = await configurar(vChip1, { pausado: true, apelido: " Chip 1 " });
    expect(r.rows[0]!.r).toEqual({
      apelido: "Chip 1",
      pausado: true,
      janela: null,
      alterado: true,
    });
    // Só o chip 2 envia; a campanha do chip 1 continua "ativa" (não perde o estado).
    const t = await reservar(TERCA_10H);
    expect(t?.vinculo_id).toBe(vChip2);
    await devolver(t!);
    await db.query("DELETE FROM mimo_prospeccao_envios WHERE campanha_id=$1", [c2]);
    await db.query("UPDATE mimo_prospeccao_campanhas SET estado='pausada' WHERE id=$1", [c2]);
    expect(await reservar(TERCA_10H)).toBeNull();
    expect(
      (
        await db.query<{ estado: string }>(
          "SELECT estado FROM mimo_prospeccao_campanhas WHERE id=$1",
          [c1],
        )
      ).rows[0]!.estado,
    ).toBe("ativa");
    // Repetir o mesmo ajuste não grava nada novo.
    expect((await configurar(vChip1, { pausado: true })).rows[0]!.r).toMatchObject({
      alterado: false,
    });
    await configurar(vChip1, { pausado: false });
    expect((await reservar(TERCA_10H))?.vinculo_id).toBe(vChip1);
    const a = await auditoria();
    expect(a).toHaveLength(2);
    expect(a[0]).toMatchObject({
      acao: "chip_configurar",
      usuario_id: admin,
      resumo: 'Chip final 1111: apelido "Chip 1", disparos pausados',
      antes: { pausado: false, apelido: "" },
      depois: { pausado: true, apelido: "Chip 1" },
    });
    expect(a[1]!.resumo).toBe("Chip final 1111: disparos retomados");
    await db.exec(
      "UPDATE mimo_prospeccao_envios SET estado='pendente',reserva=NULL,reservado_em=NULL; UPDATE mimo_prospeccao_campanhas SET estado='pausada'; DELETE FROM mimo_disparo_auditoria",
    );
  });

  it("janela do chip e da campanha só estreitam a regra geral", async () => {
    await db.exec("DELETE FROM mimo_prospeccao_envios; DELETE FROM mimo_prospeccao_campanhas");
    const c = await campanha(vChip1, [10]);
    // Chip: só terça e quinta, das 14h às 16h.
    await configurar(vChip1, { janela: { dias: [2, 4], inicio: 14, fim: 16 } });
    expect(await reservar(TERCA_10H)).toBeNull(); // terça 10h
    expect(await reservar("2026-12-02T18:00:00Z")).toBeNull(); // quarta 15h
    expect(await reservar("2026-12-01T19:00:00Z")).toBeNull(); // terça 16h (fim exclusivo)
    const t = await reservar("2026-12-01T18:30:00Z"); // terça 15h30
    expect(t?.telefone).toBe(tel(10));
    await devolver(t!);
    // Campanha: só às 15h. Intersecção com a do chip.
    await db.query(
      `UPDATE mimo_prospeccao_campanhas SET janela='{"dias":[2],"inicio":15,"fim":16}' WHERE id=$1`,
      [c],
    );
    expect(await reservar("2026-12-01T17:30:00Z")).toBeNull(); // terça 14h30
    expect((await reservar("2026-12-01T18:10:00Z"))?.telefone).toBe(tel(10));
    // Janela inválida nunca entra pela campanha (constraint).
    await expect(
      db.query(
        `UPDATE mimo_prospeccao_campanhas SET janela='{"dias":[7],"inicio":9,"fim":10}' WHERE id=$1`,
        [c],
      ),
    ).rejects.toThrow(/janela_ok/);
    // Tirar a janela do chip (null) volta à regra geral.
    expect((await configurar(vChip1, { janela: null })).rows[0]!.r).toMatchObject({
      janela: null,
      alterado: true,
    });
    await db.exec("DELETE FROM mimo_disparo_auditoria");
  });

  it("aposentar desativa o vínculo, pausa as campanhas com aviso e não deixa mexer mais", async () => {
    await db.exec("DELETE FROM mimo_prospeccao_envios; DELETE FROM mimo_prospeccao_campanhas");
    const c = await campanha(vChip2, [20]);
    await expect(
      db.query("SELECT mimo_disparo_chip_aposentar($1,$2,$3)", [empresa, gestor, vChip2]),
    ).rejects.toThrow("Só o administrador");
    const r = await db.query<{ r: unknown }>("SELECT mimo_disparo_chip_aposentar($1,$2,$3) r", [
      empresa,
      admin,
      vChip2,
    ]);
    expect(r.rows[0]!.r).toEqual({ aposentado: true, campanhas_pausadas: 1 });
    expect(
      (
        await db.query<{ ativo: boolean }>("SELECT ativo FROM mimo_whatsapp_vinculos WHERE id=$1", [
          vChip2,
        ])
      ).rows[0]!.ativo,
    ).toBe(false);
    expect(
      (
        await db.query<{ estado: string; aviso: string }>(
          "SELECT estado,aviso FROM mimo_prospeccao_campanhas WHERE id=$1",
          [c],
        )
      ).rows[0],
    ).toEqual({ estado: "pausada", aviso: "Chip aposentado na Central de disparos." });
    // Histórico fica: o envio continua lá.
    expect(
      (await db.query("SELECT 1 FROM mimo_prospeccao_envios WHERE campanha_id=$1", [c])).rows,
    ).toHaveLength(1);
    await expect(
      db.query("SELECT mimo_disparo_chip_aposentar($1,$2,$3)", [empresa, admin, vChip2]),
    ).rejects.toThrow("já aposentado");
    await expect(configurar(vChip2, { pausado: false })).rejects.toThrow("Chip aposentado");
    // Mesmo se alguém religar a campanha por fora, o chip aposentado não envia.
    await db.query("UPDATE mimo_whatsapp_vinculos SET ativo=true WHERE id=$1", [vChip2]);
    await db.query("UPDATE mimo_prospeccao_campanhas SET estado='ativa' WHERE id=$1", [c]);
    expect(await reservar(TERCA_10H)).toBeNull();
    expect((await auditoria()).map((a) => a.acao)).toEqual(["chip_aposentar"]);
  });

  it("a migração pode ser aplicada de novo", async () => {
    await db.exec(readFileSync("drizzle/migrations/0097_mimo_central_disparos.sql", "utf8"));
    expect((await db.query("SELECT 1 FROM mimo_disparo_chips")).rows.length).toBeGreaterThan(0);
  });
});
