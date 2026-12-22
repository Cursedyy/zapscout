import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { escolhaRevendaPerfilAgente, opcoesPerguntaAgente, PERGUNTA_ASSUNTO_AGENTE, textoOpcaoAgente } from "./mimo-agente-opcoes";

/** The answer each option of the current profile menu stores as the lead's message. */
const respostasDoMenu = opcoesPerguntaAgente(PERGUNTA_ASSUNTO_AGENTE)!.map((opcao) => textoOpcaoAgente(opcao.split("|")[1])!);

// Migration 0083 on minimal synthetic tables (only the columns the trigger reads and writes).
async function banco(motivo = "representacao", lead: [string, string, string] = ["perdido", "nao_qualificado", "sem_perfil"]) {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE TABLE mimo_agente_conversas(id uuid PRIMARY KEY,empresa_id uuid,lead_id uuid,estado text,motivo text,followup_bloqueado boolean,updated_at timestamptz);
    CREATE TABLE mimo_whatsapp_eventos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,lead_id uuid,direcao text,texto text);
    CREATE TABLE mimo_leads(id uuid,empresa_id uuid,etapa text,qualificacao text,motivo_perda_codigo text);
    CREATE TABLE mimo_agente_historico(empresa_id uuid,conversa_id uuid,acao text,dados jsonb);`);
  await db.exec(readFileSync("drizzle/migrations/0083_mimo_agente_reabrir_revenda_apos_formulario.sql", "utf8"));
  await db.exec(readFileSync("drizzle/migrations/0111_mimo_botoes_revenda_reabrem.sql", "utf8"));
  // The live table has this trigger: without 0106 it put the reminder block back on reopening.
  await db.exec(readFileSync("drizzle/migrations/0106_mimo_followup_lead_reaberto.sql", "utf8"));
  await db.exec("CREATE TRIGGER mimo_agente_followup_bloquear BEFORE INSERT OR UPDATE ON mimo_agente_conversas FOR EACH ROW EXECUTE FUNCTION mimo_agente_followup_bloquear()");
  const e = crypto.randomUUID(), l = crypto.randomUUID(), c = crypto.randomUUID();
  await db.query("INSERT INTO mimo_leads VALUES($1,$2,$3,$4,$5)", [l, e, ...lead]);
  await db.query("INSERT INTO mimo_agente_conversas VALUES($1,$2,$3,'pausada',$4,true,now())", [c, e, l, motivo]);
  // Webhook shape: the event is stored first and linked to the lead afterwards (fires the trigger).
  const recebida = async (texto: string, direcao = "recebida") => {
    const id = crypto.randomUUID();
    await db.query("INSERT INTO mimo_whatsapp_eventos(id,empresa_id,direcao,texto) VALUES($1,$2,$3,$4)", [id, e, direcao, texto]);
    await db.query("UPDATE mimo_whatsapp_eventos SET lead_id=$1 WHERE id=$2", [l, id]);
  };
  const estado = async () => ({
    conversa: (await db.query<{ estado: string; motivo: string; followup_bloqueado: boolean }>("SELECT estado,motivo,followup_bloqueado FROM mimo_agente_conversas")).rows[0],
    lead: (await db.query("SELECT etapa,qualificacao,motivo_perda_codigo FROM mimo_leads")).rows[0],
    historico: (await db.query("SELECT acao,dados->>'motivoAnterior' AS anterior FROM mimo_agente_historico")).rows,
  });
  return { db, recebida, estado };
}

describe("0083: revenda depois do formulário de representante/influenciador", () => {
  it.each(["Quero distribuir", "Quero revender", " quero distribuir! "])("toque de revenda (%s) reabre conversa e lead", async (texto) => {
    const b = await banco();
    await b.recebida(texto);
    expect(await b.estado()).toEqual({
      conversa: { estado: "agente", motivo: "retomada_lead", followup_bloqueado: false },
      lead: { etapa: "contato_realizado", qualificacao: "pendente", motivo_perda_codigo: null },
      historico: [{ acao: "reabrir_revenda", anterior: "representacao" }],
    });
  });

  it.each(["representacao", "parceria_influencia"])("0111: só as opções de revenda do menu atual reabrem depois do formulário (%s)", async (motivo) => {
    expect(respostasDoMenu.filter(escolhaRevendaPerfilAgente)).toHaveLength(5);
    for (const texto of respostasDoMenu) {
      const b = await banco(motivo);
      await b.recebida(texto);
      const revenda = escolhaRevendaPerfilAgente(texto);
      expect(await b.estado(), texto).toMatchObject(revenda
        ? { conversa: { estado: "agente", motivo: "retomada_lead" }, lead: { qualificacao: "pendente" } }
        : { conversa: { estado: "pausada", motivo }, lead: { qualificacao: "nao_qualificado" } });
      await b.db.close();
    }
  });

  it("devolvida pela equipe continua sem lembretes", async () => {
    const b = await banco();
    await b.db.exec("UPDATE mimo_agente_conversas SET estado='agente',motivo='devolver'");
    expect((await b.estado()).conversa.followup_bloqueado).toBe(true);
  });

  it("vale também depois do formulário de influenciador", async () => {
    const b = await banco("parceria_influencia");
    await b.recebida("Quero revender");
    expect((await b.estado()).conversa).toMatchObject({ estado: "agente" });
  });

  it("texto livre, mensagem enviada, outra pausa ou lead mexido à mão não reabrem", async () => {
    for (const [motivo, lead, texto, direcao] of [
      ["representacao", ["perdido", "nao_qualificado", "sem_perfil"], "quero distribuir em SP também, mas sou representante", "recebida"],
      ["representacao", ["perdido", "nao_qualificado", "sem_perfil"], "Quero distribuir", "enviada"],
      ["falta_interesse", ["perdido", "nao_qualificado", "sem_perfil"], "Quero distribuir", "recebida"],
      ["representacao", ["perdido", "nao_qualificado", "preco"], "Quero distribuir", "recebida"],
    ] as const) {
      const b = await banco(motivo, [...lead]);
      await b.recebida(texto, direcao);
      const s = await b.estado();
      expect(s.conversa.estado).toBe("pausada");
      expect(s.historico).toEqual([]);
    }
  });
});
