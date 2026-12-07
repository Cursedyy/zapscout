/** Comprovante SUFRAMA em PDF: regras puras usadas no navegador e no servidor. */
export const LIMITE_COMPROVANTE_BYTES = 5_000_000;
export const caminhoComprovanteSuframa = (empresa: string, lead: string, id: string) =>
  `${empresa}/suframa/${lead}/${id}.pdf`;
/** Confere o conteúdo real do arquivo ("%PDF-"), não só o nome. */
export function ehPdf(bytes: Uint8Array) {
  return [0x25, 0x50, 0x44, 0x46, 0x2d].every((b, i) => bytes[i] === b);
}
export function paraBase64(bytes: Uint8Array) {
  let texto = "";
  for (let i = 0; i < bytes.length; i += 8192)
    texto += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(texto);
}
export const deBase64 = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
export function validarComprovante(bytes: Uint8Array) {
  if (bytes.length > LIMITE_COMPROVANTE_BYTES)
    throw new Error("O comprovante precisa ter até 5 MB.");
  if (!ehPdf(bytes)) throw new Error("O comprovante precisa ser um arquivo PDF.");
}
