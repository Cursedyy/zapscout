import { ehTempoEsgotado, type ErroBanco } from '@/lib/mimo-tira-erros';

type Resultado<T> = { data: T | null; error: ErroBanco };
/** true = a versão esperada foi gravada por este ator; false = não foi gravada; null = não deu para saber. */
type Conferencia = () => Promise<boolean | null>;

/**
 * Salvar do Tira Pedido com uma nova tentativa segura quando o banco demora (ex.: "upstream request timeout").
 * O tempo esgotado não diz se a gravação aconteceu: confere a versão no banco antes de repetir. Como o RPC exige
 * a versão esperada, a repetição nunca duplica; se a primeira chamada terminou depois, a repetição recebe "conflito"
 * e a conferência reconhece a gravação deste próprio ator em vez de acusar alteração de outra pessoa.
 */
export async function salvarResiliente<T>(chamar: () => PromiseLike<Resultado<T>>, conferir: Conferencia, gravado: () => T): Promise<Resultado<T>> {
  const primeira = await chamar();
  if (!primeira.error || !ehTempoEsgotado(primeira.error)) return primeira;
  const antes = await conferir();
  if (antes) return { data: gravado(), error: null };
  if (antes === null) return primeira;
  const segunda = await chamar();
  if (segunda.error && (segunda.error.code === '40001' || ehTempoEsgotado(segunda.error)) && (await conferir())) return { data: gravado(), error: null };
  return segunda;
}
