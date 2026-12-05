import {
  uazInitInstance,
  uazConnect,
  uazStatus,
  uazUpdateWebhook,
  uazTokenInstanciaNaoPareada,
  UazApiError,
} from "./uazapi.server";
import { publicWebhookUrl } from "./whatsapp.functions";
import { mensagemFalhaConexaoMimo } from "./mimo-whatsapp-conexao.server";

type InstanciaRow = {
  id: string;
  token: string | null;
  status: string;
  numero: string | null;
};

type Tipo = "prospeccao" | "secundaria";
type Db = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
const MUDOU = "A conexão mudou em outra tentativa. Atualize o status antes de tentar de novo.";

const httpStatus = (e: unknown) =>
  e instanceof UazApiError && e.tipo === "http" ? e.status : undefined;

/**
 * Whether the provider no longer knows this token (instance deleted in the UAZAPI panel).
 * Only 401 counts; a 404 may be a missing route, so it is confirmed with a status read.
 * Recreating on a false positive would spend a plan slot and orphan the saved instance.
 */
async function tokenInexistente(e: unknown, token: string) {
  if (httpStatus(e) === 401) return true;
  if (httpStatus(e) !== 404) return false;
  try {
    await uazStatus(token);
    return false;
  } catch (confirmacao) {
    return httpStatus(confirmacao) === 401;
  }
}

/** Candidate only: ownership and uniqueness are checked by the atomic save RPC. */
async function tokenOrfao(nome: string) {
  try {
    return await uazTokenInstanciaNaoPareada(nome);
  } catch {
    return null;
  }
}

async function novaInstancia(db: Db, userId: string, tipo: Tipo, anterior: InstanciaRow | null) {
  const nome = `zapscout_${tipo}_${userId.slice(0, 8)}`;
  const criada = { token: await tokenOrfao(nome) };
  // One provider call per click, never retried: a 429 here is usually the plan's instance limit.
  if (!criada.token)
    try {
      criada.token = (await uazInitInstance(nome)).token;
    } catch (e) {
      throw new Error(mensagemFalhaConexaoMimo(e, "criar instância"));
    }
  const row = await obterOuSalvar(db, userId, tipo, criada.token, anterior);
  if (!row) throw new Error(MUDOU);
  return row;
}

/** Service-only transaction: preflight/read with no token, atomic compare-and-save otherwise. */
async function obterOuSalvar(
  db: Db,
  userId: string,
  tipo: Tipo,
  token: string | null = null,
  anterior: InstanciaRow | null = null,
): Promise<InstanciaRow | null> {
  const { data, error } = await db.rpc(
    "uazapi_instancia_extra_obter_ou_salvar" as never,
    {
      _ator: userId,
      _tipo: tipo,
      _token: token,
      _anterior_id: anterior?.id ?? null,
      _anterior_token: anterior?.token ?? null,
    } as never,
  );
  if (error) {
    if (["PGRST202", "42883"].includes(error.code))
      throw new Error(
        "A conexão do WhatsApp precisa de uma atualização no banco. Avise o administrador antes de tentar novamente.",
      );
    if (error.code === "ZU001") throw new Error(MUDOU);
    if (["ZU002", "23505"].includes(error.code))
      throw new Error(
        "Esta conexão possui uma referência conflitante. Avise o administrador para conferir o cadastro antes de tentar novamente.",
      );
    console.error("Operação atômica da instância extra falhou:", error.code);
    throw new Error(
      "Não foi possível consultar ou salvar a conexão do seu WhatsApp. Atualize o status antes de tentar novamente.",
    );
  }
  return data as unknown as InstanciaRow | null;
}

async function parear(token: string) {
  try {
    await uazUpdateWebhook(token, publicWebhookUrl(), ["messages"]);
  } catch (e) {
    if (httpStatus(e) === 401 || httpStatus(e) === 404) throw e;
    console.warn("Falha ao configurar webhook UAZAPI (instância extra):", e);
  }
  return uazConnect(token);
}

/** Reuses the member's own stored instance; creates one only when none exists or the provider no longer knows it. */
export async function garantirInstanciaExtra(db: Db, userId: string, tipo: Tipo) {
  let row = await obterOuSalvar(db, userId, tipo);
  if (!row?.token) row = await novaInstancia(db, userId, tipo, row);
  try {
    const conn = await parear(row.token!);
    return { id: row.id, status: conn.status, qrcode: conn.qrcode ?? null };
  } catch (e) {
    if (!(await tokenInexistente(e, row.token!)))
      throw new Error(mensagemFalhaConexaoMimo(e, "pareamento"));
  }
  row = await novaInstancia(db, userId, tipo, row);
  try {
    const conn = await parear(row.token!);
    return { id: row.id, status: conn.status, qrcode: conn.qrcode ?? null };
  } catch (e) {
    throw new Error(mensagemFalhaConexaoMimo(e, "pareamento"));
  }
}
