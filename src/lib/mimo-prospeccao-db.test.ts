import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

// Synthetic, minimal schema: only what migration 0073 reads and writes.
const db = new PGlite();
const empresa = crypto.randomUUID(), gestor = crypto.randomUUID(), vendedor = crypto.randomUUID();
const vAgente = crypto.randomUUID(), vProspeccao = crypto.randomUUID();
const como = (uid: string | null) => db.query("SELECT set_config('teste.uid',$1,false)", [uid ?? ""]);
// Tuesday 01/12/2026, 10:00 in São Paulo.
const TERCA_10H = "2026-12-01T13:00:00Z";
const tel = (n: number) => `55119${String(90000000 + n)}`;

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('teste.uid',true),'')::uuid$$;
    CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor');
    CREATE TABLE empresas(id uuid PRIMARY KEY);
    CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel);
    CREATE FUNCTION tem_papel_empresa(_e uuid,_u uuid,_p empresa_papel[]) RETURNS boolean LANGUAGE sql STABLE AS
      $$SELECT EXISTS(SELECT 1 FROM empresa_membros m WHERE m.empresa_id=_e AND m.user_id=_u AND m.papel=ANY(_p))$$;
    CREATE TABLE mimo_whatsapp_vinculos(id uuid PRIMARY KEY,empresa_id uuid,ativo boolean NOT NULL DEFAULT true);
    CREATE TABLE mimo_agente_config(empresa_id uuid PRIMARY KEY,vinculo_id uuid);
    CREATE TABLE mimo_leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,telefone_normalizado text);
    CREATE TABLE mimo_carteira_unidades(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid NOT NULL,nome text,
      situacao text NOT NULL DEFAULT 'Não abordado',updated_at timestamptz DEFAULT now(),UNIQUE(empresa_id,id));
    CREATE TABLE mimo_carteira_atividades(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,unidade_id uuid,tipo text,
      prazo timestamptz,descricao text,concluida_em timestamptz,resultado text,autor_id uuid);`);
  await db.exec(readFileSync("drizzle/migrations/0073_mimo_prospeccao_carteira.sql", "utf8"));
  await db.exec(readFileSync("drizzle/migrations/0091_mimo_prospeccao_sair.sql", "utf8"));
  await db.query("INSERT INTO auth.users VALUES($1),($2)", [gestor, vendedor]);
  await db.query("INSERT INTO empresas VALUES($1)", [empresa]);
  await db.query("INSERT INTO empresa_membros VALUES($1,$2,'gestor'),($1,$3,'vendedor')", [empresa, gestor, vendedor]);
  await db.query("INSERT INTO mimo_whatsapp_vinculos(id,empresa_id) VALUES($1,$3),($2,$3)", [vAgente, vProspeccao, empresa]);
  await db.query("INSERT INTO mimo_agente_config VALUES($1,$2)", [empresa, vAgente]);
});

async function unidade(nome: string) {
  return (await db.query<{ id: string }>("INSERT INTO mimo_carteira_unidades(empresa_id,nome) VALUES($1,$2) RETURNING id", [empresa, nome])).rows[0]!.id;
}
async function criar(destinos: object[], extra: object = {}) {
  await como(gestor);
  const r = await db.query<{ r: Record<string, number | string> }>("SELECT mimo_prospeccao_criar($1,$2) r", [
    empresa,
    JSON.stringify({ nome: "Franquias teste", mensagem: "Olá! Somos a MiMo, alimentos infantis.", vinculo_id: vProspeccao, limite_diario: 2, destinos, ...extra }),
  ]);
  return r.rows[0]!.r;
}
const reservar = async (agora: string, intervalo = 6) =>
  (await db.query<{ id: string; reserva: string; telefone: string; nome: string; mensagem: string; vinculo_id: string }>(
    "SELECT * FROM mimo_prospeccao_reservar($1,$2)", [intervalo, agora])).rows[0] ?? null;
const concluir = (t: { id: string; reserva: string }, estado: string, messageId: string | null = "m1") =>
  db.query("SELECT mimo_prospeccao_concluir($1,$2,$3,$4,'',$5) ok", [t.id, t.reserva, estado, messageId, "texto enviado"]);
const estados = async (campanha: string) =>
  Object.fromEntries((await db.query<{ telefone: string; estado: string }>(
    "SELECT telefone,estado FROM mimo_prospeccao_envios WHERE campanha_id=$1", [campanha])).rows.map((r) => [r.telefone, r.estado]));

describe("prospecção em massa da Carteira (0073)", () => {
  it("só a gestão cria; o número do agente é recusado; lead existente e telefone inválido ficam fora", async () => {
    const u = await unidade("Unidade A");
    await como(vendedor);
    await expect(db.query("SELECT mimo_prospeccao_criar($1,$2)", [empresa, JSON.stringify({ destinos: [{}] })])).rejects.toThrow("Acesso negado");
    await expect(criar([{ unidade_id: u, telefone: tel(1) }], { vinculo_id: vAgente })).rejects.toThrow("Número de envio inválido");
    // Lead gravado sem o nono dígito, como o WhatsApp informa contas antigas.
    await db.query("INSERT INTO mimo_leads(empresa_id,telefone_normalizado) VALUES($1,$2)", [empresa, tel(2).slice(0, 4) + tel(2).slice(5)]);
    const r = await criar([
      { unidade_id: u, telefone: tel(1), nome: "Ana", unidade: "Unidade A" },
      { unidade_id: u, telefone: tel(2) },
      { unidade_id: u, telefone: "551133334444" },
      { unidade_id: u, telefone: tel(1) },
    ]);
    expect(r).toMatchObject({ total: 4, na_fila: 1, ja_sao_leads: 1, invalidos: 1, ja_abordados: 1 });
    // Nasce pausada: nada sai até a gestão ligar.
    expect(await reservar(TERCA_10H)).toBeNull();
    await db.exec("DELETE FROM mimo_prospeccao_envios; DELETE FROM mimo_prospeccao_campanhas; DELETE FROM mimo_leads");
  });

  it("envia um por vez em horário comercial, com intervalo e limite diário; marca a unidade", async () => {
    const [a, b, c] = [await unidade("U1"), await unidade("U2"), await unidade("U3")];
    const r = await criar([
      { unidade_id: a, telefone: tel(11), nome: "Bia" },
      { unidade_id: b, telefone: tel(12) },
      { unidade_id: c, telefone: tel(13) },
    ]);
    const campanha = String(r.id);
    await como(gestor);
    await db.query("SELECT mimo_prospeccao_estado($1,$2,'ativa')", [empresa, campanha]);
    await como(null);
    // Sábado, domingo, antes das 9h e depois das 18h: nada.
    expect(await reservar("2026-12-05T15:00:00Z")).toBeNull();
    expect(await reservar("2026-12-01T11:59:00Z")).toBeNull();
    expect(await reservar("2026-12-01T21:00:00Z")).toBeNull();
    const t1 = await reservar(TERCA_10H);
    expect(t1).toMatchObject({ telefone: tel(11), nome: "Bia", vinculo_id: vProspeccao, mensagem: "Olá! Somos a MiMo, alimentos infantis." });
    // Envio em andamento e intervalo mínimo seguram o próximo.
    expect(await reservar("2026-12-01T13:03:00Z")).toBeNull();
    expect((await concluir(t1!, "enviada")).rows[0]).toEqual({ ok: true });
    // Repetir a conclusão não faz nada.
    expect((await concluir(t1!, "enviada")).rows[0]).toEqual({ ok: false });
    expect((await db.query<{ situacao: string }>("SELECT situacao FROM mimo_carteira_unidades WHERE id=$1", [a])).rows[0]!.situacao).toBe("Em contato");
    expect((await db.query<{ descricao: string; autor_id: string }>("SELECT descricao,autor_id FROM mimo_carteira_atividades WHERE unidade_id=$1", [a])).rows[0])
      .toMatchObject({ autor_id: gestor, descricao: expect.stringContaining("Bia") });
    expect(await reservar("2026-12-01T13:05:00Z")).toBeNull();
    const t2 = await reservar("2026-12-01T13:07:00Z");
    expect(t2?.telefone).toBe(tel(12));
    await concluir(t2!, "incerta", null);
    // Limite diário de 2 atingido (o incerto conta); no dia seguinte continua.
    expect(await reservar("2026-12-01T15:00:00Z")).toBeNull();
    const t3 = await reservar("2026-12-02T13:00:00Z");
    expect(t3?.telefone).toBe(tel(13));
    await concluir(t3!, "enviada");
    expect(await estados(campanha)).toEqual({ [tel(11)]: "enviada", [tel(12)]: "incerta", [tel(13)]: "enviada" });
    // Sem pendentes: a campanha conclui sozinha e nada é repetido.
    expect(await reservar("2026-12-02T14:00:00Z")).toBeNull();
    expect((await db.query<{ estado: string }>("SELECT estado FROM mimo_prospeccao_campanhas WHERE id=$1", [campanha])).rows[0]!.estado).toBe("concluida");
  });

  it("pula quem virou lead ou cuja unidade já foi abordada, pausa na hora e nunca repete um número", async () => {
    const [a, b, c] = [await unidade("U4"), await unidade("U5"), await unidade("U6")];
    const r = await criar([
      { unidade_id: a, telefone: tel(21) },
      { unidade_id: b, telefone: tel(22) },
      { unidade_id: c, telefone: tel(23) },
      // Já abordado na campanha anterior: não entra de novo.
      { unidade_id: c, telefone: tel(11) },
    ], { limite_diario: 50 });
    expect(r).toMatchObject({ na_fila: 3, ja_abordados: 1 });
    const campanha = String(r.id);
    await como(gestor);
    await db.query("SELECT mimo_prospeccao_estado($1,$2,'ativa')", [empresa, campanha]);
    await db.query("INSERT INTO mimo_leads(empresa_id,telefone_normalizado) VALUES($1,$2)", [empresa, tel(21)]);
    await db.query("UPDATE mimo_carteira_unidades SET situacao='Em negociação' WHERE id=$1", [b]);
    await como(null);
    const t = await reservar("2026-12-03T13:00:00Z");
    expect(t?.telefone).toBe(tel(23));
    expect(await estados(campanha)).toMatchObject({ [tel(21)]: "pulada", [tel(22)]: "pulada", [tel(23)]: "enviando" });
    await como(gestor);
    await db.query("SELECT mimo_prospeccao_estado($1,$2,'pausada')", [empresa, campanha]);
    await como(null);
    expect(await reservar("2026-12-03T14:00:00Z")).toBeNull();
    // O número do agente nunca envia: se a campanha apontar para ele, é pausada.
    await db.query("UPDATE mimo_prospeccao_campanhas SET estado='ativa' WHERE id=$1", [campanha]);
    await db.query("UPDATE mimo_agente_config SET vinculo_id=$1", [vProspeccao]);
    expect(await reservar("2026-12-03T15:00:00Z")).toBeNull();
    expect((await db.query<{ estado: string }>("SELECT estado FROM mimo_prospeccao_campanhas WHERE id=$1", [campanha])).rows[0]!.estado).toBe("pausada");
  });

  it("número fora do ar devolve a mensagem à fila e pausa com aviso; envio interrompido vira incerto, sem repetir", async () => {
    await db.query("UPDATE mimo_agente_config SET vinculo_id=$1", [vAgente]);
    const [a, b] = [await unidade("U7"), await unidade("U8")];
    const r = await criar([{ unidade_id: a, telefone: tel(31) }, { unidade_id: b, telefone: tel(32) }], { limite_diario: 50 });
    const campanha = String(r.id);
    await como(gestor);
    await db.query("SELECT mimo_prospeccao_estado($1,$2,'ativa')", [empresa, campanha]);
    await como(null);
    const t = await reservar("2026-12-07T13:00:00Z");
    expect(t?.telefone).toBe(tel(31));
    await db.query("SELECT mimo_prospeccao_concluir($1,$2,'pendente',NULL,$3,'')", [t!.id, t!.reserva, "Pausada sozinha: número desconectado."]);
    expect(await estados(campanha)).toEqual({ [tel(31)]: "pendente", [tel(32)]: "pendente" });
    expect((await db.query<{ estado: string; aviso: string }>("SELECT estado,aviso FROM mimo_prospeccao_campanhas WHERE id=$1", [campanha])).rows[0])
      .toEqual({ estado: "pausada", aviso: "Pausada sozinha: número desconectado." });
    expect((await db.query("SELECT 1 FROM mimo_carteira_atividades WHERE unidade_id=$1", [a])).rows).toHaveLength(0);
    // Religar limpa o aviso; a mensagem devolvida não conta no intervalo nem no limite.
    await como(gestor);
    await db.query("SELECT mimo_prospeccao_estado($1,$2,'ativa')", [empresa, campanha]);
    await como(null);
    expect((await db.query<{ aviso: string }>("SELECT aviso FROM mimo_prospeccao_campanhas WHERE id=$1", [campanha])).rows[0]!.aviso).toBe("");
    const t2 = await reservar("2026-12-07T13:01:00Z");
    expect(t2?.telefone).toBe(tel(31));
    // O processo caiu sem registrar o resultado: 20 minutos depois o envio vira incerto e a fila segue.
    const t3 = await reservar("2026-12-07T13:21:00Z");
    expect(t3?.telefone).toBe(tel(32));
    expect(await estados(campanha)).toEqual({ [tel(31)]: "incerta", [tel(32)]: "enviando" });
  });

  it("SAIR (0091): bloqueia para sempre, pula a fila antes do envio, registra na Carteira e não repete", async () => {
    const [a, b, c] = [await unidade("U9"), await unidade("U10"), await unidade("U11")];
    const r = await criar([
      { unidade_id: a, telefone: tel(41), nome: "Rui" },
      { unidade_id: b, telefone: tel(42) },
      { unidade_id: c, telefone: tel(43) },
    ], { limite_diario: 50 });
    const campanha = String(r.id);
    await como(gestor);
    await db.query("SELECT mimo_prospeccao_estado($1,$2,'ativa')", [empresa, campanha]);
    await como(null);
    const sair = async (telefone: string, vinculo = vProspeccao, id = crypto.randomUUID()) =>
      (await db.query<{ r: Record<string, unknown> }>("SELECT mimo_prospeccao_registrar_saida($1,$2,$3,'SAIR') r", [vinculo, telefone, id])).rows[0]!.r;
    const t1 = await reservar("2026-12-08T13:00:00Z");
    expect(t1?.telefone).toBe(tel(41));
    await concluir(t1!, "enviada");
    // Resposta SAIR chega sem o nono dígito (conta antiga): mesma pessoa.
    expect(await sair(tel(41).slice(0, 4) + tel(41).slice(5))).toEqual({ registrada: true, nova: true });
    // Webhook repetido: nada muda, nenhuma atividade duplicada.
    expect(await sair(tel(41))).toEqual({ registrada: true, nova: false });
    expect((await db.query<{ telefone: string }>("SELECT telefone FROM mimo_prospeccao_saidas")).rows).toEqual([{ telefone: tel(41) }]);
    expect((await db.query<{ situacao: string }>("SELECT situacao FROM mimo_carteira_unidades WHERE id=$1", [a])).rows[0]!.situacao).toBe("Sem interesse");
    const atividades = (await db.query<{ resultado: string; descricao: string }>("SELECT resultado,descricao FROM mimo_carteira_atividades WHERE unidade_id=$1 ORDER BY resultado", [a])).rows;
    expect(atividades).toEqual([
      { resultado: "Mensagem enviada", descricao: expect.any(String) },
      { resultado: "Pediu para sair (SAIR)", descricao: expect.stringContaining("Rui") },
    ]);
    expect((await db.query<{ saiu_em: string | null }>("SELECT saiu_em FROM mimo_prospeccao_envios WHERE telefone=$1", [tel(41)])).rows[0]!.saiu_em).not.toBeNull();
    // Escreveu SAIR no número de prospecção antes de receber: o envio na fila é pulado na hora.
    expect(await sair(tel(42))).toEqual({ registrada: true, nova: true });
    expect(await estados(campanha)).toMatchObject({ [tel(42)]: "pulada" });
    // Saída gravada por fora (outra forma do número): conferida imediatamente antes do envio.
    await db.query("INSERT INTO mimo_prospeccao_saidas(empresa_id,telefone) VALUES($1,$2)", [empresa, tel(43).slice(0, 4) + tel(43).slice(5)]);
    expect(await reservar("2026-12-08T14:00:00Z")).toBeNull();
    expect((await db.query<{ estado: string; motivo: string }>("SELECT estado,motivo FROM mimo_prospeccao_envios WHERE telefone=$1", [tel(43)])).rows[0])
      .toEqual({ estado: "pulada", motivo: "Pediu para não receber mensagens (SAIR)" });
    // Telefone nunca prospectado escrevendo SAIR no número do agente: não é da prospecção, nada é gravado.
    expect(await sair(tel(99), vAgente)).toEqual({ registrada: false, motivo: "fora_da_prospeccao" });
    // Unidade já em negociação continua em negociação; a saída é registrada mesmo assim.
    const e2 = await unidade("U13");
    const r3 = await criar([{ unidade_id: e2, telefone: tel(45) }], { limite_diario: 50 });
    await como(gestor);
    await db.query("SELECT mimo_prospeccao_estado($1,$2,'ativa')", [empresa, String(r3.id)]);
    await como(null);
    const t3 = await reservar("2026-12-09T13:00:00Z");
    expect(t3?.telefone).toBe(tel(45));
    await concluir(t3!, "enviada");
    await db.query("UPDATE mimo_carteira_unidades SET situacao='Em negociação' WHERE id=$1", [e2]);
    expect(await sair(tel(45))).toEqual({ registrada: true, nova: true });
    expect((await db.query<{ situacao: string }>("SELECT situacao FROM mimo_carteira_unidades WHERE id=$1", [e2])).rows[0]!.situacao).toBe("Em negociação");
    // Nova campanha: quem saiu não entra na fila.
    const d = await unidade("U12");
    await expect(criar([{ unidade_id: d, telefone: tel(41) }])).rejects.toThrow("Nenhum contato novo");
    const r2 = await criar([{ unidade_id: d, telefone: tel(41) }, { unidade_id: d, telefone: tel(44) }]);
    expect(r2).toMatchObject({ na_fila: 1, pediram_sair: 1 });
    // Só o servidor registra saídas.
    await db.exec("SET ROLE authenticated");
    try {
      await expect(db.query("SELECT mimo_prospeccao_registrar_saida($1,$2,NULL,'SAIR')", [vProspeccao, tel(44)])).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec("RESET ROLE");
    }
  });
});
