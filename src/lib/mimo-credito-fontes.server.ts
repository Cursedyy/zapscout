import {
  dossieDaDirectData,
  empresaDaBrasilApi,
  empresaDaReceitaWs,
  type DossieBiro,
  type EmpresaReceita,
  type FonteConsulta,
} from "./mimo-credito-fontes";

/**
 * Consultas públicas da análise antes da venda. Endereços fixos em HTTPS; só o CNPJ/CPF
 * consultado vai na URL. Redirect "manual" (o Workers recusa "error" antes da rede) e nunca seguido.
 */
const TEMPO_MS = 12_000;
export const URL_BRASILAPI = "https://brasilapi.com.br/api/cnpj/v1/";
export const URL_RECEITAWS = "https://receitaws.com.br/v1/cnpj/";
export const URL_DOSSIE_DIRECTD = "https://apiv3.directd.com.br/api/DossieCreditoCompleto";
/** O dossiê junta várias fontes do birô: mais tempo que as consultas gratuitas. */
const TEMPO_BIRO_MS = 30_000;

export const MENSAGEM_BIRO_SEM_TOKEN =
  "falta o token da Direct Data (segredo MIMO_DIRECTD_TOKEN no Lovable).";

/** Token da Direct Data só no servidor; nunca vai ao navegador. */
export const biroConfigurado = (env: Record<string, string | undefined> = process.env) =>
  !!env.MIMO_DIRECTD_TOKEN?.trim();

export type DependenciasFontes = {
  fetcher?: typeof fetch;
  env?: Record<string, string | undefined>;
};

class RespostaHttp extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

async function lerJson(
  fetcher: typeof fetch,
  url: string,
  headers: Record<string, string> = {},
  tempo = TEMPO_MS,
) {
  let res: Response;
  try {
    res = await fetcher(url, {
      headers: { accept: "application/json", ...headers },
      redirect: "manual",
      signal: AbortSignal.timeout(tempo),
    });
  } catch {
    throw Error("sem resposta (tempo esgotado ou falha de rede)");
  }
  if (!res.ok) throw new RespostaHttp(res.status);
  try {
    return (await res.json()) as unknown;
  } catch {
    throw Error("resposta que não é JSON");
  }
}

const motivo = (erro: unknown) =>
  erro instanceof RespostaHttp
    ? erro.status === 429
      ? "limite de consultas atingido, tente em 1 minuto"
      : `o serviço respondeu ${erro.status}`
    : erro instanceof Error
      ? erro.message
      : "falha desconhecida";

/** Cadastro do CNPJ na Receita: BrasilAPI e, se ela falhar (não "não encontrado"), ReceitaWS. */
export async function consultarReceita(
  cnpj: string,
  deps: DependenciasFontes = {},
): Promise<FonteConsulta<EmpresaReceita>> {
  const fetcher = deps.fetcher ?? fetch;
  let falhaBrasilApi: string;
  try {
    const empresa = empresaDaBrasilApi(await lerJson(fetcher, URL_BRASILAPI + cnpj));
    if (empresa) return { estado: "ok", dados: empresa };
    falhaBrasilApi = "formato inesperado";
  } catch (erro) {
    if (erro instanceof RespostaHttp && erro.status === 404)
      return { estado: "erro", motivo: "CNPJ não encontrado na Receita Federal." };
    falhaBrasilApi = motivo(erro);
  }
  try {
    const empresa = empresaDaReceitaWs(await lerJson(fetcher, URL_RECEITAWS + cnpj));
    if (empresa) return { estado: "ok", dados: empresa };
    return { estado: "erro", motivo: "CNPJ não encontrado na Receita Federal." };
  } catch (erro) {
    return {
      estado: "erro",
      motivo: `BrasilAPI: ${falhaBrasilApi}; ReceitaWS: ${motivo(erro)}.`,
    };
  }
}

/**
 * Dossiê QUOD Completo da Direct Data (consulta paga, R$ 6,99 publicados). Chamado só quando
 * alguém da gestão pede; o token vai no cabeçalho, nunca na URL.
 */
export async function consultarBiro(
  documento: string,
  deps: DependenciasFontes = {},
): Promise<FonteConsulta<DossieBiro>> {
  const token = (deps.env ?? process.env).MIMO_DIRECTD_TOKEN?.trim();
  if (!token) return { estado: "indisponivel", motivo: MENSAGEM_BIRO_SEM_TOKEN };
  const fetcher = deps.fetcher ?? fetch;
  const campo = documento.length === 14 ? "CNPJ" : "CPF";
  try {
    const json = await lerJson(
      fetcher,
      `${URL_DOSSIE_DIRECTD}?${campo}=${documento}`,
      { authorization: `Bearer ${token}` },
      TEMPO_BIRO_MS,
    );
    return { estado: "ok", dados: dossieDaDirectData(json, documento) };
  } catch (erro) {
    if (erro instanceof RespostaHttp) {
      if (erro.status === 401 || erro.status === 403)
        return {
          estado: "indisponivel",
          motivo:
            "a Direct Data recusou o token (confira MIMO_DIRECTD_TOKEN e se há restrição de IP na conta).",
        };
      if (erro.status === 402)
        return { estado: "erro", motivo: "sem saldo na Direct Data. Recarregue os créditos." };
      if (erro.status === 404)
        return { estado: "erro", motivo: "o birô não encontrou dados para este documento." };
      if (erro.status === 400)
        return { estado: "erro", motivo: "a Direct Data recusou o documento consultado." };
    }
    return { estado: "erro", motivo: `Direct Data: ${motivo(erro)}` };
  }
}
