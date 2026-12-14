import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const E = "10000000-0000-4000-8000-000000000001";
const ADMIN = "20000000-0000-4000-8000-000000000001";
const VENDEDOR = "20000000-0000-4000-8000-000000000002";
const GESTOR = "20000000-0000-4000-8000-000000000003";
const MARKETING = "20000000-0000-4000-8000-000000000004";
const ENTRADA = "30000000-0000-4000-8000-000000000001";
const PROPRIA = "30000000-0000-4000-8000-000000000002";
const LINHA_VENDEDOR = "30000000-0000-4000-8000-000000000003";
const ANTIGA = "30000000-0000-4000-8000-000000000004";
const SECUNDARIA = "50000000-0000-4000-8000-000000000001";
const LEAD = "40000000-0000-4000-8000-000000000001";
const FONE_LEAD = "5511999990001";
const ler = (p: string) => readFileSync(p, "utf8");
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const MIGRACAO = "docs/migracoes-preparadas/mimo-envio-linha-propria.sql";

type Reserva = {
  estado: string;
  id?: string;
  reserva?: string;
  vinculo?: string;
  numeroComercial?: string;
};

/** Banco com as funções reais. O administrador tem a entrada da IA no perfil e a linha própria como secundária. */
async function banco(com0076: boolean) {
  const db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT NULL::uuid$$;
    CREATE SCHEMA extensions; CREATE FUNCTION extensions.digest(text,text) RETURNS bytea LANGUAGE sql AS $$SELECT sha256(convert_to($1,'UTF8'))$$;
    CREATE TYPE empresa_papel AS ENUM('administrador','gestor','vendedor','marketing','administrativo');
    CREATE TABLE empresas(id uuid PRIMARY KEY,slug text,ativa boolean);
    CREATE TABLE empresa_membros(empresa_id uuid,user_id uuid,papel empresa_papel,ativo boolean);
    CREATE TABLE profiles(id uuid PRIMARY KEY,uazapi_instance_token text);
    CREATE TABLE uazapi_instancias(id uuid PRIMARY KEY,user_id uuid,tipo text,token text);
    CREATE FUNCTION empresa_papel_de(e uuid,u uuid) RETURNS empresa_papel LANGUAGE sql AS $$
      SELECT papel FROM public.empresa_membros WHERE empresa_id=e AND user_id=u AND ativo$$;
    CREATE FUNCTION tem_papel_empresa(e uuid,u uuid,p empresa_papel[]) RETURNS boolean LANGUAGE sql AS $$
      SELECT EXISTS(SELECT 1 FROM public.empresa_membros WHERE empresa_id=e AND user_id=u AND ativo AND papel=ANY(p))$$;
    CREATE FUNCTION is_membro_empresa(e uuid,u uuid) RETURNS boolean LANGUAGE sql AS $$
      SELECT EXISTS(SELECT 1 FROM public.empresa_membros WHERE empresa_id=e AND user_id=u AND ativo)$$;
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    CREATE TABLE storage.objects(bucket_id text,name text);
    INSERT INTO empresas VALUES('${E}','mimo',true);
    INSERT INTO empresa_membros VALUES('${E}','${ADMIN}','administrador',true),('${E}','${VENDEDOR}','vendedor',true),
      ('${E}','${GESTOR}','gestor',true),('${E}','${MARKETING}','marketing',true);
    INSERT INTO profiles VALUES('${ADMIN}','token-entrada'),('${VENDEDOR}','token-vendedor'),('${GESTOR}',NULL),('${MARKETING}',NULL);
    INSERT INTO uazapi_instancias VALUES('${SECUNDARIA}','${ADMIN}','secundaria','token-propria');`);
  for (const f of [
    "0008_mimo_leads_comerciais",
    "0009_mimo_whatsapp_recebimento",
    "0031_mimo_agente",
    "0038_mimo_agente_acesso_gestao",
  ])
    await db.exec(ler(`drizzle/migrations/${f}.sql`));
  await db.exec(`ALTER TABLE mimo_whatsapp_vinculos ADD COLUMN finalidade text;
    CREATE FUNCTION mimo_comercial_telefone_interno(_empresa uuid,_numero text) RETURNS boolean LANGUAGE sql AS $$
      SELECT EXISTS(SELECT 1 FROM public.mimo_whatsapp_vinculos WHERE empresa_id=_empresa AND ativo AND numero_comercial=_numero)$$;
    CREATE FUNCTION mimo_revenda_lead_por_telefone(uuid,text) RETURNS uuid LANGUAGE sql AS $$SELECT NULL::uuid$$;
    CREATE FUNCTION mimo_comercial_vincular(_empresa uuid,_ator uuid,_instancia uuid,_hash text,_numero text,_finalidade text)
      RETURNS uuid LANGUAGE plpgsql AS $$ DECLARE papel text; BEGIN IF papel::text='administrador' THEN NULL; END IF; RETURN NULL; END $$;
    INSERT INTO mimo_whatsapp_vinculos(id,empresa_id,owner_id,instancia_id,numero_comercial,token_sha256,ativo,confirmado_por,finalidade) VALUES
      ('${ENTRADA}','${E}','${ADMIN}',NULL,'5511888880001','${hash("token-entrada")}',true,'${ADMIN}','entrada'),
      ('${ANTIGA}','${E}','${GESTOR}',NULL,'5511888880002','${hash("token-antigo")}',false,'${GESTOR}','fechamento'),
      ('${PROPRIA}','${E}','${ADMIN}','${SECUNDARIA}','5511888880002','${hash("token-propria")}',true,'${ADMIN}','fechamento'),
      ('${LINHA_VENDEDOR}','${E}','${VENDEDOR}',NULL,'5511888880003','${hash("token-vendedor")}',true,'${VENDEDOR}','fechamento');
    INSERT INTO mimo_leads(id,empresa_id,nome_empresa,telefone,created_by) VALUES('${LEAD}','${E}','Lead fictício','${FONE_LEAD}','${ADMIN}');
    INSERT INTO mimo_agente_config(empresa_id,atualizado_por) VALUES('${E}','${ADMIN}');
    INSERT INTO mimo_whatsapp_eventos(empresa_id,vinculo_id,message_id,lead_id,direcao,texto,contato_em)
      VALUES('${E}','${ENTRADA}','inicial','${LEAD}','recebida','Quero conhecer os produtos',clock_timestamp());
    INSERT INTO mimo_agente_conversas(empresa_id,lead_id,vinculo_id,telefone,piloto,estado)
      VALUES('${E}','${LEAD}','${ENTRADA}','${FONE_LEAD}',false,'humano');`);
  await db.exec(ler("docs/migracoes-preparadas/mimo-conversa-comercial.sql"));
  // A trava da 0056 compara com a produção de 19/11; aqui interessa só o resultado dela.
  await db.exec(
    ler("drizzle/migrations/0056_mimo_whatsapp_pessoal_vendedor.sql").replace(
      /DO \$guard\$[\s\S]*?END \$guard\$;/,
      "",
    ),
  );
  if (com0076) await db.exec(ler("drizzle/migrations/0076_mimo_whatsapp_fechamento_por_ator.sql"));
  const op = async (acao: string, p: object, ator = ADMIN, lead: string | null = LEAD) =>
    (
      await db.query<{ r: boolean | Reserva }>(
        "SELECT mimo_conversa_comercial($1,$2,$3,$4,$5::jsonb) r",
        [E, ator, lead, acao, JSON.stringify(p)],
      )
    ).rows[0].r;
  const reservar = async (ator = ADMIN) =>
    (await op("reservar", { texto: "Olá!", solicitacao: crypto.randomUUID() }, ator)) as Reserva;
  const receber = async (
    vinculo: string,
    dono: string,
    token: string,
    id: string,
    fone: string,
    minha: boolean,
  ) =>
    (
      await db.query<{ l: string | null }>(
        "SELECT mimo_receber_whatsapp($1,$2,$3,$4,$5,'Contato','Mensagem',clock_timestamp(),$6) l",
        [vinculo, dono, hash(token), id, fone, minha],
      )
    ).rows[0].l;
  return { db, op, reservar, receber };
}

const casos = [
  { nome: "0056", com0076: false },
  { nome: "0056 + 0076", com0076: true },
];

it.each(casos)(
  "administrador envia pela linha própria ($nome)",
  async ({ com0076 }) => {
    const { db, op, reservar } = await banco(com0076);
    try {
      // O defeito: sem a 0076 o cargo é recusado; com ela, a linha secundária nunca é encontrada.
      if (com0076) expect(await reservar()).toEqual({ estado: "linha_indisponivel" });
      else expect(await op("linha_pessoal_disponivel", {}, ADMIN, null)).toBe(false);

      await db.exec(ler(MIGRACAO));
      await db.exec(ler(MIGRACAO)); // pode rodar de novo
      expect(await op("linha_pessoal_disponivel", {}, ADMIN, null)).toBe(true);

      const r = await reservar();
      expect(r).toMatchObject({
        estado: "reservada",
        vinculo: PROPRIA,
        numeroComercial: "5511888880002",
      });
      const envio = { id: r.id, reserva: r.reserva };
      expect(await op("autorizar", { ...envio, tokenHash: hash("token-entrada") })).toBe(false);
      expect(await op("autorizar", { ...envio, tokenHash: hash("token-propria") })).toBe(true);
      await db.query("SELECT mimo_agente_worker('enviada',$1::jsonb)", [
        JSON.stringify({ ...envio, messageId: "aceite-1" }),
      ]);
      expect(
        (
          await db.query(
            "SELECT vinculo_id,direcao,texto FROM mimo_whatsapp_eventos WHERE message_id='aceite-1'",
          )
        ).rows,
      ).toEqual([{ vinculo_id: PROPRIA, direcao: "enviada", texto: "Olá!" }]);
    } finally {
      await db.close();
    }
  },
  60000,
);

it("cada pessoa usa só a própria linha, e sem linha válida nada sai", async () => {
  const { db, reservar } = await banco(false);
  try {
    await db.exec(ler(MIGRACAO));
    expect(await reservar(VENDEDOR)).toMatchObject({
      estado: "reservada",
      vinculo: LINHA_VENDEDOR,
    });
    await db.exec("UPDATE mimo_agente_fila SET estado='cancelada'");
    // A linha antiga do gestor está pausada: não cai na entrada da IA nem na linha de outra pessoa.
    expect(await reservar(GESTOR)).toEqual({ estado: "linha_indisponivel" });
    await expect(reservar(MARKETING)).rejects.toThrow("Conversa indisponível");
    await db.exec("UPDATE uazapi_instancias SET token='token-trocado'");
    expect(await reservar()).toEqual({ estado: "linha_indisponivel" });
    await db.exec(
      `UPDATE uazapi_instancias SET token='token-propria'; UPDATE mimo_whatsapp_vinculos SET ativo=false WHERE id='${PROPRIA}'`,
    );
    expect(await reservar()).toEqual({ estado: "linha_indisponivel" });
  } finally {
    await db.close();
  }
}, 60000);

it("a linha própria do administrador só registra conversa de lead; a entrada continua criando lead", async () => {
  const { db, receber } = await banco(false);
  const total = async () =>
    (await db.query<{ n: number }>("SELECT count(*)::int n FROM mimo_whatsapp_eventos")).rows[0].n;
  try {
    await receber(PROPRIA, ADMIN, "token-propria", "antes", "5511777770001", false);
    expect(await total()).toBe(2); // o defeito: guarda a conversa de quem não é lead
    await db.exec(ler(MIGRACAO));

    expect(
      await receber(PROPRIA, ADMIN, "token-propria", "particular", "5511777770002", false),
    ).toBeNull();
    expect(
      await receber(PROPRIA, ADMIN, "token-propria", "particular-2", "5511777770002", true),
    ).toBeNull();
    expect(await total()).toBe(2);
    expect(
      (await db.query("SELECT 1 FROM mimo_agente_contatos WHERE telefone='5511777770002'")).rows,
    ).toHaveLength(0);

    await db.exec("UPDATE mimo_agente_conversas SET estado='agente'");
    expect(await receber(PROPRIA, ADMIN, "token-propria", "resposta", FONE_LEAD, false)).toBe(LEAD);
    expect((await db.query("SELECT estado FROM mimo_agente_conversas")).rows).toEqual([
      { estado: "humano" },
    ]);

    const novo = await receber(ENTRADA, ADMIN, "token-entrada", "novo", "5511777770003", false);
    expect((await db.query("SELECT telefone FROM mimo_leads WHERE id=$1", [novo])).rows).toEqual([
      { telefone: "5511777770003" },
    ]);
    expect(await receber(LINHA_VENDEDOR, VENDEDOR, "token-vendedor", "v1", FONE_LEAD, true)).toBe(
      LEAD,
    );
    await expect(receber(ANTIGA, GESTOR, "token-antigo", "x", FONE_LEAD, true)).rejects.toThrow(
      "Vínculo não autorizado",
    );
  } finally {
    await db.close();
  }
}, 60000);

it("não altera nada se a função do banco não for a esperada, e o auxiliar é só do servidor", async () => {
  const { db, op } = await banco(false);
  try {
    const def = (
      await db.query<{ d: string }>(
        "SELECT pg_get_functiondef('mimo_receber_whatsapp_comercial'::regproc) d",
      )
    ).rows[0].d;
    await db.exec(def.replace("Evento inválido", "Evento recusado"));
    await expect(db.exec(ler(MIGRACAO))).rejects.toThrow("nada foi alterado");
    await db.exec("ROLLBACK");
    expect(await op("linha_pessoal_disponivel", {}, ADMIN, null)).toBe(false);
    await db.exec(def);
    await db.exec(ler(MIGRACAO));
    await db.exec("SET ROLE authenticated");
    await expect(db.query("SELECT mimo_linha_propria($1)", [PROPRIA])).rejects.toThrow(
      "permission denied",
    );
  } finally {
    await db.close();
  }
}, 60000);
