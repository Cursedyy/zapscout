import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { configInicialAgente } from "./mimo-agente";

// Migration 0112 over the real agent functions (queue, worker, scheduler), with a synthetic clock.
const emp = "10000000-0000-4000-8000-000000000001",
  admin = "20000000-0000-4000-8000-000000000001",
  seller = "20000000-0000-4000-8000-000000000002",
  binding = "30000000-0000-4000-8000-000000000001";
const AGORA = "2026-12-22T15:00:00Z"; // 12h in Brasília
const db = new PGlite();
const sql = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\r\n/g, "\n")
    .replaceAll("clock_timestamp()", "public.teste_agora()")
    .replaceAll("now()", "public.teste_agora()");

beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth;CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('app.uid',true),'')::uuid$$;
 CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor','marketing','administrativo');
 CREATE TABLE empresas(id uuid PRIMARY KEY,slug text,ativa boolean);CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel,ativo boolean);
 CREATE FUNCTION tem_papel_empresa(e uuid,u uuid,p empresa_papel[]) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo AND papel=ANY(p))$$;
 CREATE FUNCTION is_membro_empresa(e uuid,u uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo)$$;
 CREATE FUNCTION empresa_papel_de(e uuid,u uuid) RETURNS empresa_papel LANGUAGE sql SECURITY DEFINER AS $$SELECT papel FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo$$;
 CREATE TABLE teste_relogio(t timestamptz);INSERT INTO teste_relogio VALUES('${AGORA}');CREATE FUNCTION teste_agora() RETURNS timestamptz LANGUAGE sql AS $$SELECT t FROM public.teste_relogio$$;
 INSERT INTO empresas VALUES('${emp}','mimo',true);INSERT INTO empresa_membros VALUES('${emp}','${admin}','administrador',true),('${emp}','${seller}','vendedor',true);
 GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
 CREATE SCHEMA storage;CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);CREATE TABLE storage.objects(bucket_id text,name text);`);
  for (const f of [
    "drizzle/migrations/0008_mimo_leads_comerciais.sql",
    "drizzle/migrations/0009_mimo_whatsapp_recebimento.sql",
    "docs/migracoes-preparadas/mimo-agente.sql",
  ])
    await db.exec(sql(f));
  await db.exec(`CREATE TABLE mimo_agente_alertas(empresa_id uuid,lead_id uuid,tipo text,estado text);
 CREATE TABLE mimo_lead_followups(empresa_id uuid,lead_id uuid,estado text,origem text);
 CREATE FUNCTION mimo_agente_telefone_excluido(uuid,text) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
 ALTER TABLE mimo_leads ADD COLUMN IF NOT EXISTS motivo_perda_codigo text, ADD COLUMN IF NOT EXISTS motivo_perda text NOT NULL DEFAULT '';
 INSERT INTO mimo_whatsapp_vinculos(id,empresa_id,owner_id,numero_comercial,token_sha256,ativo,confirmado_por) VALUES('${binding}','${emp}','${admin}','5511888888888',repeat('a',64),true,'${admin}');`);
  for (const f of [
    "docs/migracoes-preparadas/mimo-agente-followup-2h.sql",
    "docs/migracoes-preparadas/mimo-agente-followup-etapas.sql",
    "docs/migracoes-preparadas/mimo-agente-audio.sql",
    "drizzle/migrations/0081_mimo_agente_followup_ate_desfecho.sql",
    "drizzle/migrations/0090_mimo_lembretes_horario_comercial.sql",
    "drizzle/migrations/0107_mimo_um_lembrete.sql",
    "drizzle/migrations/0110_mimo_lembrete_apos_repeticao.sql",
    "drizzle/migrations/0112_mimo_auditoria_retoma_leads.sql",
    "drizzle/migrations/0112_mimo_auditoria_retoma_leads.sql", // idempotent
  ])
    await db.exec(sql(f));
  await db.query("INSERT INTO mimo_agente_config(empresa_id,publicada,modo,vinculo_id,atualizado_por) VALUES($1,1,'ativo',$2,$3)", [emp, binding, admin]);
  await db.query("INSERT INTO mimo_agente_versoes(empresa_id,versao,config,ator_id) VALUES($1,1,$2,$3)", [emp, JSON.stringify(configInicialAgente), admin]);
  await db.exec(`INSERT INTO mimo_agente_followup_config(empresa_id,ativo,inicio_em,desfecho_desde) VALUES('${emp}',true,'2026-12-01','2026-12-01')`);
});
beforeEach(async () => {
  await db.exec(`UPDATE teste_relogio SET t='${AGORA}';UPDATE mimo_agente_fila SET estado='cancelada' WHERE estado='pendente'`);
});
afterAll(() => db.close());

let n = 0;
/** `falas`: who wrote and how many hours ago, oldest first. */
async function lead(falas: ["recebida" | "enviada", number, string?][], estado = "agente", motivo = "devolver") {
  const l = crypto.randomUUID(), c = crypto.randomUUID(), tel = "551199999" + String(++n).padStart(4, "0");
  await db.query("INSERT INTO mimo_leads(id,empresa_id,nome_empresa,telefone,created_by) VALUES($1,$2,'Contato sintético',$3,$4)", [l, emp, tel, admin]);
  await db.query("INSERT INTO mimo_agente_conversas(id,empresa_id,lead_id,vinculo_id,telefone,piloto,sequencia,estado,motivo,followup_bloqueado) VALUES($1,$2,$3,$4,$5,false,1,$6,$7,true)", [c, emp, l, binding, tel, estado, motivo]);
  for (const [k, [direcao, horas, texto]] of falas.entries())
    await db.query("INSERT INTO mimo_whatsapp_eventos(empresa_id,vinculo_id,message_id,lead_id,direcao,texto,contato_em,created_at) VALUES($1,$2,$3,$4,$5,$6,teste_agora()-make_interval(hours=>$7),teste_agora()-make_interval(hours=>$7))", [emp, binding, `m${n}-${k}`, l, direcao, texto ?? "Quero revender", horas]);
  return { l, c };
}
const retomar = async (ids: string[], ator = admin) =>
  (await db.query<{ r: { conversa: string; em: string }[] }>("SELECT mimo_agente_auditoria_retomar($1,$2,$3::uuid[]) r", [emp, ator, `{${ids.join(",")}}`])).rows[0].r;
const worker = async (acao: string, p: unknown = {}) =>
  (await db.query<{ r: Record<string, unknown> }>("SELECT mimo_agente_worker($1,$2::jsonb) r", [acao, JSON.stringify(p)])).rows[0].r;
const conversa = async (c: string) =>
  (await db.query("SELECT estado,motivo,followup_bloqueado FROM mimo_agente_conversas WHERE id=$1", [c])).rows[0];

it("cliente sem resposta recebe um turno normal do agente, uma vez por mensagem", async () => {
  const a = await lead([["enviada", 6], ["recebida", 5]]);
  const r = await retomar([a.c]);
  expect(r.map((x) => [x.conversa, Date.parse(x.em)])).toEqual([[a.c, Date.parse(AGORA)]]);
  expect(await conversa(a.c)).toEqual({ estado: "agente", motivo: "retomada_auditoria", followup_bloqueado: false });
  expect(await retomar([a.c])).toEqual([]);
  const t = await worker("reservar");
  expect(t).toMatchObject({ conversa: a.c, followup: false, followupEtapa: null });
  expect(await worker("autorizar", { ...t, resultado: { resposta: "Qual o seu estado?", dados: {}, estado: "agente" } })).toBe(true);
  expect(await worker("enviada", { ...t, messageId: "ok-1" })).toBe(true);
  expect(await retomar([a.c])).toEqual([]);
});

it("áudio de até 7 dias do lead retomado ainda é transcrito", async () => {
  const a = await lead([["enviada", 80], ["recebida", 72, "[audio]"]]);
  await retomar([a.c]);
  const t = await worker("reservar");
  const { rows } = await db.query<{ r: unknown[] }>("SELECT mimo_agente_audio($1::jsonb) r", [JSON.stringify(t)]);
  expect(rows[0].r).toHaveLength(1);
});

it("lead calado recebe o lembrete e tem 3 dias antes da desqualificação", async () => {
  const a = await lead([["recebida", 9 * 24], ["enviada", 9 * 24]]);
  expect(await retomar([a.c])).toHaveLength(1);
  const t = await worker("reservar");
  expect(t).toMatchObject({ conversa: a.c, followupEtapa: 3 });
  expect(await worker("autorizar", { ...t, resultado: { resposta: "Falta só esta resposta", dados: {}, estado: "agente" } })).toBe(true);
  expect(await worker("enviada", { ...t, messageId: "ok-2" })).toBe(true);
  const etapa = async () => (await db.query<{ etapa: string }>("SELECT etapa FROM mimo_leads WHERE id=$1", [a.l])).rows[0].etapa;
  await db.exec(`UPDATE teste_relogio SET t=t+interval '2 days'`);
  await db.query("SELECT mimo_agente_followup_agendar()");
  expect(await etapa()).not.toBe("perdido");
  await db.exec(`UPDATE teste_relogio SET t=t+interval '25 hours'`);
  await db.query("SELECT mimo_agente_followup_agendar()");
  expect(await etapa()).toBe("perdido");
});

it("falha técnica volta na hora; conversa da equipe só depois de 24 h de espera do lead", async () => {
  const tecnica = await lead([["enviada", 3], ["recebida", 2]], "humano", "falha_processamento");
  const parada = await lead([["enviada", 40], ["recebida", 30]], "humano", "mensagem_manual");
  const recente = await lead([["enviada", 6], ["recebida", 5]], "humano", "mensagem_manual");
  const equipeFalou = await lead([["recebida", 50], ["enviada", 40]], "humano", "mensagem_manual");
  const r = await retomar([tecnica.c, parada.c, recente.c, equipeFalou.c]);
  expect(r.map((x) => x.conversa)).toEqual([tecnica.c, parada.c]);
  expect(Date.parse(r[1].em) - Date.parse(r[0].em)).toBe(120_000);
  expect(await conversa(recente.c)).toMatchObject({ estado: "humano" });
});

it("não retoma quem já tem desfecho, foi encaminhado, bloqueou, recusou ou calou há pouco", async () => {
  const qualificado = await lead([["recebida", 30]]);
  await db.query("UPDATE mimo_leads SET qualificacao='qualificado' WHERE id=$1", [qualificado.l]);
  const tarefa = await lead([["recebida", 30]]);
  await db.query("INSERT INTO mimo_lead_followups VALUES($1,$2,'pendente',NULL)", [emp, tarefa.l]);
  const ids = [
    qualificado.c,
    tarefa.c,
    (await lead([["recebida", 30]], "humano", "pre_qualificacao_pendente_revisao")).c,
    (await lead([["recebida", 30]], "bloqueada", "parar")).c,
    (await lead([["recebida", 30]], "pausada", "pausar")).c,
    (await lead([["recebida", 30, "Não tenho interesse"], ["enviada", 29]])).c,
    (await lead([["recebida", 5], ["enviada", 4]])).c,
  ];
  expect(await retomar(ids)).toEqual([]);
  await expect(retomar(ids, seller)).rejects.toThrow("Acesso negado");
});

it("à noite fica para as 8h", async () => {
  await db.exec("UPDATE teste_relogio SET t='2026-12-23T00:30:00Z'"); // 21h30
  const a = await lead([["recebida", 2]]);
  const b = await lead([["recebida", 2]]);
  const r = await retomar([a.c, b.c]);
  expect(r.map((x) => new Date(x.em).toISOString())).toEqual(["2026-12-23T11:00:00.000Z", "2026-12-23T11:02:00.000Z"]);
});
