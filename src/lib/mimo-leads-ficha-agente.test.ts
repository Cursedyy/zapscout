import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

// Synthetic, minimal schema with only the columns the 0071 sync reads and writes.
const db = new PGlite();
const empresa = crypto.randomUUID(), vinculo = crypto.randomUUID(), membro = crypto.randomUUID();
const comoMembro = (uid: string | null) => db.query("SELECT set_config('teste.uid',$1,false)", [uid ?? ""]);

beforeAll(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('teste.uid',true),'')::uuid$$;
    CREATE TABLE mimo_leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,nome_empresa text NOT NULL,
      nome_contato text NOT NULL DEFAULT '',telefone text NOT NULL DEFAULT '',telefone_normalizado text,
      perfil text NOT NULL DEFAULT 'outro',etapa text NOT NULL DEFAULT 'novo',qualificacao text NOT NULL DEFAULT 'pendente',
      responsavel_id uuid,updated_at timestamptz DEFAULT now());
    CREATE TABLE mimo_lead_historico(id serial PRIMARY KEY,empresa_id uuid,lead_id uuid,alterado_por uuid,acao text,anterior jsonb,atual jsonb);
    CREATE FUNCTION mimo_lead_auditar() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;
    CREATE TRIGGER mimo_lead_auditar AFTER INSERT OR UPDATE ON mimo_leads FOR EACH ROW EXECUTE FUNCTION mimo_lead_auditar();
    CREATE TABLE mimo_agente_conversas(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),empresa_id uuid,lead_id uuid,vinculo_id uuid,
      telefone text,piloto boolean NOT NULL DEFAULT false,dados jsonb NOT NULL DEFAULT '{}',motivo text NOT NULL DEFAULT '');`);
  await db.exec(readFileSync("drizzle/migrations/0071_mimo_leads_ficha_agente.sql", "utf8"));
  await db.exec(readFileSync("drizzle/migrations/0072_mimo_lead_empresa_sem_letras.sql", "utf8"));
});

const uf = async (texto: string) =>
  (await db.query<{ uf: string }>("SELECT mimo_uf_de_texto($1) uf", [texto])).rows[0]!.uf;
const dado = (valor: string) => ({ valor, evidencia: valor });
async function novoLead(telefone: string, nome = telefone) {
  await comoMembro(null);
  const l = (await db.query<{ id: string }>(
    "INSERT INTO mimo_leads(empresa_id,nome_empresa,nome_contato,telefone,telefone_normalizado) VALUES($1,$2,$3,$4,$4) RETURNING id",
    [empresa, nome, nome === telefone ? "" : nome, telefone])).rows[0]!.id;
  const c = (await db.query<{ id: string }>(
    "INSERT INTO mimo_agente_conversas(empresa_id,lead_id,vinculo_id,telefone) VALUES($1,$2,$3,$4) RETURNING id",
    [empresa, l, vinculo, telefone])).rows[0]!.id;
  return { l, c };
}
const conversar = (c: string, dados: object, motivo = "") =>
  db.query("UPDATE mimo_agente_conversas SET dados=$2,motivo=$3 WHERE id=$1", [c, JSON.stringify(dados), motivo]);
const lead = async (l: string) => (await db.query<Record<string, string>>(
  "SELECT nome_empresa,nome_contato,estado,ramo,perfil,etapa,qualificacao FROM mimo_leads WHERE id=$1", [l])).rows[0]!;

describe("ficha do lead preenchida pelo agente (0071)", () => {
  it("reconhece o estado nas respostas usuais", async () => {
    expect(await uf("SP")).toBe("SP");
    expect(await uf("sp.")).toBe("SP");
    expect(await uf("Rio de janeiro.")).toBe("RJ");
    expect(await uf("Espírito santo")).toBe("ES");
    expect(await uf("Mato Grosso do Sul")).toBe("MS");
    expect(await uf("Indaiatuba - SP")).toBe("SP");
    expect(await uf("Belo Horizonte MG")).toBe("MG");
    expect(await uf("Belém - Pará")).toBe("PA");
    expect(await uf("vendo para SP")).toBe("SP");
    expect(await uf("Região Sul")).toBe("Região Sul");
  });

  it("nome, estado e ramo informados ao agente vão para a ficha, com perfil coerente", async () => {
    const { l, c } = await novoLead("5521999990001");
    await conversar(c, { nome: dado("Ana Souza"), cidade_uf: dado("Rio de janeiro"), estabelecimento: dado("Empório"), revenda: dado("Quero revender") });
    expect(await lead(l)).toMatchObject({ nome_contato: "Ana Souza", nome_empresa: "Ana Souza", estado: "RJ", ramo: "Empório", perfil: "emporio", etapa: "novo", qualificacao: "pendente" });
    const h = (await db.query<{ alterado_por: string | null }>("SELECT alterado_por FROM mimo_lead_historico WHERE lead_id=$1", [l])).rows;
    expect(h.at(-1)!.alterado_por).toBeNull();
  });

  it("mantém o nome da empresa vindo do WhatsApp e mapeia mercearia e distribuidor", async () => {
    const a = await novoLead("5521999990002", "Mercearia do Zé");
    await conversar(a.c, { nome: dado("José"), estabelecimento: dado("Mercearia") });
    expect(await lead(a.l)).toMatchObject({ nome_empresa: "Mercearia do Zé", nome_contato: "José", perfil: "supermercado" });
    const b = await novoLead("5521999990003");
    await conversar(b.c, { revenda: dado("Quero distribuir"), estabelecimento: dado("Alimentos") });
    expect(await lead(b.l)).toMatchObject({ perfil: "distribuidor", ramo: "Alimentos" });
    const r = await novoLead("5521999990004");
    await conversar(r.c, {}, "representacao");
    expect((await lead(r.l)).perfil).toBe("representante");
  });

  it("nunca sobrescreve o que a equipe digitou, mesmo quando a ação parte de um membro", async () => {
    const { l, c } = await novoLead("5521999990005");
    await conversar(c, { nome: dado("Bia"), estabelecimento: dado("Padaria") });
    await comoMembro(membro);
    await db.query("UPDATE mimo_leads SET ramo='Padaria e confeitaria',perfil='outro' WHERE id=$1", [l]);
    // A manager's panel action re-runs the sync under the member's session.
    await conversar(c, { nome: dado("Beatriz"), estabelecimento: dado("Farmácia"), cidade_uf: dado("PR") }, "assumir");
    expect(await lead(l)).toMatchObject({ ramo: "Padaria e confeitaria", nome_contato: "Beatriz", estado: "PR", perfil: "outro" });
    const autores = (await db.query<{ alterado_por: string | null; ramo: string | null }>(
      "SELECT alterado_por, atual->>'ramo' ramo FROM mimo_lead_historico WHERE lead_id=$1 ORDER BY id", [l])).rows;
    expect(autores.filter((x) => x.alterado_por === membro)).toHaveLength(1);
    await comoMembro(null);
  });

  it("empresa só com emojis vira o nome informado; com letras, fica (0072)", async () => {
    const a = await novoLead("5521999990007", "🤍🤍");
    await conversar(a.c, { nome: dado("Raiane") });
    expect(await lead(a.l)).toMatchObject({ nome_empresa: "Raiane", nome_contato: "Raiane" });
    const b = await novoLead("5521999990008", "#vidalinda😍");
    await conversar(b.c, { nome: dado("Jeane") });
    expect((await lead(b.l)).nome_empresa).toBe("#vidalinda😍");
  });

  it("ignora o botão Outro e conversas de piloto", async () => {
    const { l, c } = await novoLead("5521999990006");
    await conversar(c, { estabelecimento: dado("Outro ramo") });
    expect((await lead(l)).ramo).toBe("");
    await db.query("UPDATE mimo_agente_conversas SET piloto=true WHERE id=$1", [c]);
    await conversar(c, { nome: dado("Piloto") });
    expect((await lead(l)).nome_contato).toBe("");
  });
});
