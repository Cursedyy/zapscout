import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, it } from "vitest";

// Cadeia inteira das migrações de disparo até a 0103, em esquema sintético. Telefones fictícios.
const db = new PGlite();
const [empresa, admin, chip1, chip2] = Array.from({ length: 4 }, () => crypto.randomUUID());
const tel = (n: number) => `55119${60000000 + n}`;
const TEXTO = "Olá! Novidades da MiMo deste mês. Para não receber mais, responda SAIR.";
const unidades: Record<number, string> = {};
const sql = (m: string) => readFileSync(`drizzle/migrations/${m}.sql`, "utf8");

/** Início no próximo mês (a função confere contra o relógio): primeira segunda-feira dele. */
const hoje = new Date();
const inicioData = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() + 1, 1));
while (inicioData.getUTCDay() !== 1) inicioData.setUTCDate(inicioData.getUTCDate() + 1);
const INICIO = inicioData.toISOString().slice(0, 10);
/** 10h em São Paulo, `dias` depois do início. */
const as10 = (dias: number, minutos = 0) =>
  new Date(inicioData.getTime() + dias * 864e5 + 13 * 36e5 + minutos * 6e4).toISOString();

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT '${admin}'::uuid$$;
    CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor');
    CREATE TABLE empresas(id uuid PRIMARY KEY);
    CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel);
    CREATE FUNCTION tem_papel_empresa(_e uuid,_u uuid,_p empresa_papel[]) RETURNS boolean LANGUAGE sql STABLE AS
      $$SELECT EXISTS(SELECT 1 FROM empresa_membros m WHERE m.empresa_id=_e AND m.user_id=_u AND m.papel=ANY(_p))$$;
    CREATE TABLE mimo_whatsapp_vinculos(id uuid PRIMARY KEY,empresa_id uuid,ativo boolean NOT NULL DEFAULT true,
      instancia_id uuid,finalidade text,numero_comercial text NOT NULL DEFAULT '',confirmado_em timestamptz NOT NULL DEFAULT now());
    CREATE TABLE mimo_agente_config(empresa_id uuid PRIMARY KEY,vinculo_id uuid);
    CREATE TABLE mimo_agente_materiais(id uuid PRIMARY KEY,empresa_id uuid,tipo text,path text,mime text,ativo boolean,created_at timestamptz);
    CREATE TABLE mimo_leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,telefone_normalizado text);
    CREATE TABLE mimo_whatsapp_eventos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,vinculo_id uuid,
      lead_id uuid,message_id text,direcao text,texto text,contato_em timestamptz);
    CREATE TABLE mimo_carteira_unidades(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid NOT NULL,nome text,
      rede text DEFAULT '',cidade text DEFAULT '',uf text DEFAULT '',situacao text NOT NULL DEFAULT 'Não abordado',
      updated_at timestamptz DEFAULT now(),UNIQUE(empresa_id,id));
    CREATE TABLE mimo_carteira_atividades(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,unidade_id uuid,tipo text,
      prazo timestamptz,descricao text,concluida_em timestamptz,resultado text,autor_id uuid);
    INSERT INTO auth.users VALUES('${admin}'); INSERT INTO empresas VALUES('${empresa}');
    INSERT INTO empresa_membros VALUES('${empresa}','${admin}','administrador');
    INSERT INTO mimo_whatsapp_vinculos(id,empresa_id,instancia_id,finalidade,numero_comercial) VALUES
      ('${chip1}','${empresa}',gen_random_uuid(),'entrada','5511900001111'),
      ('${chip2}','${empresa}',gen_random_uuid(),'entrada','5511900002222');`);
  for (const m of [
    "0073_mimo_prospeccao_carteira",
    "0091_mimo_prospeccao_sair",
    "0094_mimo_agente_redes",
    "0095_mimo_redes_chamar_compras",
    "0096_mimo_redes_eco_catalogo",
    "0097_mimo_central_disparos",
    "0098_mimo_central_campanhas",
    "0099_mimo_central_chips_sair",
    "0100_mimo_campanha_imagem",
    "0101_mimo_redes_contato_compras",
  ])
    await db.exec(sql(m));
  // Estado de hoje: três lojas receberam o primeiro contato; a 1 e a 2 responderam e viraram lead.
  for (const n of [1, 2, 3, 4])
    unidades[n] = (
      await db.query<{ id: string }>(
        "INSERT INTO mimo_carteira_unidades(empresa_id,nome) VALUES($1,$2) RETURNING id",
        [empresa, `U${n}`],
      )
    ).rows[0]!.id;
  const antiga = await criar([1, 2, 3]);
  await db.query(
    "UPDATE mimo_prospeccao_envios SET estado='enviada',texto='Primeiro contato',enviado_em=now() WHERE campanha_id=$1",
    [antiga.id],
  );
  await db.exec("UPDATE mimo_prospeccao_campanhas SET estado='concluida'");
  await db.exec("UPDATE mimo_carteira_unidades SET situacao='Em contato' WHERE nome<>'U4'");
  for (const n of [1, 2]) {
    await receber(n, `r${n}`, "Oi, pode mandar");
    await db.query("INSERT INTO mimo_leads(empresa_id,telefone_normalizado) VALUES($1,$2)", [
      empresa,
      tel(n),
    ]);
  }
  await db.exec(sql("0102_mimo_campanha_mes"));
  await db.exec(sql("0102_mimo_campanha_mes")); // repetir não muda nada
  for (let i = 0; i < 2; i++) await db.exec(sql("0103_mimo_redes_autorizou"));
});

async function criar(ns: number[], extra: object = {}) {
  const r = await db.query<{ r: { id: string } & Record<string, number> }>(
    "SELECT mimo_prospeccao_criar($1,$2) r",
    [
      empresa,
      JSON.stringify({
        nome: "Campanha",
        mensagem: TEXTO,
        vinculo_id: chip1,
        limite_diario: 10,
        destinos: ns.map((n) => ({ unidade_id: unidades[n], telefone: tel(n), nome: `C${n}` })),
        ...extra,
      }),
    ],
  );
  return r.rows[0]!.r;
}
const receber = (n: number, id: string, texto: string) =>
  db.query("SELECT mimo_redes_receber($1,$2,$3,$4)", [chip1, tel(n), id, texto]);
const ligar = (id: string) =>
  db.query("SELECT mimo_prospeccao_estado($1,$2,'ativa')", [empresa, id]);
const reservar = async (agora: string) =>
  (
    await db.query<{ id: string; reserva: string; telefone: string; campanha_id: string }>(
      "SELECT * FROM mimo_prospeccao_reservar(6,$1)",
      [agora],
    )
  ).rows[0] ?? null;
const eco = async (n: number, texto: string) =>
  (
    await db.query<{ r: { equipe: boolean } }>("SELECT mimo_redes_eco($1,$2,$3,$4) r", [
      chip1,
      tel(n),
      crypto.randomUUID(),
      texto,
    ])
  ).rows[0]!.r.equipe;
const limpar = () =>
  db.exec(
    "DELETE FROM mimo_prospeccao_envios WHERE mes IS NOT NULL; DELETE FROM mimo_prospeccao_campanhas k WHERE NOT EXISTS (SELECT 1 FROM mimo_prospeccao_envios e WHERE e.campanha_id=k.id)",
  );

it("o primeiro contato continua uma vez só; a campanha do mês só aceita quem respondeu, uma por mês", async () => {
  await expect(criar([1, 3])).rejects.toThrow("Nenhum contato novo");
  const r = await criar([1, 2, 3], { inicio: INICIO });
  expect(r).toMatchObject({ na_fila: 2, sem_resposta: 1 });
  await expect(criar([1, 2], { inicio: INICIO })).rejects.toThrow("Nenhum contato novo");
  await expect(criar([1], { inicio: "2020-01-06" })).rejects.toThrow("dia de início");
  await expect(criar([1], { inicio: INICIO, mensagem: "Olá! Novidades da MiMo." })).rejects.toThrow(
    "SAIR",
  );
  await limpar();
});

it("espera o dia de início, passa na frente do primeiro contato e respeita SAIR e sem interesse", async () => {
  const primeiro = await criar([4]);
  const mes = await criar([1, 2], { inicio: INICIO });
  await ligar(mes.id);
  // Sexta-feira anterior ao início: nada.
  expect(await reservar(as10(-3))).toBeNull();
  await ligar(primeiro.id);
  const t = await reservar(as10(0));
  expect(t).toMatchObject({ telefone: tel(1), campanha_id: mes.id });
  // O eco da campanha pode chegar antes da gravação: não é a equipe assumindo a conversa antiga.
  expect(await eco(1, TEXTO)).toBe(false);
  await db.query("SELECT mimo_prospeccao_concluir($1,$2,'enviada','m1','',$3)", [
    t!.id,
    t!.reserva,
    TEXTO,
  ]);
  expect(await eco(1, TEXTO)).toBe(false);
  await db.query("UPDATE mimo_carteira_unidades SET situacao='Sem interesse' WHERE id=$1", [
    unidades[2],
  ]);
  // A 2 é pulada; só então sai o primeiro contato.
  expect(await reservar(as10(0, 10))).toMatchObject({ telefone: tel(4), campanha_id: primeiro.id });
  const pulado = await db.query(
    "SELECT estado,motivo FROM mimo_prospeccao_envios WHERE campanha_id=$1 AND telefone=$2",
    [mes.id, tel(2)],
  );
  expect(pulado.rows).toEqual([{ estado: "pulada", motivo: "Unidade sem interesse" }]);
  // A resposta à campanha do mês abre conversa nova e o agente sabe que já nos conhecemos.
  await receber(1, "r-mes", "Quero ver");
  await db.exec(
    "UPDATE mimo_redes_conversas SET proxima_em=NULL WHERE envio_id IN (SELECT id FROM mimo_prospeccao_envios WHERE mes IS NULL)",
  );
  const c = await db.query<{ r: Record<string, unknown> }>("SELECT mimo_redes_reservar($1) r", [
    as10(1),
  ]);
  expect(c.rows[0]!.r).toMatchObject({ mensal: true, compras: false, mensagem_campanha: TEXTO });
  await db.exec(
    "DELETE FROM mimo_redes_conversas WHERE envio_id IN (SELECT id FROM mimo_prospeccao_envios WHERE mes IS NOT NULL)",
  );
  await db.query("UPDATE mimo_carteira_unidades SET situacao='Em contato' WHERE id=$1", [
    unidades[2],
  ]);
  await db.query("UPDATE mimo_prospeccao_campanhas SET estado='concluida' WHERE id=$1", [
    primeiro.id,
  ]);
  await limpar();
});

it("quem pede SAIR depois de entrar na fila não recebe, e não entra na do mês seguinte", async () => {
  const mes = await criar([1, 2], { inicio: INICIO });
  await db.query("SELECT mimo_prospeccao_registrar_saida($1,$2,'s1','SAIR')", [chip1, tel(1)]);
  await ligar(mes.id);
  expect(await reservar(as10(1))).toMatchObject({ telefone: tel(2) });
  await limpar();
  expect(await criar([1, 2], { inicio: INICIO })).toMatchObject({ na_fila: 1, pediram_sair: 1 });
  await db.exec("DELETE FROM mimo_prospeccao_saidas");
  await limpar();
});

it("dividir mantém a campanha do mês; mover não mistura; virou o mês, o resto não sai", async () => {
  const mes = await criar([1, 2], { inicio: INICIO });
  const normal = await criarNormal();
  await expect(
    db.query("SELECT mimo_disparo_fila_mover($1,$2,$3,$4,1)", [empresa, admin, mes.id, normal]),
  ).rejects.toThrow("mesmo mês");
  await db.query("SELECT mimo_disparo_fila_dividir($1,$2,$3,$4)", [
    empresa,
    admin,
    mes.id,
    [chip1, chip2],
  ]);
  const partes = await db.query<{ id: string; i: string }>(
    "SELECT id,inicio::text i FROM mimo_prospeccao_campanhas WHERE inicio IS NOT NULL",
  );
  expect(partes.rows.map((p) => p.i)).toEqual([INICIO, INICIO]);
  for (const p of partes.rows) await ligar(p.id);
  expect(await reservar(as10(35))).toBeNull();
  const fim = await db.query(
    "SELECT DISTINCT e.estado,e.motivo,k.estado campanha FROM mimo_prospeccao_envios e JOIN mimo_prospeccao_campanhas k ON k.id=e.campanha_id WHERE e.mes IS NOT NULL",
  );
  expect(fim.rows).toEqual([
    { estado: "pulada", motivo: "O mês da campanha terminou", campanha: "concluida" },
  ]);
});

/** Campanha de primeiro contato, com uma loja nova. */
async function criarNormal() {
  unidades[5] = (
    await db.query<{ id: string }>(
      "INSERT INTO mimo_carteira_unidades(empresa_id,nome) VALUES($1,'U5') RETURNING id",
      [empresa],
    )
  ).rows[0]!.id;
  return (await criar([5])).id;
}
