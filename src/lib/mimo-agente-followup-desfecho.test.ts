import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import {
  followupNoPrazoAgente,
  ultimaRespostaPermitidaAgente,
  configAgenteSchema,
} from "./mimo-agente";
import {
  lembreteAgente,
  perguntaPendenteAgente,
  semLembretesComPerguntaAgente,
  textoLembreteAgente,
} from "./mimo-agente-lembretes";
import {
  opcoesPerguntaAgente,
  PERGUNTA_ASSUNTO_AGENTE,
  PERGUNTA_RAMO_AGENTE,
} from "./mimo-agente-opcoes";

type M = { role: "user" | "assistant"; content: string };
const u = (content: string): M => ({ role: "user", content });
const a = (content: string): M => ({ role: "assistant", content });

describe("lembretes até o desfecho (texto)", () => {
  it("repete a pergunta de qualificação pendente em texto, sem reenviar os botões", () => {
    const mensagens = [u("Oi, quero revender"), a(`Que bom! ${PERGUNTA_RAMO_AGENTE}`)];
    expect(perguntaPendenteAgente(mensagens)).toBe(PERGUNTA_RAMO_AGENTE);
    for (const etapa of [1, 2, 3, 4, 5]) {
      const texto = textoLembreteAgente({ etapa, mensagens, nome: "Ana Souza", revenda: true });
      expect(texto.startsWith("Olá, Ana! ")).toBe(true);
      expect(texto).toContain(`\n\n${PERGUNTA_RAMO_AGENTE}\n\n`);
      expect(texto.endsWith("responder por escrito: Empório, Mercado, Padaria, Farmácia, Pessoa física ou Outro.")).toBe(true);
      expect(opcoesPerguntaAgente(texto)).toBeUndefined();
      expect(lembreteAgente(texto)).toBe(true);
    }
    expect(textoLembreteAgente({ etapa: 5, mensagens, revenda: true })).toContain(
      "vou encerrar seu atendimento",
    );
  });

  it("o menu de perfil sem resposta não é reenviado: o lembrete cita as opções (caso Cláudia, 04/12)", () => {
    const mensagens = [
      u("Cláudia"),
      a(`Olá! Sou a assistente virtual da MiMo. ${PERGUNTA_ASSUNTO_AGENTE}`),
    ];
    const l1 = textoLembreteAgente({ etapa: 1, mensagens, nome: "Cláudia", revenda: false });
    expect(l1).toBe(
      "Olá, Cláudia! Para seguir com o seu atendimento, só preciso desta resposta:\n\n" +
        "O que melhor descreve você?\n\n" +
        "É só tocar em uma das opções da mensagem acima ou responder por escrito: " +
        "Empório/naturais, Mercado, Farmácia/suplementos, Outro negócio, Distribuidor(a), Representante, Comprar para mim, Parceria/influência ou Fornecedor(a).",
    );
    const l2 = textoLembreteAgente({ etapa: 2, mensagens, nome: "Cláudia", revenda: false });
    for (const texto of [l1, l2]) {
      expect(opcoesPerguntaAgente(texto)).toBeUndefined();
      expect(lembreteAgente(texto)).toBe(true);
    }
    // The 2nd reminder still finds the menu as the pending question.
    expect(perguntaPendenteAgente([...mensagens, a(l1)])).toBe(PERGUNTA_ASSUNTO_AGENTE);
    // A button of the original menu tapped after the reminders answers the menu itself.
    expect(
      semLembretesComPerguntaAgente([...mensagens, a(l1), a(l2), u("Quero distribuir")]).map(
        (m) => m.content,
      ),
    ).toEqual([...mensagens.map((m) => m.content), "Quero distribuir"]);
  });

  it("pedido de dados do encaminhamento volta inteiro; sem pergunta, lembrete genérico", () => {
    const pedido = "Para encaminhar seu atendimento, preciso de seu estado. Pode me informar?";
    expect(perguntaPendenteAgente([u("Sou a Ana, tenho um mercado"), a(pedido)])).toBe(pedido);
    const semPergunta = [u("Quero comprar pra mim"), a("Você pode comprar direto no nosso site.")];
    expect(perguntaPendenteAgente(semPergunta)).toBeUndefined();
    expect(textoLembreteAgente({ etapa: 4, mensagens: semPergunta, revenda: false })).toBe(
      "Olá! Ainda posso te ajudar com algo da MiMo? É só responder por aqui.",
    );
    expect(textoLembreteAgente({ etapa: 3, mensagens: semPergunta, revenda: true })).toBe(
      "Olá! Passando para saber se você ainda pensa na revenda MiMo. Quando quiser, é só responder que seguimos de onde paramos.",
    );
  });

  it("a pergunta pendente é a da resposta ao último recado do lead, mesmo após lembretes", () => {
    const original = [u("Quero revender"), a(`Certo! ${PERGUNTA_RAMO_AGENTE}`)];
    const l1 = textoLembreteAgente({ etapa: 1, mensagens: original, revenda: true });
    const generico = "Olá! Ficou alguma dúvida sobre a revenda? Podemos retomar de onde paramos.";
    const historico = [...original, a(l1), a(generico)];
    expect(perguntaPendenteAgente(historico)).toBe(PERGUNTA_RAMO_AGENTE);
    // The reminder that repeated the question disappears: the answer goes to the original question.
    expect(
      semLembretesComPerguntaAgente([...historico, u("Mercado")]).map((m) => m.content),
    ).toEqual([...original.map((m) => m.content), generico, "Mercado"]);
  });

  it("lembretes não contam no limite de mensagens do agente", () => {
    const c = configAgenteSchema.parse({ maxMensagens: 3 });
    const base = [u("Oi"), a(`Olá! ${PERGUNTA_ASSUNTO_AGENTE}`)];
    const lembretes = [1, 2, 3, 4].map((etapa) =>
      a(textoLembreteAgente({ etapa, mensagens: base, revenda: false })),
    );
    expect(ultimaRespostaPermitidaAgente(c, [...base, ...lembretes])).toBe(false);
    expect(ultimaRespostaPermitidaAgente(c, [...base, u("?"), a("Pode me contar mais?")])).toBe(
      true,
    );
  });

  it("resposta não enviada por repetição: a pergunta anterior continua pendente", () => {
    const mensagens = [u("Quero revender"), a("Certo! Como você se chama?"), u("Bom dia")];
    expect(perguntaPendenteAgente(mensagens)).toBe("Como você se chama?");
    expect(textoLembreteAgente({ etapa: 1, mensagens, revenda: true })).toContain("\n\nComo você se chama?");
    expect(perguntaPendenteAgente([u("Oi")])).toBeUndefined();
  });

  it("prazos de 4 e 7 dias", () => {
    const ancora = "2026-12-01T12:00:00.000Z";
    const em = (h: number) => new Date(Date.parse(ancora) + h * 3_600_000);
    expect(followupNoPrazoAgente(4, ancora, em(95.9))).toBe(false);
    expect(followupNoPrazoAgente(4, ancora, em(96))).toBe(true);
    expect(followupNoPrazoAgente(5, ancora, em(167.9))).toBe(false);
    expect(followupNoPrazoAgente(5, ancora, em(168))).toBe(true);
    expect(followupNoPrazoAgente(6, ancora, em(500))).toBe(false);
  });
});

const ancora = "2026-12-04T12:00:00.000Z";
const LIMITE = `(SELECT coalesce(sum(geracoes),0) FROM public.mimo_agente_fila WHERE conversa_id=c.id)>=coalesce((v->>'maxMensagens')::int,16)`;

async function banco(ultimas = ["0107_mimo_um_lembrete", "0110_mimo_lembrete_apos_repeticao"]) {
  const db = new PGlite();
  await db.exec(`CREATE TABLE teste_relogio(t timestamptz);INSERT INTO teste_relogio VALUES('${ancora}');
    CREATE FUNCTION teste_agora() RETURNS timestamptz LANGUAGE sql AS $$SELECT t FROM teste_relogio$$;`);
  // Minimal synthetic tables with only the columns the scheduler reads; the 0070 shape of the reminders table.
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE mimo_agente_config(empresa_id uuid PRIMARY KEY,modo text,publicada int,vinculo_id uuid);
    CREATE TABLE mimo_agente_followup_config(empresa_id uuid,ativo boolean,inicio_em timestamptz);
    CREATE TABLE mimo_agente_conversas(id uuid PRIMARY KEY,empresa_id uuid,lead_id uuid,vinculo_id uuid,estado text,motivo text,piloto boolean,followup_bloqueado boolean,sequencia int,created_at timestamptz DEFAULT teste_agora(),updated_at timestamptz);
    CREATE TABLE mimo_agente_followup_envios(conversa_id uuid,empresa_id uuid,fila_id uuid,origem_id uuid,etapa smallint NOT NULL DEFAULT 1 CHECK(etapa IN (1,2,3)),entrada_id uuid,silencio_em timestamptz,duas_etapas boolean DEFAULT true,PRIMARY KEY(conversa_id,etapa));
    CREATE TABLE mimo_agente_fila(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,conversa_id uuid,sequencia int,versao int,estado text DEFAULT 'pendente',solicitado_por uuid,resultado jsonb,message_id text,executar_em timestamptz,motivo text,geracoes int DEFAULT 0,updated_at timestamptz DEFAULT teste_agora(),UNIQUE(conversa_id,sequencia));
    CREATE TABLE mimo_whatsapp_eventos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,lead_id uuid,vinculo_id uuid,direcao text,message_id text,created_at timestamptz);
    CREATE TABLE mimo_agente_alertas(empresa_id uuid,lead_id uuid,tipo text,estado text);
    CREATE TABLE mimo_leads(id uuid,empresa_id uuid,etapa text,qualificacao text,motivo_perda_codigo text,motivo_perda text NOT NULL DEFAULT '');
    CREATE TABLE mimo_lead_followups(empresa_id uuid,lead_id uuid,estado text,origem text);
    CREATE TABLE mimo_agente_historico(empresa_id uuid,conversa_id uuid,acao text,dados jsonb);
    CREATE FUNCTION mimo_agente_worker(_acao text,_p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $w$
    DECLARE c mimo_agente_conversas; v jsonb;
    BEGIN
     IF ${LIMITE} THEN RETURN 'null'; END IF;
     RETURN 'true';
    END $w$;`);
  await db.exec(
    readFileSync(
      "drizzle/migrations/0081_mimo_agente_followup_ate_desfecho.sql",
      "utf8",
    ).replaceAll("clock_timestamp()", "public.teste_agora()"),
  );
  await db.exec(
    readFileSync("drizzle/migrations/0090_mimo_lembretes_horario_comercial.sql", "utf8").replaceAll(
      "clock_timestamp()",
      "public.teste_agora()",
    ),
  );
  for (const nome of ultimas) await db.exec(readFileSync(`drizzle/migrations/${nome}.sql`, "utf8"));
  // Same trigger as the live table (block survives every update except the lead reopening).
  await db.exec(readFileSync("drizzle/migrations/0106_mimo_followup_lead_reaberto.sql", "utf8"));
  await db.exec("CREATE TRIGGER mimo_agente_followup_bloquear BEFORE INSERT OR UPDATE ON mimo_agente_conversas FOR EACH ROW EXECUTE FUNCTION mimo_agente_followup_bloquear()");
  const e = crypto.randomUUID(),
    v = crypto.randomUUID(),
    l = crypto.randomUUID(),
    c = crypto.randomUUID();
  await db.query("INSERT INTO mimo_agente_config VALUES($1,'ativo',1,$2)", [e, v]);
  await db.query(
    "INSERT INTO mimo_agente_followup_config VALUES($1,true,teste_agora()-interval '1 day')",
    [e],
  );
  await db.query(
    "INSERT INTO mimo_leads(id,empresa_id,etapa,qualificacao) VALUES($1,$2,'novo','pendente')",
    [l, e],
  );
  await db.query(
    "INSERT INTO mimo_agente_conversas(id,empresa_id,lead_id,vinculo_id,estado,piloto,followup_bloqueado,sequencia) VALUES($1,$2,$3,$4,'agente',false,false,1)",
    [c, e, l, v],
  );
  let n = 0;
  const recebida = async () => {
    const id = crypto.randomUUID();
    // Webhook shape: the event is stored first and linked to the lead afterwards (fires the triggers).
    await db.query(
      "INSERT INTO mimo_whatsapp_eventos(id,empresa_id,vinculo_id,direcao,message_id,created_at) VALUES($1,$2,$3,'recebida',$4,teste_agora())",
      [id, e, v, `in${++n}`],
    );
    await db.query("UPDATE mimo_whatsapp_eventos SET lead_id=$1 WHERE id=$2", [l, id]);
  };
  const resposta = async () => {
    const s = (
      await db.query<{ s: number }>("SELECT sequencia s FROM mimo_agente_conversas WHERE id=$1", [
        c,
      ])
    ).rows[0]!.s;
    const id = `out${s}-${++n}`;
    await db.query(
      "INSERT INTO mimo_agente_fila(empresa_id,conversa_id,sequencia,versao,estado,resultado,message_id) VALUES($1,$2,$3,1,'enviada','{\"estado\":\"agente\"}',$4) ON CONFLICT DO NOTHING",
      [e, c, s, id],
    );
    await db.query(
      "UPDATE mimo_agente_fila SET estado='enviada',resultado='{\"estado\":\"agente\"}',message_id=$3 WHERE conversa_id=$1 AND sequencia=$2",
      [c, s, id],
    );
    await db.query(
      "INSERT INTO mimo_whatsapp_eventos(empresa_id,lead_id,vinculo_id,direcao,message_id,created_at) VALUES($1,$2,$3,'enviada',$4,teste_agora()+interval '1 second')",
      [e, l, v, id],
    );
  };
  // The lead's message took the next queue row and nothing went out for it.
  const semEnvio = async (estado: string, motivo: string) => {
    await db.query("UPDATE mimo_agente_conversas SET sequencia=sequencia+1 WHERE id=$1", [c]);
    await db.query(
      "INSERT INTO mimo_agente_fila(empresa_id,conversa_id,sequencia,versao,estado,motivo) SELECT empresa_id,id,sequencia,1,$2,$3 FROM mimo_agente_conversas WHERE id=$1",
      [c, estado, motivo],
    );
  };
  const agendar = async () =>
    (await db.query<{ n: number }>("SELECT mimo_agente_followup_agendar() n")).rows[0]!.n;
  const relogio = (x: string) =>
    db.exec(`UPDATE teste_relogio SET t='${ancora}'::timestamptz+interval '${x}'`);
  const lead = async () =>
    (
      await db.query<{ etapa: string; qualificacao: string; motivo_perda_codigo: string | null }>(
        "SELECT etapa,qualificacao,motivo_perda_codigo FROM mimo_leads WHERE id=$1",
        [l],
      )
    ).rows[0]!;
  const conversa = async () =>
    (
      await db.query<{ estado: string; motivo: string | null; followup_bloqueado: boolean }>(
        "SELECT estado,motivo,followup_bloqueado FROM mimo_agente_conversas WHERE id=$1",
        [c],
      )
    ).rows[0]!;
  return { db, e, l, v, c, recebida, resposta, semEnvio, agendar, relogio, lead, conversa };
}

describe("0110: resposta suprimida por repetição não tira o lembrete do lead", () => {
  const m0107 = "0107_mimo_um_lembrete", m0110 = "0110_mimo_lembrete_apos_repeticao";
  it.each([
    { ordem: [m0110], segundo: 1 },
    { ordem: [m0107, m0110], segundo: 0 },
    { ordem: [m0110, m0107], segundo: 0 },
  ])("lembrete 1 h depois da mensagem sem resposta, com $ordem", async ({ ordem, segundo }) => {
    const t = await banco(ordem);
    await t.recebida();
    await t.resposta();
    await t.relogio("10 minutes");
    await t.recebida();
    await t.semEnvio("cancelada", "repeticao");
    // Two in a row: the last answer that went out is still the first one.
    await t.relogio("20 minutes");
    await t.recebida();
    await t.semEnvio("cancelada", "repeticao");
    await t.relogio("1 hour 19 minutes");
    expect(await t.agendar()).toBe(0);
    await t.relogio("1 hour 20 minutes 1 second");
    expect(await t.agendar()).toBe(1);
    expect(await t.agendar()).toBe(0);
    const { rows } = await t.db.query<{ etapa: number; origem: number; fila: number }>(
      `SELECT s.etapa,o.sequencia origem,q.sequencia fila FROM mimo_agente_followup_envios s
       JOIN mimo_agente_fila o ON o.id=s.origem_id JOIN mimo_agente_fila q ON q.id=s.fila_id`,
    );
    expect(rows).toEqual([{ etapa: 1, origem: 1, fila: 4 }]);
    await t.resposta(); // the worker sent the reminder
    await t.relogio("3 hours 20 minutes 1 second");
    expect(await t.agendar()).toBe(segundo);
    await t.db.close();
  });

  it.each([
    { caso: "outro cancelamento", estado: "cancelada", motivo: "" },
    { caso: "mensagem nova no meio do preparo", estado: "cancelada", motivo: "nova_mensagem" },
    { caso: "falha", estado: "falha", motivo: "repeticao" },
    { caso: "resposta ainda na fila", estado: "pendente", motivo: "repeticao" },
  ])("$caso continua sem lembrete", async ({ estado, motivo }) => {
    const t = await banco();
    await t.recebida();
    await t.resposta();
    await t.relogio("10 minutes");
    await t.recebida();
    await t.semEnvio(estado, motivo);
    await t.relogio("1 hour 20 minutes");
    expect(await t.agendar()).toBe(0);
    await t.db.close();
  });

  it("alguém da equipe escreveu depois: sem lembrete", async () => {
    const t = await banco();
    await t.recebida();
    await t.resposta();
    await t.relogio("10 minutes");
    await t.recebida();
    await t.semEnvio("cancelada", "repeticao");
    await t.db.query(
      "INSERT INTO mimo_whatsapp_eventos(empresa_id,lead_id,vinculo_id,direcao,message_id,created_at) VALUES($1,$2,$3,'enviada','humano',teste_agora()+interval '1 second')",
      [t.e, t.l, t.v],
    );
    await t.relogio("1 hour 20 minutes");
    expect(await t.agendar()).toBe(0);
    await t.db.close();
  });
});

describe("agendador 0081 + 0107: um lembrete por silêncio, depois o desfecho", () => {
  it("um lembrete em 1h, nenhum outro, e desqualificação aos 10 dias; volta se o lead escrever", async () => {
    const t = await banco();
    await t.recebida();
    await t.resposta();
    const passos: [string, number][] = [
      ["59 minutes", 0],
      ["1 hour 1 second", 1],
      ["3 hours 1 second", 0],
      ["48 hours 1 second", 0],
      ["96 hours 1 second", 0],
      ["168 hours 1 second", 0],
    ];
    for (const [quando, esperado] of passos) {
      await t.relogio(quando);
      expect(await t.agendar(), quando).toBe(esperado);
      if (esperado) await t.resposta(); // the worker sent the reminder
    }
    const etapas = (
      await t.db.query<{ etapa: number }>(
        "SELECT etapa FROM mimo_agente_followup_envios ORDER BY etapa",
      )
    ).rows;
    expect(etapas.map((x) => x.etapa)).toEqual([1]);
    await t.relogio("239 hours 59 minutes");
    expect(await t.agendar()).toBe(0);
    expect((await t.lead()).qualificacao).toBe("pendente");
    await t.relogio("240 hours 1 second");
    expect(await t.agendar()).toBe(1);
    expect(await t.lead()).toEqual({
      etapa: "perdido",
      qualificacao: "nao_qualificado",
      motivo_perda_codigo: "sem_resposta",
    });
    expect(await t.conversa()).toEqual({
      estado: "pausada",
      motivo: "sem_resposta",
      followup_bloqueado: true,
    });
    expect(await t.agendar()).toBe(0);

    // The lead comes back: lead and conversation reopen and a new cycle of reminders starts.
    await t.relogio("288 hours"); // 09:00 in Brasília
    await t.recebida();
    expect(await t.lead()).toEqual({
      etapa: "contato_realizado",
      qualificacao: "pendente",
      motivo_perda_codigo: null,
    });
    expect(await t.conversa()).toEqual({
      estado: "agente",
      motivo: "retomada_lead",
      followup_bloqueado: false,
    });
    await t.resposta();
    await t.relogio("289 hours 1 second");
    expect(await t.agendar()).toBe(1);
    await t.db.close();
  });

  it("só das 8h às 20h (Brasília): o que vence à noite sai às 8h, uma vez só", async () => {
    const t = await banco();
    await t.relogio("13 hours"); // 22:00 in Brasília
    await t.recebida();
    await t.resposta();
    await t.relogio("14 hours 1 second"); // 23:00: stage 1 due, but night
    expect(await t.agendar()).toBe(0);
    await t.relogio("17 hours 1 second"); // 02:00
    expect(await t.agendar()).toBe(0);
    await t.relogio("22 hours 59 minutes"); // 07:59
    expect(await t.agendar()).toBe(0);
    await t.relogio("23 hours"); // 08:00: stage 1 goes out
    expect(await t.agendar()).toBe(1);
    await t.resposta();
    await t.relogio("24 hours 31 minutes"); // 09:31: no second reminder
    expect(await t.agendar()).toBe(0);
    const etapas = (
      await t.db.query<{ etapa: number }>("SELECT etapa FROM mimo_agente_followup_envios ORDER BY etapa")
    ).rows;
    expect(etapas.map((x) => x.etapa)).toEqual([1]);
    await t.db.close();
  });

  it("lead que respondeu no meio do ciclo ganha um ciclo novo (antes ficava sem lembrete para sempre)", async () => {
    const t = await banco();
    await t.recebida();
    await t.resposta();
    await t.relogio("1 hour 1 second");
    expect(await t.agendar()).toBe(1);
    await t.resposta();
    await t.relogio("2 hours");
    await t.recebida();
    await t.resposta();
    await t.relogio("2 hours 59 minutes");
    expect(await t.agendar()).toBe(0);
    await t.relogio("3 hours 1 second");
    expect(await t.agendar()).toBe(1);
    const e = (
      await t.db.query<{ etapa: number }>(
        "SELECT etapa FROM mimo_agente_followup_envios ORDER BY silencio_em,etapa",
      )
    ).rows;
    expect(e.map((x) => x.etapa)).toEqual([1, 1]);
    await t.db.close();
  });

  it("não desqualifica silêncio anterior à migração, alerta de encaminhamento nem tarefa de pessoa", async () => {
    const t = await banco();
    await t.recebida();
    await t.resposta();
    // Lembretes suprimidos pelo worker: nenhum enviado. Silêncio começou antes do novo desfecho.
    await t.db.exec(
      "UPDATE mimo_agente_followup_config SET desfecho_desde=teste_agora()+interval '1 minute'",
    );
    await t.relogio("11 days");
    expect(await t.agendar()).toBe(0);
    await t.db.exec(
      "UPDATE mimo_agente_followup_config SET desfecho_desde=teste_agora()-interval '30 days'",
    );
    await t.db.query("INSERT INTO mimo_lead_followups VALUES($1,$2,'pendente','manual')", [
      t.e,
      t.l,
    ]);
    expect(await t.agendar()).toBe(0);
    await t.db.exec("UPDATE mimo_lead_followups SET origem='ia'");
    await t.db.query("INSERT INTO mimo_agente_alertas VALUES($1,$2,'lead','pendente')", [t.e, t.l]);
    expect(await t.agendar()).toBe(0);
    await t.db.exec("DELETE FROM mimo_agente_alertas");
    expect(await t.agendar()).toBe(1);
    expect((await t.lead()).motivo_perda_codigo).toBe("sem_resposta");
    await t.db.close();
  });

  it("lead mexido à mão depois do desfecho não é reaberto pelo agente", async () => {
    const t = await banco();
    await t.recebida();
    await t.resposta();
    await t.relogio("11 days");
    expect(await t.agendar()).toBe(1);
    await t.db.exec("UPDATE mimo_leads SET motivo_perda_codigo='preco'");
    await t.relogio("12 days");
    await t.recebida();
    expect((await t.conversa()).estado).toBe("pausada");
    expect((await t.lead()).etapa).toBe("perdido");
    await t.db.close();
  });

  it("lembretes não consomem o limite de mensagens no banco", async () => {
    const t = await banco();
    const def = (
      await t.db.query<{ d: string }>(
        "SELECT pg_get_functiondef('mimo_agente_worker(text,jsonb)'::regprocedure) d",
      )
    ).rows[0]!.d;
    expect(def).not.toContain(LIMITE);
    expect(def).toContain(
      "NOT EXISTS(SELECT 1 FROM public.mimo_agente_followup_envios s WHERE s.fila_id=q.id)",
    );
    await t.db.close();
  });
});
