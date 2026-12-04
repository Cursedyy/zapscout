/**
 * O Omie devolve textos cadastrais (razão social, nome fantasia) com entidades HTML:
 * "GIASSI &amp; CIA LTDA". Converte as entidades de volta para o caractere, em uma passada só
 * (então "&amp;lt;" vira "&lt;", não "<"). Entidades desconhecidas ficam como estão.
 */
const NOMEADAS: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function textoOmie(valor: string): string {
  return valor.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (inteira, nome: string) => {
    if (nome[0] === "#") {
      const codigo = nome[1] === "x" || nome[1] === "X" ? parseInt(nome.slice(2), 16) : parseInt(nome.slice(1), 10);
      return codigo > 0 && codigo <= 0x10ffff && !(codigo >= 0xd800 && codigo <= 0xdfff)
        ? String.fromCodePoint(codigo)
        : inteira;
    }
    return NOMEADAS[nome.toLowerCase()] ?? inteira;
  });
}
