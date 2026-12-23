import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, it } from "vitest";

const db = new PGlite();
const MIGRACAO = readFileSync("drizzle/migrations/0094_mimo_agente_redes.sql", "utf8");
const empresa = crypto.randomUUID(),
  usuario = crypto.randomUUID(),
  chip = crypto.randomUUID(),
  campanha = crypto.randomUUID(),
  loja = crypto.randomUUID(),
  lojaAntiga = crypto.randomUUID(),
  envio = crypto.randomUUID(),
  envioAntigo = crypto.randomUUID(),
  lead = crypto.randomUUID();
const TEL = "5541999990001",
  TEL_ANTIGO = "5541999990002";
// Segunda-feira, 12h em São Paulo (dentro do horário).
const SEGUNDA = "2030-01-07 12:00:00-03";

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE empresas(id uuid PRIMARY KEY);
    CREATE TABLE mimo_whatsapp_vinculos(id uuid PRIMARY KEY, empresa_id uuid, instancia_id uuid,
      finalidade text, ativo boolean DEFAULT true, numero_comercial text);
    CREATE TABLE mimo_prospeccao_campanhas(id uuid PRIMARY KEY, empresa_id uuid, nome text, vinculo_id uuid, criado_por uuid);
    CREATE TABLE mimo_prospeccao_envios(id uuid PRIMARY KEY, ordem bigint GENERATED ALWAYS AS IDENTITY, empresa_id uuid,
      campanha_id uuid, unidade_id uuid, nome text DEFAULT '', telefone text, estado text, texto text DEFAULT '', enviado_em timestamptz);
    CREATE TABLE mimo_prospeccao_saidas(empresa_id uuid, telefone text);
    CREATE FUNCTION mimo_prospeccao_telefones(_tel text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
      SELECT CASE WHEN _tel ~ '^55[1-9][0-9]9[0-9]{8}$' THEN ARRAY[_tel, left(_tel,4) || right(_tel,8)]
       WHEN _tel ~ '^55[1-9][0-9][0-9]{8}$' THEN ARRAY[_tel, left(_tel,4) || '9' || right(_tel,8)] ELSE ARRAY[_tel] END $$;
    CREATE TABLE mimo_carteira_unidades(id uuid PRIMARY KEY, empresa_id uuid, nome text, rede text DEFAULT '',
      cidade text DEFAULT '', uf text DEFAULT '', situacao text, updated_at timestamptz);
    CREATE TABLE mimo_carteira_atividades(empresa_id uuid, unidade_id uuid, tipo text, prazo timestamptz, descricao text,
      concluida_em timestamptz, resultado text, autor_id uuid);
    CREATE TABLE mimo_carteira_contatos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, nome text DEFAULT '',
      telefone text DEFAULT '', whatsapp text DEFAULT '', email text DEFAULT '');
    CREATE TABLE mimo_carteira_contato_unidades(empresa_id uuid, unidade_id uuid, contato_id uuid, papel text,
      PRIMARY KEY(unidade_id, contato_id));
    CREATE TABLE mimo_agente_materiais(id uuid PRIMARY KEY, empresa_id uuid, tipo text, path text, mime text,
      ativo boolean DEFAULT true, created_at timestamptz DEFAULT now());
    CREATE TABLE mimo_leads(id uuid PRIMARY KEY, empresa_id uuid, telefone_normalizado text);
    CREATE TABLE mimo_whatsapp_eventos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), empresa_id uuid, vinculo_id uuid,
      lead_id uuid, message_id text, direcao text, texto text, contato_em timestamptz);

    INSERT INTO empresas VALUES ('${empresa}'); INSERT INTO auth.users VALUES ('${usuario}');
    INSERT INTO mimo_whatsapp_vinculos VALUES ('${chip}','${empresa}',gen_random_uuid(),'entrada',true,'555381003562');
    INSERT INTO mimo_prospeccao_campanhas VALUES ('${campanha}','${empresa}','Mundo Verde · piloto chip 1','${chip}','${usuario}');
    INSERT INTO mimo_carteira_unidades VALUES
      ('${loja}','${empresa}','Mundo Verde Água Verde','Mundo Verde','Curitiba','PR','Em contato',now()),
      ('${lojaAntiga}','${empresa}','Mundo Verde Batel','Mundo Verde','Curitiba','PR','Em contato',now());
    INSERT INTO mimo_prospeccao_envios(id,empresa_id,campanha_id,unidade_id,nome,telefone,estado,texto,enviado_em) VALUES
      ('${envioAntigo}','${empresa}','${campanha}','${lojaAntiga}','Loja','${TEL_ANTIGO}','enviada','Olá! Quem fala é o time da MiMo.',now() - interval '2 hours'),
      ('${envio}','${empresa}','${campanha}','${loja}','Loja','${TEL}','enviada','Olá! Quem fala é o time da MiMo.',now() - interval '1 hour');
    INSERT INTO mimo_agente_materiais VALUES (gen_random_uuid(),'${empresa}','catalogo','${empresa}/c.pdf','application/pdf',true,now());
    -- Resposta que chegou antes da migração: entra na fila ao aplicar.
    INSERT INTO mimo_leads VALUES ('${lead}','${empresa}','${TEL_ANTIGO}');
    INSERT INTO mimo_whatsapp_eventos(empresa_id,vinculo_id,lead_id,message_id,direcao,texto,contato_em)
      VALUES ('${empresa}','${chip}','${lead}','antiga-1','recebida','Bom dia, o contato de compras é a Mirian.',now() - interval '30 minutes');
  `);
  await db.exec(MIGRACAO);
});

const receber = (tel: string, id: string, texto: string) =>
  db.query<{ r: { registrada: boolean; nova?: boolean; motivo?: string } }>(
    "SELECT mimo_redes_receber($1,$2,$3,$4) r",
    [chip, tel, id, texto],
  );
const reservar = (agora = SEGUNDA) =>
  db.query<{ r: Record<string, unknown> | null }>("SELECT mimo_redes_reservar($1::timestamptz) r", [
    agora,
  ]);

it("só o servidor acessa as tabelas do agente das redes", async () => {
  for (const papel of ["anon", "authenticated"]) {
    await db.exec(`SET ROLE ${papel}`);
    await expect(db.query("SELECT * FROM mimo_redes_conversas")).rejects.toThrow(/permission/);
    await expect(db.query("SELECT * FROM mimo_redes_mensagens")).rejects.toThrow(/permission/);
    await db.exec("RESET ROLE");
  }
});

it("a resposta que chegou antes da migração entra na fila", async () => {
  const c = await db.query<{ estado: string; n: number }>(
    `SELECT c.estado, (SELECT count(*)::int FROM mimo_redes_mensagens m WHERE m.conversa_id = c.id) n
     FROM mimo_redes_conversas c WHERE c.envio_id = $1`,
    [envioAntigo],
  );
  expect(c.rows).toEqual([{ estado: "agente", n: 1 }]);
});

it("registra a resposta da loja, junta mensagens e ignora quem não recebeu campanha", async () => {
  expect((await receber("5511988887777", "x1", "oi")).rows[0].r).toMatchObject({
    registrada: false,
    motivo: "fora_da_prospeccao",
  });
  // WhatsApp informa sem o nono dígito: é o mesmo envio.
  expect((await receber("554199990001", "m1", "Bom dia")).rows[0].r).toMatchObject({
    registrada: true,
    nova: true,
  });
  expect((await receber(TEL, "m1", "Bom dia")).rows[0].r).toMatchObject({ nova: false });
  await receber(TEL, "m2", "Sou eu que compro");
  const c = await db.query<{ n: number; espera: boolean }>(
    `SELECT (SELECT count(*)::int FROM mimo_redes_mensagens m WHERE m.conversa_id = c.id) n,
      c.proxima_em > now() espera FROM mimo_redes_conversas c WHERE envio_id = $1`,
    [envio],
  );
  expect(c.rows).toEqual([{ n: 2, espera: true }]);
});

it("só reserva de segunda a sábado, das 8h às 20h", async () => {
  expect((await reservar("2030-01-06 12:00:00-03")).rows[0].r).toBeNull(); // domingo
  expect((await reservar("2030-01-07 20:30:00-03")).rows[0].r).toBeNull();
  expect((await reservar("2030-01-07 07:59:00-03")).rows[0].r).toBeNull();
});

it("reserva com histórico e catálogo; a equipe que responde pelo celular faz o agente parar", async () => {
  const a = (await reservar()).rows[0].r!;
  expect(a).toMatchObject({ telefone: TEL_ANTIGO, unidade: { rede: "Mundo Verde" } });
  expect(a.catalogo).toMatchObject({ mime: "application/pdf" });
  const b = (await reservar()).rows[0].r!;
  expect(b.telefone).toBe("554199990001");
  expect((b.mensagens as unknown[]).length).toBe(2);
  expect((await reservar()).rows[0].r).toBeNull(); // as duas já reservadas

  expect(
    (
      await db.query<{ ok: boolean }>("SELECT mimo_redes_preparar($1,$2,$3) ok", [
        b.id,
        b.reserva,
        "Que ótimo!",
      ])
    ).rows[0].ok,
  ).toBe(true);
  // Eco do próprio agente e da mensagem da campanha não contam como equipe.
  const eco = (texto: string, id: string) =>
    db.query<{ r: { equipe: boolean } }>("SELECT mimo_redes_eco($1,$2,$3,$4) r", [
      chip,
      TEL,
      id,
      texto,
    ]);
  expect((await eco("Que  ótimo!", "e1")).rows[0].r.equipe).toBe(false);
  expect((await eco("Olá! Quem fala é o time da MiMo.", "e0")).rows[0].r.equipe).toBe(false);
  expect((await eco("Oi, aqui é a Ana do comercial", "e2")).rows[0].r.equipe).toBe(true);
  const c = await db.query<{ estado: string }>(
    "SELECT estado FROM mimo_redes_conversas WHERE id = $1",
    [b.id],
  );
  expect(c.rows[0].estado).toBe("equipe");
  // Assumida: não envia.
  expect(
    (
      await db.query<{ ok: boolean }>("SELECT mimo_redes_preparar($1,$2,$3) ok", [
        b.id,
        b.reserva,
        "x",
      ])
    ).rows[0].ok,
  ).toBe(false);
  await db.query("SELECT mimo_redes_concluir($1,$2,$3)", [
    b.id,
    b.reserva,
    { envio: "cancelada", erro: "assumida" },
  ]);

  // Conversa antiga: contato de compras indicado vira Comprador na Carteira e vai para a equipe.
  await db.query("SELECT mimo_redes_preparar($1,$2,$3)", [a.id, a.reserva, "Agradeço!"]);
  await db.query("SELECT mimo_redes_concluir($1,$2,$3)", [
    a.id,
    a.reserva,
    {
      envio: "enviada",
      texto: "Agradeço! Nossa equipe vai falar com a Mirian.",
      message_id: "s1",
      estado: "equipe",
      motivo: "Indicou o contato de compras.",
      contato_compras: { nome: "Mirian", telefone: "5541999126763" },
      catalogo: false,
      interesse: "sim",
      resumo: "Compras com a Mirian.",
    },
  ]);
  const conv = await db.query<{ estado: string; respostas: number; contato: string }>(
    "SELECT estado, respostas, contato_compras->>'nome' contato FROM mimo_redes_conversas WHERE id = $1",
    [a.id],
  );
  expect(conv.rows[0]).toEqual({ estado: "equipe", respostas: 1, contato: "Mirian" });
  const contato = await db.query<{ nome: string; whatsapp: string; papel: string }>(
    `SELECT ct.nome, ct.whatsapp, cu.papel FROM mimo_carteira_contatos ct
     JOIN mimo_carteira_contato_unidades cu ON cu.contato_id = ct.id WHERE cu.unidade_id = $1`,
    [lojaAntiga],
  );
  expect(contato.rows).toEqual([{ nome: "Mirian", whatsapp: "5541999126763", papel: "Comprador" }]);
  const atv = await db.query<{ descricao: string; resultado: string }>(
    "SELECT descricao, resultado FROM mimo_carteira_atividades WHERE unidade_id = $1",
    [lojaAntiga],
  );
  expect(atv.rows[0].resultado).toBe("Passado para a equipe");
  expect(atv.rows[0].descricao).toMatch(/Contato de compras: Mirian/);
});

it("sem interesse marca a unidade; quem pediu SAIR não é respondido; desligado não reserva", async () => {
  await db.query(
    "UPDATE mimo_redes_conversas SET estado = 'agente', proxima_em = now(), reserva = NULL WHERE envio_id = $1",
    [envio],
  );
  const r = (await reservar()).rows[0].r!;
  await db.query("SELECT mimo_redes_concluir($1,$2,$3)", [
    r.id,
    r.reserva,
    {
      envio: "enviada",
      texto: "Agradeço!",
      message_id: "s2",
      estado: "encerrada",
      motivo: "Sem interesse",
      interesse: "nao",
    },
  ]);
  const u = await db.query<{ situacao: string }>(
    "SELECT situacao FROM mimo_carteira_unidades WHERE id = $1",
    [loja],
  );
  expect(u.rows[0].situacao).toBe("Sem interesse");

  await db.query(
    "UPDATE mimo_redes_conversas SET estado = 'agente', proxima_em = now(), reserva = NULL WHERE envio_id = $1",
    [envio],
  );
  await db.query("INSERT INTO mimo_redes_agente(empresa_id, ativo) VALUES ($1, false)", [empresa]);
  expect((await reservar()).rows[0].r).toBeNull();
  await db.query("UPDATE mimo_redes_agente SET ativo = true WHERE empresa_id = $1", [empresa]);
  await db.query("INSERT INTO mimo_prospeccao_saidas VALUES ($1, $2)", [empresa, TEL]);
  expect((await reservar()).rows[0].r).toBeNull();
  expect((await receber(TEL, "m9", "?")).rows[0].r).toMatchObject({
    registrada: false,
    motivo: "saiu",
  });
});

it("três falhas seguidas passam a conversa para a equipe", async () => {
  await db.query("DELETE FROM mimo_prospeccao_saidas");
  await db.query(
    "UPDATE mimo_redes_conversas SET estado = 'agente', proxima_em = now(), reserva = NULL, tentativas = 0 WHERE envio_id = $1",
    [envio],
  );
  for (let i = 0; i < 3; i++) {
    const r = (await reservar()).rows[0].r!;
    await db.query("SELECT mimo_redes_concluir($1,$2,$3)", [
      r.id,
      r.reserva,
      { envio: "falha", erro: "UAZAPI 500" },
    ]);
    await db.query("UPDATE mimo_redes_conversas SET proxima_em = now() WHERE envio_id = $1", [
      envio,
    ]);
  }
  expect((await reservar()).rows[0].r).toBeNull();
  const c = await db.query<{ estado: string }>(
    "SELECT estado FROM mimo_redes_conversas WHERE envio_id = $1",
    [envio],
  );
  expect(c.rows[0].estado).toBe("equipe");
});

it("a migração pode ser aplicada de novo", async () => {
  await db.exec(MIGRACAO);
});

const COMPRAS = readFileSync("drizzle/migrations/0095_mimo_redes_chamar_compras.sql", "utf8");
const reservarCompras = (agora = SEGUNDA) =>
  db.query<{ r: Record<string, unknown> | null }>("SELECT mimo_redes_compras_reservar($1) AS r", [
    agora,
  ]);

it("0095: conversas que já tinham contato de compras não são chamadas de novo", async () => {
  await db.query(
    `UPDATE mimo_redes_conversas SET contato_compras = '{"nome":"Mirian","telefone":"5541999126763"}'
     WHERE envio_id = $1`,
    [envio],
  );
  await db.exec(COMPRAS);
  await db.query("UPDATE mimo_redes_conversas SET updated_at = now() - interval '5 minutes'");
  expect((await reservarCompras()).rows[0].r).toBeNull();
});

it("0095: chama o contato de compras uma vez, no horário, e registra na Carteira", async () => {
  await db.query(
    `UPDATE mimo_redes_conversas SET compras_chamado_em = NULL, compras_tentativas = 0,
       updated_at = now() - interval '5 minutes' WHERE envio_id = $1`,
    [envio],
  );
  expect((await reservarCompras("2030-01-06 12:00:00-03")).rows[0].r).toBeNull(); // domingo
  const r = (await reservarCompras()).rows[0].r!;
  expect(r).toMatchObject({
    pular: false,
    telefone: "5541999126763",
    nome: "Mirian",
    loja: "Mundo Verde Água Verde",
    rede: "Mundo Verde",
    vinculo_id: chip,
  });
  expect((await reservarCompras()).rows[0].r).toBeNull(); // já reservado
  await db.query("SELECT mimo_redes_compras_registrar($1,$2,$3,true)", [
    r.id,
    "Olá, Mirian!",
    "m-c1",
  ]);
  const m = await db.query<{ texto: string }>(
    "SELECT texto FROM mimo_redes_mensagens WHERE message_id = 'm-c1'",
  );
  expect(m.rows[0].texto).toBe("Para Mirian: Olá, Mirian!");
  const a = await db.query<{ descricao: string; resultado: string }>(
    "SELECT descricao, resultado FROM mimo_carteira_atividades WHERE resultado = 'Contato de compras chamado'",
  );
  expect(a.rows[0].descricao).toMatch(/Mirian \(5541999126763\) chamado pelo chip/);
  const c = await db.query<{ estado: string; motivo: string }>(
    "SELECT estado, motivo FROM mimo_redes_conversas WHERE envio_id = $1",
    [envio],
  );
  expect(c.rows[0]).toEqual({
    estado: "equipe",
    motivo: "Chamamos Mirian pelo chip. A resposta chega em Leads.",
  });
});

it("0095: falha tenta de novo até 3 vezes; quem pediu para sair é pulado", async () => {
  await db.query(
    `UPDATE mimo_redes_conversas SET compras_chamado_em = NULL, compras_tentativas = 0,
       updated_at = now() - interval '5 minutes' WHERE envio_id = $1`,
    [envio],
  );
  for (let i = 0; i < 3; i++) {
    const r = (await reservarCompras()).rows[0].r!;
    expect(r.pular).toBe(false);
    await db.query("SELECT mimo_redes_compras_registrar($1,'x',NULL,false)", [r.id]);
    await db.query("UPDATE mimo_redes_conversas SET updated_at = now() - interval '5 minutes'");
  }
  expect((await reservarCompras()).rows[0].r).toBeNull();
  await db.query(
    `UPDATE mimo_redes_conversas SET compras_chamado_em = NULL, compras_tentativas = 0,
       updated_at = now() - interval '5 minutes' WHERE envio_id = $1`,
    [envio],
  );
  await db.query("INSERT INTO mimo_prospeccao_saidas VALUES ($1, '554199126763')", [empresa]);
  expect((await reservarCompras()).rows[0].r).toMatchObject({ pular: true });
  expect((await reservarCompras()).rows[0].r).toBeNull();
  await db.exec(COMPRAS);
});

it("0096: eco do catálogo (anexo sem legenda) não para o agente; texto da equipe para", async () => {
  await db.exec(readFileSync("drizzle/migrations/0096_mimo_redes_eco_catalogo.sql", "utf8"));
  await db.query("DELETE FROM mimo_prospeccao_saidas");
  await db.query(
    "DELETE FROM mimo_redes_mensagens WHERE conversa_id IN (SELECT id FROM mimo_redes_conversas WHERE envio_id = $1)",
    [envio],
  );
  await db.query(
    "UPDATE mimo_redes_conversas SET estado = 'agente', proxima_em = now(), reserva = NULL, tentativas = 0, pendente = NULL WHERE envio_id = $1",
    [envio],
  );
  const estado = async () =>
    (
      await db.query<{ estado: string }>(
        "SELECT estado FROM mimo_redes_conversas WHERE envio_id = $1",
        [envio],
      )
    ).rows[0].estado;
  const eco = (texto: string, id: string) =>
    db.query<{ r: { equipe: boolean } }>("SELECT mimo_redes_eco($1,$2,$3,$4) r", [
      chip,
      TEL,
      id,
      texto,
    ]);
  // Sem o agente enviando nada: anexo é da equipe (alguém mandou foto pelo celular).
  expect((await eco("[imagem]", "c0")).rows[0].r.equipe).toBe(true);
  await db.query(
    "UPDATE mimo_redes_conversas SET estado = 'agente', proxima_em = now() WHERE envio_id = $1",
    [envio],
  );
  await db.query("DELETE FROM mimo_redes_mensagens WHERE direcao = 'equipe'");
  const r = (await reservar()).rows[0].r!;
  await db.query("SELECT mimo_redes_preparar($1,$2,$3)", [r.id, r.reserva, "Segue o catálogo!"]);
  // Durante o envio: o eco do PDF chega sem legenda.
  expect((await eco("[anexo indisponivel]", "c1")).rows[0].r.equipe).toBe(false);
  await db.query("SELECT mimo_redes_concluir($1,$2,$3)", [
    r.id,
    r.reserva,
    {
      envio: "enviada",
      texto: "Segue o catálogo!",
      message_id: "c2",
      estado: "agente",
      catalogo: true,
      interesse: "sim",
    },
  ]);
  // Logo depois da resposta (eco atrasado, outro id): ainda do agente.
  expect((await eco("[documento]", "c3")).rows[0].r.equipe).toBe(false);
  expect(await estado()).toBe("agente");
  // 0100: a própria campanha com imagem volta como "[imagem] legenda" e não é a equipe.
  const m100 = readFileSync("drizzle/migrations/0100_mimo_campanha_imagem.sql", "utf8");
  const inicio = m100.indexOf("CREATE OR REPLACE FUNCTION public.mimo_redes_eco");
  expect(inicio).toBeGreaterThan(0);
  await db.exec(m100.slice(inicio, m100.indexOf("NOTIFY pgrst")));
  await db.query(
    "UPDATE mimo_redes_mensagens SET created_at = now() - interval '1 hour' WHERE direcao = 'enviada'",
  );
  const legenda = (
    await db.query<{ texto: string }>("SELECT texto FROM mimo_prospeccao_envios WHERE id = $1", [
      envio,
    ])
  ).rows[0].texto;
  expect(legenda).not.toBe("");
  expect((await eco(`[imagem] ${legenda}`, "c5")).rows[0].r.equipe).toBe(false);
  expect(await estado()).toBe("agente");
  // Texto digitado pela equipe para o agente na hora.
  expect((await eco("Oi, aqui é a Ana", "c4")).rows[0].r.equipe).toBe(true);
  expect(await estado()).toBe("equipe");
  await db.exec(readFileSync("drizzle/migrations/0096_mimo_redes_eco_catalogo.sql", "utf8"));
});

it("0101: resposta do contato de compras vira conversa do agente, com a mensagem que o chamou", async () => {
  await db.exec(
    `CREATE OR REPLACE FUNCTION mimo_redes_ligado(_e uuid, _v uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';`,
  );
  await db.exec(readFileSync("drizzle/migrations/0101_mimo_redes_contato_compras.sql", "utf8"));
  await db.query(
    "UPDATE mimo_redes_conversas SET estado = 'equipe', proxima_em = NULL, reserva = NULL WHERE envio_id = $1",
    [envio],
  );
  // O teste da 0096 apagou o registro da chamada; volta como mimo_redes_compras_registrar grava.
  await db.query(
    "INSERT INTO mimo_redes_mensagens(conversa_id, direcao, texto, message_id) SELECT id, 'equipe', 'Para Mirian: Olá, Mirian!', 'm-c2' FROM mimo_redes_conversas WHERE envio_id = $1",
    [envio],
  );
  // Mirian (indicada e chamada no teste da 0095) responde com áudio, sem o nono dígito.
  expect((await receber("554199126763", "audio-1", "[audio]")).rows[0].r).toMatchObject({
    registrada: true,
    nova: true,
  });
  const r = (await reservar()).rows[0].r!;
  expect(r).toMatchObject({
    compras: true,
    telefone: "554199126763",
    contato: "Mirian",
    contato_compras: null,
    mensagem_campanha: "Olá, Mirian!",
    unidade: expect.objectContaining({ nome: "Mundo Verde Água Verde" }),
    mensagens: [
      expect.objectContaining({ direcao: "recebida", texto: "[audio]", message_id: "audio-1" }),
    ],
  });
  // A loja continua na conversa dela; o eco da equipe para só a conversa de quem recebeu.
  const loja = await db.query<{ n: number }>(
    "SELECT count(*)::int n FROM mimo_redes_mensagens m JOIN mimo_redes_conversas c ON c.id = m.conversa_id WHERE c.origem_id IS NULL AND m.message_id = 'audio-1'",
  );
  expect(loja.rows[0].n).toBe(0);
  expect(
    (
      await db.query<{ r: { equipe: boolean } }>(
        "SELECT mimo_redes_eco($1,$2,'eq-1','Oi Mirian, aqui é a Ana') r",
        [chip, "554199126763"],
      )
    ).rows[0].r.equipe,
  ).toBe(true);
  const c = await db.query<{ estado: string }>(
    "SELECT estado FROM mimo_redes_conversas WHERE origem_id IS NOT NULL",
  );
  expect(c.rows).toEqual([{ estado: "equipe" }]);
  // Quem não foi chamado por este chip continua fora.
  expect((await receber("5541988887777", "x-1", "Oi")).rows[0].r).toMatchObject({
    registrada: false,
  });
  await db.exec(readFileSync("drizzle/migrations/0101_mimo_redes_contato_compras.sql", "utf8"));
});

it("lembrete do catálogo: a reserva feita pelo servidor vale para preparar e concluir", async () => {
  const c = await db.query<{ id: string }>(
    `UPDATE mimo_redes_conversas SET estado='agente', catalogo_enviado=true, proxima_em=NULL, motivo='',
     reserva=gen_random_uuid(), reservado_em=clock_timestamp() WHERE envio_id=$1 RETURNING id`,
    [envio],
  );
  const id = c.rows[0].id;
  const r = await db.query<{ ok: boolean }>(
    "SELECT mimo_redes_preparar(id, reserva, 'Lembrete') ok FROM mimo_redes_conversas WHERE id=$1",
    [id],
  );
  expect(r.rows[0].ok).toBe(true);
  await db.query(
    `SELECT mimo_redes_concluir(id, reserva, '{"envio":"enviada","texto":"Lembrete","message_id":"lem-1","estado":"agente"}')
     FROM mimo_redes_conversas WHERE id=$1`,
    [id],
  );
  const f = await db.query(
    "SELECT estado, motivo, proxima_em, reserva, catalogo_enviado FROM mimo_redes_conversas WHERE id=$1",
    [id],
  );
  expect(f.rows[0]).toEqual({
    estado: "agente",
    motivo: "",
    proxima_em: null,
    reserva: null,
    catalogo_enviado: true,
  });
});
