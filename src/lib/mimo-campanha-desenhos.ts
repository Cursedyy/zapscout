import { z } from "zod";

export const BUCKET_DESENHOS = "mimo-campanha-desenhos";
export const LIMITE_DESENHO = 25 * 1024 * 1024;
export const TIPOS_DESENHO = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
} as const;
export type MimeDesenho = keyof typeof TIPOS_DESENHO;
/** Formatos aceitos em novos envios (pedido do marketing em 02/12/2026). WebP, MP4 e MOV
 * continuam em TIPOS_DESENHO só para baixar os envios antigos. */
export const TIPOS_ENVIO_DESENHO = ["image/png", "image/jpeg"] as const;
export const ERRO_FORMATO_DESENHO = "Envie o desenho em PNG, JPG ou JPEG.";
export function podeEnviarDesenho(tipo: string): tipo is (typeof TIPOS_ENVIO_DESENHO)[number] {
  return (TIPOS_ENVIO_DESENHO as readonly string[]).includes(tipo);
}

export const instagramDesenho = z
  .string()
  .transform((valor) => valor.trim().replace(/^@/, "").toLowerCase())
  .pipe(
    z
      .string()
      .regex(/^(?!\.)(?!.*\.\.)(?!.*\.$)[a-z0-9_.]{1,30}$/, "Informe um @ do Instagram válido."),
  );

export const podeVerDesenhos = (papel: string) =>
  ["administrador", "gestor", "marketing", "lider_marketing"].includes(papel);

export function mimeDesenho(tipo: string): tipo is MimeDesenho {
  return Object.hasOwn(TIPOS_DESENHO, tipo);
}

export function caminhoDesenho(empresa: string, id: string, hash: string, mime: MimeDesenho) {
  return `${empresa}/${id}/${hash}.${TIPOS_DESENHO[mime]}`;
}

export function tipoArquivoDesenho(arquivo: File): string {
  if (podeEnviarDesenho(arquivo.type)) return arquivo.type;
  if (arquivo.type && arquivo.type !== "application/octet-stream") return "";
  const extensao = arquivo.name.toLowerCase().split(".").at(-1);
  if (extensao === "jpeg" || extensao === "jpg") return "image/jpeg";
  return extensao === "png" ? "image/png" : "";
}

// Campanha encerrada em 08/12/2026. Para reabrir, volte para false.
export const CAMPANHA_DESENHOS_ENCERRADA = true;
export const AVISO_CAMPANHA_ENCERRADA = "A campanha de desenhos foi encerrada.";
