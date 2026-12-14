import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

// Esquema sintético mínimo: só o que 0073, 0091, 0097 e 0098 leem e escrevem.
// Telefones fictícios.
const db = new PGlite();
const empresa = crypto.randomUUID(),
  admin = crypto.randomUUID(),
  gestor = crypto.randomUUID();
const vAgente = crypto.randomUUID(),
  vChip1 = crypto.randomUUID(),
  vChip2 = crypto.randomUUID(),
  vChip3 = crypto.randomUUID(),
  vFechamento = crypto.randomUUID();
const tel = (n: number) => `55119${String(70000000 + n)}`;
const TEXTO = "Olá! Somos a MiMo, alimentos infantis. Para não receber mais, responda SAIR.";
let n = 0;

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('teste.uid',true),'')::uuid$$;
    CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor');
    CREATE TABLE empresas(id uuid PRIMARY KEY);
    CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel);
    CREATE FUNCTION tem_papel_empresa(_e uuid,_u uuid,_p empresa_papel[]) RETURNS boolean LANGUAGE sql STABLE AS
      $$SELECT EXISTS(SELECT 1 FROM empresa_membros m WHERE m.empresa_id=_e AND m.user_id=_u AND m.papel=ANY(_p))$$;
    CREATE TABLE mimo_whatsapp_vinculos(id uuid PRIMARY KEY,empresa_id uuid,ativo boolean NOT NULL DEFAULT true,
      instancia_id uuid,finalidade text,numero_comercial text NOT NULL DEFAULT '',confirmado_em timestamptz NOT NULL DEFAULT now());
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
    "0098_mimo_central_campanhas",
    "0100_mimo_campanha_imagem",
  ])
    await db.exec(
      // O eco das redes (fim da 0100) é testado em mimo-redes-agente-db.test.ts.
      readFileSync(`drizzle/migrations/${m}.sql`, "utf8").split(
        "CREATE OR REPLACE FUNCTION public.mimo_redes_eco",
      )[0]!,
    );
  await db.query("INSERT INTO auth.users VALUES($1),($2)", [admin, gestor]);
  await db.query("INSERT INTO empresas VALUES($1)", [empresa]);
  await db.query("INSERT INTO empresa_membros VALUES($1,$2,'administrador'),($1,$3,'gestor')", [
    empresa,
    admin,
    gestor,
  ]);
  await db.query(
    `INSERT INTO mimo_whatsapp_vinculos(id,empresa_id,instancia_id,finalidade,numero_comercial,confirmado_em) VALUES
     ($1,$6,NULL,'entrada','5511900000001',now()-interval '4 day'),
     ($2,$6,gen_random_uuid(),'entrada','5511900001111',now()-interval '3 day'),
     ($3,$6,gen_random_uuid(),'entrada','5511900002222',now()-interval '2 day'),
     ($4,$6,gen_random_uuid(),'entrada','5511900005555',now()-interval '1 day'),
     ($5,$6,gen_random_uuid(),'fechamento','5511900003333',now())`,
    [vAgente, vChip1, vChip2, vChip3, vFechamento, empresa],
  );
  await db.query("INSERT INTO mimo_agente_config VALUES($1,$2)", [empresa, vAgente]);
});

/** Campanha pausada no chip, com `qtd` contatos na fila. */
async function campanha(vinculo: string, qtd: number, nome = "Bio Mundo · chip 3") {
  const destinos = [];
  for (let i = 0; i < qtd; i++) {
    n += 1;
    const u = (
      await db.query<{ id: string }>(
        "INSERT INTO mimo_carteira_unidades(empresa_id,nome) VALUES($1,$2) RETURNING id",
        [empresa, `U${n}`],
      )
    ).rows[0]!.id;
    destinos.push({ unidade_id: u, telefone: tel(n) });
  }
  await db.query("SELECT set_config('teste.uid',$1,false)", [gestor]);
  const r = await db.query<{ r: { id: string } }>("SELECT mimo_prospeccao_criar($1,$2) r", [
    empresa,
    JSON.stringify({ nome, mensagem: TEXTO, vinculo_id: vinculo, limite_diario: 5, destinos }),
  ]);
  await db.query("SELECT set_config('teste.uid','',false)");
  return r.rows[0]!.r.id;
}
const chamar = <T = Record<string, unknown>>(fn: string, ...args: unknown[]) =>
  db
    .query<{ r: T }>(
      `SELECT ${fn}(${args.map((_, i) => `$${i + 1}`).join(",")}) r`,
      args.map((a) => (a && typeof a === "object" && !Array.isArray(a) ? JSON.stringify(a) : a)),
    )
    .then((x) => x.rows[0]!.r);
const campo = async (id: string, coluna: string) =>
  (
    await db.query<Record<string, unknown>>(
      `SELECT ${coluna} v FROM mimo_prospeccao_campanhas WHERE id=$1`,
      [id],
    )
  ).rows[0]!.v;
const fila = async (id: string) =>
  (
    await db.query<{ telefone: string }>(
      "SELECT telefone FROM mimo_prospeccao_envios WHERE campanha_id=$1 AND estado='pendente' ORDER BY ordem",
      [id],
    )
  ).rows.map((r) => r.telefone);
const ultimaAuditoria = async () =>
  (
    await db.query<{ acao: string; resumo: string; antes: unknown; depois: unknown }>(
      "SELECT acao,resumo,antes,depois FROM mimo_disparo_auditoria ORDER BY created_at DESC LIMIT 1",
    )
  ).rows[0];

describe("Central de disparos: campanhas (0098)", () => {
  it("só o servidor chama; só o administrador altera", async () => {
    const c = await campanha(vChip1, 2);
    await db.exec("SET ROLE authenticated");
    try {
      await expect(
        db.query("SELECT mimo_disparo_campanha_estado($1,$2,$3,'ativa')", [empresa, admin, c]),
      ).rejects.toThrow(/permission/);
    } finally {
      await db.exec("RESET ROLE");
    }
    for (const [fn, extra] of [
      ["mimo_disparo_campanha_estado", ["ativa"]],
      ["mimo_disparo_campanha_editar", [{ limite_diario: 10 }]],
      ["mimo_disparo_campanha_chip", [vChip2]],
      ["mimo_disparo_campanha_encerrar", []],
    ] as const)
      await expect(chamar(fn, empresa, gestor, c, ...extra)).rejects.toThrow("Só o administrador");
    await expect(
      chamar("mimo_disparo_campanha_estado", empresa, admin, crypto.randomUUID(), "ativa"),
    ).rejects.toThrow("Campanha não encontrada");
  });

  it("iniciar e pausar ficam no histórico; chip aposentado não inicia", async () => {
    const c = await campanha(vChip1, 1);
    expect(await chamar("mimo_disparo_campanha_estado", empresa, admin, c, "ativa")).toEqual({
      estado: "ativa",
      alterado: true,
    });
    expect(await ultimaAuditoria()).toMatchObject({
      acao: "campanha_estado",
      antes: { estado: "pausada" },
      depois: { estado: "ativa" },
    });
    expect(await chamar("mimo_disparo_campanha_estado", empresa, admin, c, "ativa")).toMatchObject({
      alterado: false,
    });
    await chamar("mimo_disparo_campanha_estado", empresa, admin, c, "pausada");
    await db.query(
      "INSERT INTO mimo_disparo_chips(vinculo_id,empresa_id,aposentado_em) VALUES($1,$2,now())",
      [vChip1, empresa],
    );
    await expect(
      chamar("mimo_disparo_campanha_estado", empresa, admin, c, "ativa"),
    ).rejects.toThrow("Chip aposentado");
    await db.query("DELETE FROM mimo_disparo_chips");
  });

  it("editar: limite de 1 a 40, texto com SAIR e sem preço, janela na regra", async () => {
    const c = await campanha(vChip1, 1);
    for (const [dados, erro] of [
      [{ limite_diario: 41 }, "Limite diário de 1 a 40"],
      [{ limite_diario: 0 }, "Limite diário de 1 a 40"],
      [{ limite_diario: 7.5 }, "Limite diário de 1 a 40"],
      [{ mensagem: "Olá! Somos a MiMo, alimentos infantis saudáveis." }, "como sair"],
      [{ mensagem: "Olá! Kit por R$ 99,90. Para sair, responda SAIR." }, "preço"],
      [{ janela: { dias: [6], inicio: 9, fim: 12 } }, "Janela fora da regra"],
      [{ estado: "ativa" }, "Ajuste inválido"],
    ] as const)
      await expect(
        chamar("mimo_disparo_campanha_editar", empresa, admin, c, dados),
      ).rejects.toThrow(erro);
    const r = await chamar("mimo_disparo_campanha_editar", empresa, admin, c, {
      limite_diario: 10,
      nome: "Bio Mundo · piloto",
      janela: { dias: [2, 4], inicio: 10, fim: 16 },
    });
    expect(r).toEqual({ alterado: true, limite_diario: 10 });
    expect(await campo(c, "limite_diario")).toBe(10);
    expect(await campo(c, "janela")).toEqual({ dias: [2, 4], inicio: 10, fim: 16 });
    expect(await ultimaAuditoria()).toMatchObject({
      acao: "campanha_editar",
      resumo:
        'Campanha "Bio Mundo · chip 3": nome "Bio Mundo · piloto", limite 5 → 10/dia, janela de envio',
      antes: { limite_diario: 5 },
      depois: { limite_diario: 10 },
    });
  });

  it("trocar chip só com a campanha pausada e para chip de disparo válido", async () => {
    const c = await campanha(vChip1, 1);
    for (const v of [vAgente, vFechamento, crypto.randomUUID()])
      await expect(chamar("mimo_disparo_campanha_chip", empresa, admin, c, v)).rejects.toThrow(
        "Chip de disparo não encontrado",
      );
    await expect(chamar("mimo_disparo_campanha_chip", empresa, admin, c, vChip1)).rejects.toThrow(
      "já usa",
    );
    await chamar("mimo_disparo_campanha_estado", empresa, admin, c, "ativa");
    await expect(chamar("mimo_disparo_campanha_chip", empresa, admin, c, vChip2)).rejects.toThrow(
      "Pause a campanha",
    );
    await chamar("mimo_disparo_campanha_estado", empresa, admin, c, "pausada");
    await chamar("mimo_disparo_campanha_chip", empresa, admin, c, vChip2);
    expect(await campo(c, "vinculo_id")).toBe(vChip2);
    expect((await ultimaAuditoria())!.resumo).toBe(
      'Campanha "Bio Mundo · chip 3": chip final 1111 → final 2222',
    );
  });

  it("mover passa os últimos da fila, na ordem, e confere a quantidade", async () => {
    const a = await campanha(vChip1, 5, "Origem");
    const b = await campanha(vChip2, 1, "Destino");
    const filaA = await fila(a);
    const filaB = await fila(b);
    await expect(chamar("mimo_disparo_fila_mover", empresa, admin, a, b, 6)).rejects.toThrow(
      "só 5",
    );
    await expect(chamar("mimo_disparo_fila_mover", empresa, admin, a, a, 1)).rejects.toThrow(
      "outra campanha",
    );
    expect(await chamar("mimo_disparo_fila_mover", empresa, admin, a, b, 2)).toEqual({
      movidos: 2,
    });
    expect(await fila(a)).toEqual(filaA.slice(0, 3));
    expect(await fila(b)).toEqual([...filaA.slice(3), ...filaB]);
  });

  it("dividir em partes iguais: campanhas novas pausadas nos outros chips, mesmo texto e limite", async () => {
    const c = await campanha(vChip1, 7, "Mundo Verde");
    await chamar("mimo_disparo_campanha_editar", empresa, admin, c, { limite_diario: 8 });
    await chamar("mimo_disparo_campanha_estado", empresa, admin, c, "ativa");
    const original = await fila(c);
    await expect(chamar("mimo_disparo_fila_dividir", empresa, admin, c, [vChip1])).rejects.toThrow(
      "2 a 10",
    );
    await expect(
      chamar("mimo_disparo_fila_dividir", empresa, admin, c, [vChip1, vAgente]),
    ).rejects.toThrow("Chip de disparo não encontrado");
    await db.query(
      "INSERT INTO mimo_disparo_chips(vinculo_id,empresa_id,apelido) VALUES($1,$2,'Chip 2')",
      [vChip2, empresa],
    );
    const r = await chamar<{ partes: { campanha: string; na_fila: number }[] }>(
      "mimo_disparo_fila_dividir",
      empresa,
      admin,
      c,
      [vChip3, vChip2, vChip1],
    );
    expect(r.partes.map((p) => p.na_fila)).toEqual([3, 2, 2]);
    expect(r.partes[0]!.campanha).toBe(c);
    // A campanha original continua como estava; as novas nascem pausadas.
    expect(await campo(c, "estado")).toBe("ativa");
    expect(await fila(c)).toEqual([original[0], original[3], original[6]]);
    const novas = r.partes.slice(1).map((p) => p.campanha);
    const linhas = (
      await db.query<{
        nome: string;
        estado: string;
        limite_diario: number;
        vinculo_id: string;
        mensagem: string;
      }>(
        "SELECT nome,estado,limite_diario,vinculo_id,mensagem FROM mimo_prospeccao_campanhas WHERE id = ANY($1) ORDER BY nome",
        [novas],
      )
    ).rows;
    expect(linhas).toEqual([
      {
        nome: "Mundo Verde · Chip 2",
        estado: "pausada",
        limite_diario: 8,
        vinculo_id: vChip2,
        mensagem: TEXTO,
      },
      {
        nome: "Mundo Verde · final 5555",
        estado: "pausada",
        limite_diario: 8,
        vinculo_id: vChip3,
        mensagem: TEXTO,
      },
    ]);
    expect((await ultimaAuditoria())!.acao).toBe("fila_dividir");
  });

  it("imagem (0100): só administrador, só pausada, só o arquivo da própria campanha; a divisão leva junto", async () => {
    const c = await campanha(vChip1, 4, "Com arte");
    const path = `${empresa}/${c}/${crypto.randomUUID()}.jpg`;
    const imagem = (usuario: string, p: string | null) =>
      chamar<{ alterado: boolean }>("mimo_disparo_campanha_imagem", empresa, usuario, c, p);
    await expect(imagem(gestor, path)).rejects.toThrow("Só o administrador");
    await expect(
      imagem(admin, `${empresa}/${crypto.randomUUID()}/${crypto.randomUUID()}.jpg`),
    ).rejects.toThrow("Imagem inválida");
    expect(await imagem(admin, path)).toEqual({ alterado: true });
    expect(await imagem(admin, path)).toEqual({ alterado: false });
    expect(await campo(c, "imagem_path")).toBe(path);
    expect((await ultimaAuditoria())!).toMatchObject({
      acao: "campanha_imagem",
      resumo: 'Campanha "Com arte": imagem incluída',
    });
    await chamar("mimo_disparo_campanha_estado", empresa, admin, c, "ativa");
    await expect(imagem(admin, null)).rejects.toThrow("Pause a campanha");
    const r = await chamar<{ partes: { campanha: string }[] }>(
      "mimo_disparo_fila_dividir",
      empresa,
      admin,
      c,
      [vChip1, vChip2],
    );
    expect(await campo(r.partes[1]!.campanha, "imagem_path")).toBe(path);
    await chamar("mimo_disparo_campanha_estado", empresa, admin, c, "pausada");
    expect(await imagem(admin, null)).toEqual({ alterado: true });
    expect(await campo(c, "imagem_path")).toBeNull();
  });

  it("encerrar conclui, tira quem estava na fila e mantém o histórico", async () => {
    const c = await campanha(vChip1, 3, "Encerrar");
    const [primeiro] = await fila(c);
    await db.query("UPDATE mimo_prospeccao_envios SET estado='enviada' WHERE telefone=$1", [
      primeiro,
    ]);
    expect(await chamar("mimo_disparo_campanha_encerrar", empresa, admin, c)).toEqual({
      liberados: 2,
    });
    expect(await campo(c, "estado")).toBe("concluida");
    expect(
      (await db.query("SELECT 1 FROM mimo_prospeccao_envios WHERE campanha_id=$1", [c])).rows,
    ).toHaveLength(1);
    await expect(
      chamar("mimo_disparo_campanha_estado", empresa, admin, c, "ativa"),
    ).rejects.toThrow("Campanha encerrada");
    await expect(chamar("mimo_disparo_campanha_encerrar", empresa, admin, c)).rejects.toThrow(
      "encerrada",
    );
  });

  it("a migração pode ser aplicada de novo", async () => {
    await db.exec(readFileSync("drizzle/migrations/0098_mimo_central_campanhas.sql", "utf8"));
  });
});
