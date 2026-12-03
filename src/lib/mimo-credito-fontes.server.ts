import {
  empresaDaBrasilApi,
  empresaDaReceitaWs,
  sancoesDaTransparencia,
  type CadastroSancao,
  type EmpresaReceita,
  type FonteConsulta,
  type Sancao,
} from "./mimo-credito-fontes";

/**
 * Consultas públicas da análise antes da venda. Endereços fixos em HTTPS; só o CNPJ/CPF
 * consultado vai na URL. Redirect "manual" (o Workers recusa "error" antes da rede) e nunca seguido.
 */
const TEMPO_MS = 12_000;
export const URL_BRASILAPI = "https://brasilapi.com.br/api/cnpj/v1/";
export const URL_RECEITAWS = "https://receitaws.com.br/v1/cnpj/";
export const URL_TRANSPARENCIA = "https://api.portaldatransparencia.gov.br/api-de-dados/";

export const MENSAGEM_TRANSPARENCIA_SEM_CHAVE =
  "falta a chave gratuita do Portal da Transparência (segredo MIMO_TRANSPARENCIA_TOKEN).";

export type DependenciasFontes = {
  fetcher?: typeof fetch;
  env?: Record<string, string | undefined>;
};

class RespostaHttp extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

async function lerJson(fetcher: typeof fetch, url: string, headers: Record<string, string> = {}) {
  let res: Response;
  try {
    res = await fetcher(url, {
      headers: { accept: "application/json", ...headers },
      redirect: "manual",
      signal: AbortSignal.timeout(TEMPO_MS),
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

/** CEIS e CNEP (Portal da Transparência), primeira página de cada; exige chave gratuita. */
export async function consultarSancoes(
  documento: string,
  deps: DependenciasFontes = {},
): Promise<FonteConsulta<Sancao[]>> {
  const chave = (deps.env ?? process.env).MIMO_TRANSPARENCIA_TOKEN?.trim();
  if (!chave) return { estado: "indisponivel", motivo: MENSAGEM_TRANSPARENCIA_SEM_CHAVE };
  const fetcher = deps.fetcher ?? fetch;
  const cadastros: CadastroSancao[] = ["CEIS", "CNEP"];
  try {
    const listas = await Promise.all(
      cadastros.map(async (cadastro) =>
        sancoesDaTransparencia(
          cadastro,
          await lerJson(
            fetcher,
            `${URL_TRANSPARENCIA}${cadastro.toLowerCase()}?codigoSancionado=${documento}&pagina=1`,
            { "chave-api-dados": chave },
          ),
          documento,
        ),
      ),
    );
    return { estado: "ok", dados: listas.flat() };
  } catch (erro) {
    if (erro instanceof RespostaHttp && (erro.status === 401 || erro.status === 403))
      return {
        estado: "indisponivel",
        motivo: "o Portal da Transparência recusou a chave (MIMO_TRANSPARENCIA_TOKEN).",
      };
    return { estado: "erro", motivo: `Portal da Transparência: ${motivo(erro)}.` };
  }
}
