import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { configInicialAgente } from "./mimo-agente";
import { FORMULARIO_REPRESENTANTE_AGENTE } from "./mimo-agente-formularios";
const emp = "10000000-0000-4000-8000-000000000001",
  admin = "20000000-0000-4000-8000-000000000001",
  binding = "30000000-0000-4000-8000-000000000001";

it("representante já orientado que volta a escrever: segue pausado e sem perfil, só a equipe é avisada", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
 CREATE SCHEMA auth;CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('app.uid',true),'')::uuid$$;
 CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor','marketing','administrativo');
 CREATE TABLE empresas(id uuid PRIMARY KEY,slug text,ativa boolean);CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel,ativo boolean);
 CREATE FUNCTION tem_papel_empresa(e uuid,u uuid,p empresa_papel[]) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo AND papel=ANY(p))$$;
 CREATE FUNCTION is_membro_empresa(e uuid,u uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo)$$;
 CREATE FUNCTION empresa_papel_de(e uuid,u uuid) RETURNS empresa_papel LANGUAGE sql SECURITY DEFINER AS $$SELECT papel FROM empresa_membros WHERE empresa_id=e AND user_id=u AND ativo$$;
 CREATE TABLE teste_relogio(t timestamptz);INSERT INTO teste_relogio VALUES('2026-12-04T11:23:00Z');CREATE FUNCTION teste_agora() RETURNS timestamptz LANGUAGE sql AS $$SELECT t FROM public.teste_relogio$$;
 INSERT INTO empresas VALUES('${emp}','mimo',true);INSERT INTO empresa_membros VALUES('${emp}','${admin}','administrador',true);
 GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role;
 CREATE SCHEMA storage;CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);CREATE TABLE storage.objects(bucket_id text,name text);`);
    const sql = (p: string) =>
      readFileSync(p, "utf8")
        .replaceAll("clock_timestamp()", "public.teste_agora()")
        .replaceAll("now()", "public.teste_agora()");
    await db.exec(sql("drizzle/migrations/0008_mimo_leads_comerciais.sql"));
    await db.exec(sql("drizzle/migrations/0009_mimo_whatsapp_recebimento.sql"));
    await db.exec(sql("docs/migracoes-preparadas/mimo-agente.sql"));
    await db.exec(`INSERT INTO mimo_whatsapp_vinculos(id,empresa_id,owner_id,numero_comercial,token_sha256,ativo,confirmado_por) VALUES('${binding}','${emp}','${admin}','5511888888888',repeat('a',64),true,'${admin}')`);
    await db.exec("CREATE TABLE mimo_follow_aviso_config(empresa_id uuid,membro_id uuid,numero text); CREATE FUNCTION mimo_follow_history_imutavel() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'imutavel';END$$;");
    await db.exec(sql("docs/migracoes-preparadas/mimo-agente-observacao-quentes.sql"));
    await db.exec(sql("docs/migracoes-preparadas/mimo-quentes-grupo.sql"));
    await db.exec(sql("docs/migracoes-preparadas/mimo-agente-followup-2h.sql"));
    await db.exec(sql("docs/migracoes-preparadas/mimo-agente-encaminhamento-grupo.sql"));
    await db.exec(sql("docs/migracoes-preparadas/mimo-agente-contexto-aviso.sql"));
    await db.query("INSERT INTO mimo_agente_config(empresa_id,publicada,modo,vinculo_id,atualizado_por) VALUES($1,1,'ativo',$2,$3)", [emp, binding, admin]);
    await db.query("INSERT INTO mimo_agente_versoes(empresa_id,versao,config,ator_id) VALUES($1,1,$2,$3)", [emp, JSON.stringify(configInicialAgente), admin]);
    await db.query("INSERT INTO mimo_agente_observacao_config(empresa_id,vinculo_id,destino,ativo,inicio_em,atualizado_por,grupo_nome,grupo_jid,grupo_status) VALUES($1,$2,'120363000000000001@g.us',true,teste_agora(),$3,'leads quentes','120363000000000001@g.us','ativo')", [emp, binding, admin]);
    const op = async (a: string, p: unknown = {}) => (await db.query<{ r: any }>("SELECT mimo_quentes_operar($1,$2::jsonb) r", [a, JSON.stringify(p)])).rows[0].r;

    // Conversation paused by the representative form. The minimal lead schema here has no loss columns:
    // what matters is that nothing in the lead row changes (stage, qualification).
    const seed = async (n: number, motivo = "representacao") => {
      const lead = crypto.randomUUID(), conversa = crypto.randomUUID(), fila = crypto.randomUUID();
      const tel = "557499990" + String(n).padStart(3, "0");
      await db.query("INSERT INTO mimo_leads(id,empresa_id,nome_empresa,telefone,created_by) VALUES($1,$2,'Contato sintético',$3,$4)", [lead, emp, tel, admin]);
      await db.query("INSERT INTO mimo_agente_conversas(id,empresa_id,lead_id,vinculo_id,telefone,piloto,sequencia,estado,motivo) VALUES($1,$2,$3,$4,$5,false,5,'pausada',$6)", [conversa, emp, lead, binding, tel, motivo]);
      const resultado = { estado: "pausada", motivo, resposta: FORMULARIO_REPRESENTANTE_AGENTE, dados: {}, resumo: "Interesse em representação. Formulário de representantes enviado." };
      await db.query("INSERT INTO mimo_agente_fila(id,empresa_id,conversa_id,sequencia,versao,estado,executar_em,resposta,resultado,message_id) VALUES($1,$2,$3,5,1,'enviada',teste_agora(),$4,$5,$6)", [fila, emp, conversa, resultado.resposta, JSON.stringify(resultado), "out-form-" + n]);
      return { lead, conversa, fila };
    };
    const receber = async (conversa: string, lead: string, texto: string) => {
      const evento = crypto.randomUUID();
      await db.query("INSERT INTO mimo_whatsapp_eventos(id,empresa_id,vinculo_id,message_id,direcao,texto,contato_em) VALUES($1,$2,$3,$4,'recebida',$5,teste_agora())", [evento, emp, binding, "in-" + evento, texto]);
      await db.query("UPDATE mimo_whatsapp_eventos SET lead_id=$1 WHERE id=$2", [lead, evento]);
      await db.query("SELECT mimo_agente_enfileirar($1,$2,$3,'recebida',$4)", [conversa, evento, "in-" + evento, texto]);
      return evento;
    };
    const estado = async (c: { conversa: string; lead: string }) => (await db.query<{ estado: string; motivo: string; etapa: string; qualificacao: string; fila: number; avisos: number }>(`SELECT cv.estado,cv.motivo,l.etapa,l.qualificacao,
      (SELECT count(*)::int FROM mimo_agente_fila f WHERE f.conversa_id=cv.id AND f.estado IN ('pendente','reservada')) AS fila,
      (SELECT count(*)::int FROM mimo_agente_alertas a WHERE a.lead_id=cv.lead_id) AS avisos
      FROM mimo_agente_conversas cv JOIN mimo_leads l ON l.id=cv.lead_id WHERE cv.id=$1`, [c.conversa])).rows[0];
    const pausado = { estado: "pausada", motivo: "representacao", etapa: "novo", qualificacao: "pendente", fila: 0 };

    // Before the SQL: current behaviour (recorded, nothing queued, no notice).
    const antes = await seed(1);
    await receber(antes.conversa, antes.lead, "Me envia o catálogo por favor");
    expect(await estado(antes)).toEqual({ ...pausado, avisos: 0 });

    const aviso = sql("docs/migracoes-preparadas/mimo-agente-representante-retorno-aviso.sql");
    await db.exec(aviso);
    await db.exec(aviso); // idempotent

    const r = await seed(2);
    for (const ack of ["Obrigada!", "ok 👍"]) await receber(r.conversa, r.lead, ack);
    expect(await estado(r)).toEqual({ ...pausado, avisos: 0 });
    const evento = await receber(r.conversa, r.lead, "Me envia o catálogo por favor");
    expect(await estado(r)).toEqual({ ...pausado, avisos: 1 });
    await receber(r.conversa, r.lead, "Quero o catálogo, por favor");
    expect(await estado(r)).toEqual({ ...pausado, avisos: 1 }); // one notice per form sent
    expect((await db.query("SELECT count(*)::int n FROM mimo_agente_historico WHERE conversa_id=$1 AND acao='representante_retorno_aviso'", [r.conversa])).rows).toEqual([{ n: 1 }]);

    const q = await op("reservar_alerta");
    expect(q).toMatchObject({ lead_id: r.lead, encaminhamento_fila_id: r.fila, telefone: "557499990002" });
    expect(q.sinal).toEqual({ quente: false, motivos: ["representante_retorno"], evidencias: [{ evento, trecho: "Me envia o catálogo por favor" }] });
    expect(await op("autorizar_alerta", q)).toBe(true);
    expect(await op("finalizar_alerta", { ...q, message_id: "grupo-ok" })).toBe(true);
    expect(await estado(r)).toEqual({ ...pausado, avisos: 1 });

    // A notice is not sent if the team already took over the conversation.
    const assumida = await seed(3);
    await receber(assumida.conversa, assumida.lead, "Tem catálogo?");
    await db.query("UPDATE mimo_agente_conversas SET estado='humano',motivo='mensagem_manual' WHERE id=$1", [assumida.conversa]);
    const q2 = await op("reservar_alerta");
    expect(q2.lead_id).toBe(assumida.lead);
    expect(await op("autorizar_alerta", q2)).toBe(false);

    // Other paused reasons (influencer form, resale refusal) are unchanged: no notice.
    for (const [n, motivo] of [[4, "parceria_influencia"], [5, "falta_interesse"]] as const) {
      const outro = await seed(n, motivo);
      await receber(outro.conversa, outro.lead, "Me envia o catálogo por favor");
      expect((await estado(outro)).avisos).toBe(0);
    }

    // 0085: the agent answers instead of notifying, then pauses again; the lead stays lost.
    await db.exec("ALTER TABLE mimo_leads ADD COLUMN IF NOT EXISTS motivo_perda_codigo text");
    const responde = sql("drizzle/migrations/0085_mimo_agente_responde_representante.sql");
    await db.exec(responde);
    await db.exec(responde); // idempotent
    const worker = async (a: string, p: unknown = {}) => (await db.query<{ r: any }>("SELECT mimo_agente_worker($1,$2::jsonb) r", [a, JSON.stringify(p)])).rows[0].r;
    const novo = await seed(6);
    await db.query("UPDATE mimo_leads SET etapa='perdido',qualificacao='nao_qualificado',motivo_perda='sem perfil' WHERE id=$1", [novo.lead]).catch(() =>
      db.query("UPDATE mimo_leads SET etapa='perdido',qualificacao='nao_qualificado' WHERE id=$1", [novo.lead]));
    await db.query("UPDATE mimo_leads SET motivo_perda_codigo='sem_perfil' WHERE id=$1", [novo.lead]);
    // Real webhook path: linking the event to the lead fires the triggers.
    const chega = async (texto: string) => {
      const ev = crypto.randomUUID();
      await db.query("INSERT INTO mimo_whatsapp_eventos(id,empresa_id,vinculo_id,message_id,direcao,texto,contato_em) VALUES($1,$2,$3,$4,'recebida',$5,teste_agora())", [ev, emp, binding, "in-" + ev, texto]);
      await db.query("UPDATE mimo_whatsapp_eventos SET lead_id=$1 WHERE id=$2", [novo.lead, ev]);
    };
    const perdido = { etapa: "perdido", qualificacao: "nao_qualificado", avisos: 0 };
    await chega("Obrigada!");
    expect(await estado(novo)).toEqual({ ...perdido, estado: "pausada", motivo: "representacao", fila: 0 });
    for (const texto of ["Mas gostaria de saber como funciona", "E qual a comissão?"]) {
      await chega(texto);
      expect(await estado(novo)).toEqual({ ...perdido, estado: "agente", motivo: "representante_duvida", fila: 1 });
      await db.exec("UPDATE teste_relogio SET t=t+interval '1 minute'");
      const tarefa = await worker("reservar");
      expect(tarefa.conversa).toBe(novo.conversa);
      expect(await worker("autorizar", { ...tarefa, resultado: { resposta: "Funciona assim", dados: {}, estado: "agente", encaminhar: false, motivo: "representante_respondido", resumo: "" } })).toBe(true);
      expect(await worker("enviada", { ...tarefa, messageId: "resp-" + texto.length })).toBe(true);
      expect(await estado(novo)).toEqual({ ...perdido, estado: "pausada", motivo: "representacao", fila: 0 });
    }

    // 0109: a customer whose lead was closed by the order is answered while the conversation is with the agent.
    const cliente = await seed(7);
    await db.query("UPDATE mimo_agente_conversas SET estado='agente',motivo='' WHERE id=$1", [cliente.conversa]);
    await db.query("UPDATE mimo_leads SET etapa='pedido_fechado',valor_pedido=2000,conversao_em=teste_agora() WHERE id=$1", [cliente.lead]);
    const pergunta = async () => {
      const ev = crypto.randomUUID();
      await db.query("INSERT INTO mimo_whatsapp_eventos(id,empresa_id,vinculo_id,message_id,direcao,texto,contato_em) VALUES($1,$2,$3,$4,'recebida','Meu pedido já saiu?',teste_agora())", [ev, emp, binding, "in-" + ev]);
      await db.query("UPDATE mimo_whatsapp_eventos SET lead_id=$1 WHERE id=$2", [cliente.lead, ev]);
      await db.exec("UPDATE teste_relogio SET t=t+interval '1 minute'");
      return worker("reservar");
    };
    expect(await pergunta()).toBeNull();
    const cliente0109 = sql("drizzle/migrations/0109_mimo_agente_responde_cliente.sql");
    await db.exec(cliente0109);
    await db.exec(cliente0109); // idempotent
    expect((await pergunta()).conversa).toBe(cliente.conversa);
  } finally {
    await db.close();
  }
});
