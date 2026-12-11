import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

// Esquema sintético mínimo: só o que 0073, 0091, 0094–0099 leem e escrevem.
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
    CREATE SCHEMA auth;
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
      prazo timestamptz,descricao text,concluida_em timestamptz,resultado text,autor_id uuid);
    ALTER TABLE mimo_carteira_unidades ADD COLUMN rede text DEFAULT '', ADD COLUMN cidade text DEFAULT '', ADD COLUMN uf text DEFAULT '';
    CREATE TABLE mimo_carteira_contatos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,nome text DEFAULT '',
      telefone text DEFAULT '',whatsapp text DEFAULT '',email text DEFAULT '');
    CREATE TABLE mimo_carteira_contato_unidades(empresa_id uuid,unidade_id uuid,contato_id uuid,papel text,PRIMARY KEY(unidade_id,contato_id));
    CREATE TABLE mimo_agente_materiais(id uuid PRIMARY KEY,empresa_id uuid,tipo text,path text,mime text,
      ativo boolean DEFAULT true,created_at timestamptz DEFAULT now());
    CREATE TABLE mimo_whatsapp_eventos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,vinculo_id uuid,
      lead_id uuid,message_id text,direcao text,texto text,contato_em timestamptz);
    CREATE SCHEMA cron;
    CREATE TABLE cron.job(jobid bigint PRIMARY KEY,jobname text,command text);
    CREATE FUNCTION cron.alter_job(job_id bigint, command text) RETURNS void LANGUAGE sql AS
      $$UPDATE cron.job SET command = $2 WHERE jobid = $1$$;
    INSERT INTO cron.job VALUES (1,'mimo-agente-whatsapp',
      'DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.mimo_agente_fila) OR (EXISTS (SELECT 1 FROM public.mimo_redes_conversas r WHERE coalesce((SELECT a.ativo FROM public.mimo_redes_agente a WHERE a.empresa_id = r.empresa_id), true))) THEN EXECUTE ''x''; END IF; END $$');`);
  for (const m of [
    "0073_mimo_prospeccao_carteira",
    "0091_mimo_prospeccao_sair",
    "0094_mimo_agente_redes",
    "0095_mimo_redes_chamar_compras",
    "0096_mimo_redes_eco_catalogo",
    "0097_mimo_central_disparos",
    "0098_mimo_central_campanhas",
    "0099_mimo_central_chips_sair",
  ])
    await db.exec(readFileSync(`drizzle/migrations/${m}.sql`, "utf8"));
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
const ultimaAuditoria = async () =>
  (
    await db.query<{ acao: string; resumo: string; antes: unknown; depois: unknown }>(
      "SELECT acao,resumo,antes,depois FROM mimo_disparo_auditoria ORDER BY created_at DESC LIMIT 1",
    )
  ).rows[0];

// Segunda-feira, 12h em São Paulo (dentro do horário do agente das redes).
const SEGUNDA = "2030-01-07 12:00:00-03";

/** Loja que recebeu a campanha do chip e respondeu: conversa com o agente das redes. */
async function conversa(vinculo: string) {
  const c = await campanha(vinculo, 1);
  const e = (
    await db.query<{ telefone: string }>(
      "UPDATE mimo_prospeccao_envios SET estado='enviada', enviado_em=now() WHERE campanha_id=$1 RETURNING telefone",
      [c],
    )
  ).rows[0]!;
  await chamar("mimo_redes_receber", vinculo, e.telefone, `m${n}`, "Boa tarde, pode sim");
  return e.telefone;
}
const configurar = (vinculo: string, dados: Record<string, unknown>, quem = admin) =>
  chamar<{ redes_agente: boolean; aquecimento: boolean; alterado: boolean }>(
    "mimo_disparo_chip_configurar",
    empresa,
    quem,
    vinculo,
    dados,
  );
const reservado = async () =>
  (await chamar<{ telefone: string } | null>("mimo_redes_reservar", SEGUNDA))?.telefone ?? null;

describe("Central de disparos: agente e aquecimento por chip, SAIR (0099)", () => {
  it("agente das redes desligado no chip não responde por ele; religado, responde", async () => {
    const t = await conversa(vChip2);
    expect((await configurar(vChip2, { redes_agente: false })).redes_agente).toBe(false);
    expect(await ultimaAuditoria()).toMatchObject({
      acao: "chip_configurar",
      resumo: "Chip final 2222: agente das redes desligado",
    });
    expect(await reservado()).toBeNull();
    await configurar(vChip2, { redes_agente: true });
    expect(await reservado()).toBe(t);
  });

  it("contato de compras não é chamado por chip com o agente desligado", async () => {
    await conversa(vChip3);
    await db.query(
      `UPDATE mimo_redes_conversas SET contato_compras=$1, updated_at=now()-interval '5 minutes'
       WHERE vinculo_id=$2`,
      [JSON.stringify({ nome: "Ana", telefone: tel(9999) }), vChip3],
    );
    await configurar(vChip3, { redes_agente: false });
    expect(await chamar("mimo_redes_compras_reservar", SEGUNDA)).toBeNull();
    await configurar(vChip3, { redes_agente: true });
    expect(await chamar("mimo_redes_compras_reservar", SEGUNDA)).toMatchObject({ pular: false });
  });

  it("aquecimento por chip: só booleano, só o administrador, vai para o histórico", async () => {
    await expect(configurar(vChip1, { aquecimento: "não" })).rejects.toThrow(/Ajuste inválido/);
    await expect(configurar(vChip1, { aquecimento: false }, gestor)).rejects.toThrow(
      /Só o administrador/,
    );
    const r = await configurar(vChip1, { aquecimento: false });
    expect(r).toMatchObject({ aquecimento: false, redes_agente: true, alterado: true });
    expect((await ultimaAuditoria())!.resumo).toBe("Chip final 1111: fora do aquecimento");
  });

  it("SAIR: remover só com justificativa e administrador; registra quem fez", async () => {
    const c = await campanha(vChip1, 1);
    const e = (
      await db.query<{ id: string; telefone: string; unidade_id: string }>(
        "UPDATE mimo_prospeccao_envios SET estado='enviada' WHERE campanha_id=$1 RETURNING id,telefone,unidade_id",
        [c],
      )
    ).rows[0]!;
    // A saída gravada sem o nono dígito também sai (as duas formas).
    const semNove = e.telefone.slice(0, 4) + e.telefone.slice(5);
    await db.query(
      "INSERT INTO mimo_prospeccao_saidas(empresa_id,telefone,vinculo_id,envio_id,texto) VALUES($1,$2,$3,$4,'SAIR')",
      [empresa, semNove, vChip1, e.id],
    );
    const remover = (quem: string, j: string) =>
      chamar("mimo_disparo_sair_remover", empresa, quem, e.telefone, j);
    const JUST = "A loja pediu por telefone em 11/12 para voltar a receber.";
    await expect(remover(admin, "pediu")).rejects.toThrow(/15 a 300 letras/);
    await expect(remover(gestor, JUST)).rejects.toThrow(/Só o administrador/);
    expect(await remover(admin, JUST)).toEqual({ removido: true, final: e.telefone.slice(-4) });
    const resta = await db.query("SELECT 1 FROM mimo_prospeccao_saidas WHERE empresa_id=$1", [
      empresa,
    ]);
    expect(resta.rows).toHaveLength(0);
    expect(await ultimaAuditoria()).toMatchObject({
      acao: "sair_remover",
      resumo: `Final ${e.telefone.slice(-4)} saiu da lista de SAIR: ${JUST}`,
      depois: { justificativa: JUST },
    });
    const a = await db.query<{ autor_id: string; resultado: string }>(
      "SELECT autor_id,resultado FROM mimo_carteira_atividades WHERE unidade_id=$1",
      [e.unidade_id],
    );
    expect(a.rows).toEqual([{ autor_id: admin, resultado: "Voltou a aceitar mensagens" }]);
    await expect(remover(admin, JUST)).rejects.toThrow(/fora da lista de SAIR/);
  });

  it("só o servidor chama as funções novas", async () => {
    await db.exec("SET ROLE authenticated");
    try {
      for (const sql of [
        "SELECT mimo_redes_ligado(gen_random_uuid(), gen_random_uuid())",
        "SELECT mimo_disparo_sair_remover(gen_random_uuid(), gen_random_uuid(), '5511900000000', 'x')",
      ])
        await expect(db.query(sql)).rejects.toThrow(/permission/);
    } finally {
      await db.exec("RESET ROLE");
    }
  });

  it("o gatilho do cron passa a respeitar o chip; aplicar de novo não muda nada", async () => {
    const cmd = async () =>
      (await db.query<{ command: string }>("SELECT command FROM cron.job")).rows[0]!.command;
    const depois = await cmd();
    expect(depois).toContain("public.mimo_redes_ligado(r.empresa_id, r.vinculo_id)");
    expect(depois).not.toContain("mimo_redes_agente a");
    await db.exec(readFileSync("drizzle/migrations/0099_mimo_central_chips_sair.sql", "utf8"));
    expect(await cmd()).toBe(depois);
  });
});
