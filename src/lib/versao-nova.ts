/**
 * Depois de cada publicação os arquivos JS ganham nomes novos e os antigos deixam de existir.
 * Uma aba aberta antes disso ainda pede os nomes antigos quando carrega algo sob demanda
 * (ex.: jsPDF ao baixar a proposta) e o navegador responde "Failed to fetch dynamically
 * imported module". Isso não é defeito do recurso: basta recarregar a página.
 */
export const MENSAGEM_VERSAO_NOVA =
  "O painel foi atualizado enquanto esta página estava aberta. Recarregue a página (F5) e tente de novo.";

const FALHA_DE_VERSAO =
  /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css|chunkloaderror|loading chunk \S+ failed/i;

/** A falha é de arquivo da versão anterior (Chrome, Firefox, Safari e o preload do Vite)? */
export function ehFalhaDeVersao(e: unknown): boolean {
  const texto = e instanceof Error ? `${e.name} ${e.message}` : typeof e === "string" ? e : "";
  return FALHA_DE_VERSAO.test(texto);
}

/** Carrega um módulo sob demanda trocando a falha de versão antiga por uma mensagem que diz o que fazer. */
export async function importarModulo<T>(carregar: () => Promise<T>): Promise<T> {
  try {
    return await carregar();
  } catch (e) {
    if (ehFalhaDeVersao(e)) throw new Error(MENSAGEM_VERSAO_NOVA, { cause: e });
    throw e;
  }
}
