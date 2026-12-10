import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { configInicialAgente, type MensagemAgente } from "./mimo-agente";
import { respostaPosEncaminhamentoAgente } from "./mimo-agente-pos-encaminhamento";

const emp = "10000000-0000-4000-8000-000000000001",
  admin = "20000000-0000-4000-8000-000000000001",
  seller = "20000000-0000-4000-8000-000000000002",
  binding = "30000000-0000-4000-8000-000000000001";
// The worker answers in free-form jsonb: a task on "reservar", a boolean on the other actions.
type Tarefa = { posEncaminhamento?: boolean; mensagens: MensagemAgente[]; resumo?: string };
const RESUMO =
  "Nome: Pessoa sintética. Estado: RJ. Aceitou o pedido mínimo de R$ 1.000,00. Revende por conta própria.";
const PERGUNTA = "A gente paga os 1000 e você s trazem a mercadoria";

it("depois do encaminhamento: dúvida fixa é respondida, a conversa segue com a equipe e o grupo não é avisado de novo", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth;CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('app.uid',true),'')::uuid$$;
 CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor','marketing','administrativo');
 CREATE TABLE empresas(id uuid PRIMARY KEY,slug text,ativa boolean);CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel,ativo boolean);
 CREATE FUNCTION tem_papel_empresa(e uuid,u uuid,p empresa_papel[]) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo AND papel=ANY(p))$$;
 CREATE FUNCTION is_membro_empresa(e uuid,u uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo)$$;
 CREATE FUNCTION empresa_papel_de(e uuid,u uuid) RETURNS empresa_papel LANGUAGE sql SECURITY DEFINER AS $$SELECT papel FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo$$;
 CREATE TABLE teste_relogio(t timestamptz);INSERT INTO teste_relogio VALUES('2026-12-10T18:23:00Z');CREATE FUNCTION teste_agora() RETURNS timestamptz LANGUAGE sql AS $$SELECT t FROM public.teste_relogio$$;
 INSERT INTO empresas VALUES('${emp}','mimo',true);INSERT INTO empresa_membros VALUES('${emp}','${admin}','administrador',true),('${emp}','${seller}','vendedor',true);
 GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
 GRANT SELECT,UPDATE ON teste_relogio TO service_role;CREATE SCHEMA storage;CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);CREATE TABLE storage.objects(bucket_id text,name text);`);
    const sql = (p: string) =>
      readFileSync(p, "utf8")
        .replaceAll("clock_timestamp()", "public.teste_agora()")
        .replaceAll("now()", "public.teste_agora()");
    await db.exec(sql("drizzle/migrations/0008_mimo_leads_comerciais.sql"));
    await db.exec(sql("drizzle/migrations/0009_mimo_whatsapp_recebimento.sql"));
    await db.exec(sql("docs/migracoes-preparadas/mimo-agente.sql"));
    await db.exec(
      `INSERT INTO mimo_whatsapp_vinculos(id,empresa_id,owner_id,numero_comercial,token_sha256,ativo,confirmado_por) VALUES('${binding}','${emp}','${admin}','5511888888888',repeat('a',64),true,'${admin}')`,
    );
    await db.exec(
      "CREATE TABLE mimo_follow_aviso_config(empresa_id uuid,membro_id uuid,numero text); CREATE FUNCTION mimo_follow_history_imutavel() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'imutavel';END$$;",
    );
    for (const f of [
      "mimo-agente-observacao-quentes",
      "mimo-quentes-grupo",
      "mimo-agente-followup-2h",
      "mimo-agente-encaminhamento-grupo",
      "mimo-agente-contexto-aviso",
      "mimo-agente-reacoes-grupo",
    ])
      await db.exec(sql(`docs/migracoes-preparadas/${f}.sql`));
    // Bring the two worker passages this migration edits to their live wording (later patches: 0081 limit,
    // phone exclusion after the sequence check). The migration itself is checked against the live text.
    // The repository files are CRLF; the live functions are LF.
    await db.exec(`DO $s$ DECLARE f text; BEGIN FOREACH f IN ARRAY ARRAY['mimo_agente_enfileirar','mimo_agente_encaminhar_grupo'] LOOP
      EXECUTE replace(pg_get_functiondef(('public.'||f)::regproc), E'\\r\\n', E'\\n'); END LOOP; END $s$;`);
    await db.exec(`DO $s$ DECLARE d text := replace(pg_get_functiondef('public.mimo_agente_worker'::regproc), E'\\r\\n', E'\\n'); BEGIN
      d := replace(d, $t$(SELECT coalesce(sum(geracoes),0) FROM public.mimo_agente_fila WHERE conversa_id=c.id)>=$t$,
        $t$(SELECT coalesce(sum(q.geracoes),0) FROM public.mimo_agente_fila q WHERE q.conversa_id=c.id
    AND NOT EXISTS(SELECT 1 FROM public.mimo_agente_followup_envios s WHERE s.fila_id=q.id))>=$t$);
      d := replace(d, $t$c.estado='agente' AND c.sequencia=f.sequencia
$t$, $t$c.estado='agente' AND c.sequencia=f.sequencia AND true
$t$);
      EXECUTE d; END $s$;`);
    await db.query(
      "INSERT INTO mimo_agente_config(empresa_id,publicada,modo,vinculo_id,atualizado_por) VALUES($1,1,'ativo',$2,$3)",
      [emp, binding, admin],
    );
    await db.query(
      "INSERT INTO mimo_agente_versoes(empresa_id,versao,config,ator_id) VALUES($1,1,$2,$3)",
      [emp, JSON.stringify(configInicialAgente), admin],
    );
    await db.query(
      "INSERT INTO mimo_agente_observacao_config(empresa_id,vinculo_id,destino,ativo,inicio_em,atualizado_por,grupo_nome,grupo_jid,grupo_status) VALUES($1,$2,'120363000000000001@g.us',true,teste_agora(),$3,'leads quentes','120363000000000001@g.us','ativo')",
      [emp, binding, admin],
    );
    const worker = async (a: string, p: unknown = {}) =>
      (
        await db.query<{ r: Tarefa }>("SELECT mimo_agente_worker($1,$2::jsonb) r", [
          a,
          JSON.stringify(p),
        ])
      ).rows[0].r;
    const avancar = (s: number) =>
      db.query(`UPDATE teste_relogio SET t=t+make_interval(secs=>${s})`);

    // The real case: pre-qualified lead handed off one minute before the question.
    const seed = async (n: number) => {
      const lead = crypto.randomUUID(),
        conversa = crypto.randomUUID(),
        tel = "552199990" + String(n).padStart(3, "0");
      await db.query(
        "INSERT INTO mimo_leads(id,empresa_id,nome_empresa,telefone,created_by) VALUES($1,$2,'Contato sintético',$3,$4)",
        [lead, emp, tel, admin],
      );
      await db.query(
        "INSERT INTO mimo_agente_conversas(id,empresa_id,lead_id,vinculo_id,telefone,piloto,sequencia,estado,motivo,resumo,dados) VALUES($1,$2,$3,$4,$5,false,5,'humano','pre_qualificacao_pendente_revisao',$6,$7)",
        [
          conversa,
          emp,
          lead,
          binding,
          tel,
          RESUMO,
          JSON.stringify({ cidade_uf: { valor: "RJ", evidencia: "Rio de janeiro" } }),
        ],
      );
      const resultado = {
        estado: "humano",
        motivo: "pre_qualificacao_pendente_revisao",
        resumo: RESUMO,
        dados: {},
        resposta: "Vou encaminhar sua conversa à equipe da MiMo para continuar o atendimento.",
      };
      await db.query(
        "INSERT INTO mimo_agente_fila(empresa_id,conversa_id,sequencia,versao,estado,executar_em,resposta,resultado,message_id) VALUES($1,$2,5,1,'enviada',teste_agora(),$3,$4,$5)",
        [emp, conversa, resultado.resposta, JSON.stringify(resultado), "out-encaminhar-" + n],
      );
      for (const [d, t] of [
        ["recebida", "Quero revender"],
        ["recebida", "Rio de janeiro"],
        ["recebida", "Revendo por conta própria"],
        ["enviada", resultado.resposta],
      ])
        await db.query(
          "INSERT INTO mimo_whatsapp_eventos(empresa_id,vinculo_id,message_id,lead_id,direcao,texto,contato_em) VALUES($1,$2,$3,$4,$5,$6,teste_agora())",
          [emp, binding, crypto.randomUUID(), lead, d, t],
        );
      return { lead, conversa };
    };
    const receber = async (c: { lead: string; conversa: string }, texto: string) => {
      const evento = crypto.randomUUID();
      await avancar(1);
      await db.query(
        "INSERT INTO mimo_whatsapp_eventos(id,empresa_id,vinculo_id,message_id,lead_id,direcao,texto,contato_em) VALUES($1,$2,$3,$4,$5,'recebida',$6,teste_agora())",
        [evento, emp, binding, "in-" + evento, c.lead, texto],
      );
      await db.query("SELECT mimo_agente_enfileirar($1,$2,$3,'recebida',$4)", [
        c.conversa,
        evento,
        "in-" + evento,
        texto,
      ]);
    };
    const fila = async (c: { conversa: string }) =>
      (
        await db.query<{ estado: string; motivo: string }>(
          "SELECT estado,motivo FROM mimo_agente_fila WHERE conversa_id=$1 AND estado<>'enviada' ORDER BY sequencia",
          [c.conversa],
        )
      ).rows;
    const conversa = async (c: { conversa: string }) =>
      (
        await db.query("SELECT estado,motivo,resumo,dados FROM mimo_agente_conversas WHERE id=$1", [
          c.conversa,
        ])
      ).rows[0];
    const avisos = async () =>
      (await db.query<{ n: number }>("SELECT count(*)::int n FROM mimo_agente_alertas")).rows[0].n;
    const prequalificado = async (c: { lead: string }) =>
      (await db.query<{ r: boolean }>("SELECT mimo_lead_prequalificado_ia($1,$2) r", [emp, c.lead]))
        .rows[0].r;

    // Before the SQL: the question is recorded and nothing is queued (the silence of 10/12/2026).
    const antes = await seed(1);
    await receber(antes, PERGUNTA);
    expect(await fila(antes)).toEqual([]);

    const migracao = sql("docs/migracoes-preparadas/mimo-agente-duvida-pos-encaminhamento.sql");
    await db.exec(migracao);
    // Applied twice by mistake: an edited passage is no longer found and nothing changes.
    await expect(db.exec(migracao)).rejects.toThrow("Trecho encontrado 0 vez(es)");
    await db.exec("ROLLBACK");

    const c = await seed(2);
    const inicial = await conversa(c);
    expect(await prequalificado(c)).toBe(true);
    await receber(c, PERGUNTA);
    expect(await fila(c)).toEqual([{ estado: "pendente", motivo: "pos_encaminhamento" }]);

    await db.exec("SET ROLE service_role");
    expect(await worker("reservar")).toBeNull(); // 60 s to gather a burst
    await avancar(61);
    const tarefa = await worker("reservar");
    expect(tarefa.posEncaminhamento).toBe(true);
    const r = respostaPosEncaminhamentoAgente(
      configInicialAgente,
      tarefa.mensagens,
      tarefa.resumo ?? "",
    );
    expect(r?.resposta).toBe(
      "Isso mesmo! Você faz o pedido a partir de R$ 1.000,00 e a MiMo envia a mercadoria até você. O frete fica por conta do cliente.",
    );
    // An ordinary result (the code before this change) is refused: it could escalate or ask again.
    expect(await worker("autorizar", { ...tarefa, resultado: { ...r, modo: undefined } })).toBe(
      false,
    );
    expect(await worker("autorizar", { ...tarefa, resultado: { ...r, estado: "agente" } })).toBe(
      false,
    );
    expect(await worker("autorizar", { ...tarefa, resultado: r })).toBe(true);
    expect(await worker("enviada", { ...tarefa, messageId: "out-pos-1" })).toBe(true);
    await db.exec("RESET ROLE");

    expect(await conversa(c)).toEqual(inicial);
    expect(await avisos()).toBe(0);
    expect(await prequalificado(c)).toBe(true);

    // Three answers at most per conversation.
    for (let i = 2; i <= 3; i++) {
      await receber(c, "qual o prazo de entrega? " + i);
      await avancar(61);
      await db.exec("SET ROLE service_role");
      const t = await worker("reservar");
      expect(
        await worker("autorizar", { ...t, resultado: { ...r, resposta: "Resposta fixa " + i } }),
      ).toBe(true);
      await worker("enviada", { ...t, messageId: "out-pos-" + i });
      await db.exec("RESET ROLE");
    }
    await receber(c, "e o frete?");
    expect(await fila(c)).toEqual([]);

    // Someone from the team acted: nothing is queued.
    const assumida = await seed(3);
    await db.query("UPDATE mimo_leads SET responsavel_id=$1 WHERE id=$2", [seller, assumida.lead]);
    await receber(assumida, PERGUNTA);
    expect(await fila(assumida)).toEqual([]);
    const manual = await seed(4);
    await db.query(
      "SELECT mimo_agente_enfileirar($1,$2,'out-manual','enviada','Oi, aqui é a Ana da MiMo!')",
      [manual.conversa, crypto.randomUUID()],
    );
    await receber(manual, PERGUNTA);
    expect(await fila(manual)).toEqual([]);

    // A conversation still with the agent keeps the ordinary queue, and the fixed-answer mode is refused there.
    const ativa = await seed(5);
    await db.query("UPDATE mimo_agente_conversas SET estado='agente',motivo='' WHERE id=$1", [
      ativa.conversa,
    ]);
    await receber(ativa, "Quero revender");
    expect(await fila(ativa)).toEqual([{ estado: "pendente", motivo: "" }]);
    await avancar(61);
    await db.exec("SET ROLE service_role");
    const normal = await worker("reservar");
    expect(normal.posEncaminhamento).toBe(false);
    expect(await worker("autorizar", { ...normal, resultado: r })).toBe(false);
    await db.exec("RESET ROLE");
  } finally {
    await db.close();
  }
});
