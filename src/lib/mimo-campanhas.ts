import { z } from "zod";
import { IMAGEM_DISPARO_MAX } from "./mimo-central-disparos";

const dia = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Informe uma data válida.")
  .refine(
    (v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v,
    "Informe uma data válida.",
  );
/** Artes da campanha (migração 0036): uma por rede e a geral, para as redes sem arte própria. */
export const BUCKET_CAMPANHAS = "mimo-campanhas";
export const ARTE_GERAL = "Geral";
export const ARTES_MAX = 6;
const arteSchema = z.object({
  nome: z.string().trim().min(1).max(160),
  path: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png)$/),
});
export type ArteCampanha = z.infer<typeof arteSchema>;
export const prepararArteSchema = z
  .object({
    mime: z.enum(["image/jpeg", "image/png"]),
    tamanho: z.number().int().min(1).max(IMAGEM_DISPARO_MAX),
  })
  .strict();
const chaveRede = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();
export const statusCampanhaMimoSchema = z.enum(["rascunho", "publicada", "arquivada"]);
export const campanhaMimoSchema = z
  .object({
    id: z.string().uuid().optional(),
    versao: z.number().int().positive().optional(),
    nome: z.string().trim().min(3, "Informe o nome da campanha.").max(200),
    inicio: dia,
    fim: dia,
    produtos: z.string().trim().max(10000),
    condicoes: z.string().trim().max(10000),
    status: statusCampanhaMimoSchema,
    /** Ausente = não mexe nas artes já gravadas. */
    imagens: z
      .array(arteSchema)
      .max(ARTES_MAX, `Use no máximo ${ARTES_MAX} artes.`)
      .refine((v) => new Set(v.map((a) => chaveRede(a.nome))).size === v.length, {
        message: "Use uma arte só por rede.",
      })
      .optional(),
  })
  .refine((v) => v.fim >= v.inicio, {
    path: ["fim"],
    message: "O término deve ser igual ou posterior ao início.",
  })
  .refine((v) => v.status !== "publicada" || (!!v.produtos && !!v.condicoes), {
    path: ["condicoes"],
    message: "Para publicar, informe produtos, preços e condições.",
  })
  .refine((v) => !v.id || !!v.versao, {
    path: ["versao"],
    message: "Reabra a campanha antes de editar.",
  });
export type CampanhaMimoInput = z.infer<typeof campanhaMimoSchema>;
export type CampanhaMimo = Omit<CampanhaMimoInput, "id" | "versao"> & {
  id: string;
  versao: number;
  updated_at: string;
};
export const podeGerenciarCampanhas = (papel: string) =>
  ["administrador", "gestor", "marketing", "lider_marketing"].includes(papel);
export function situacaoCampanha(c: Pick<CampanhaMimo, "status" | "inicio" | "fim">, hoje: string) {
  if (c.status === "rascunho") return "Rascunho";
  if (c.status === "arquivada") return "Arquivada";
  if (hoje < c.inicio) return "Programada";
  return hoje > c.fim ? "Encerrada" : "Em vigor";
}

export type CampanhaComArte = Pick<CampanhaMimo, "nome" | "status" | "inicio" | "fim"> & {
  imagens: ArteCampanha[];
};
/**
 * Arte que vale para a rede no dia: a da própria rede; senão, a geral. Só campanha publicada e em
 * vigor. Havendo mais de uma campanha no dia, vale a que começou por último.
 */
export function arteDaRede(campanhas: CampanhaComArte[], rede: string, dia: string) {
  const artes = campanhas
    .filter((c) => c.status === "publicada" && c.inicio <= dia && dia <= c.fim)
    .sort((a, b) => b.inicio.localeCompare(a.inicio))
    .flatMap((c) => c.imagens);
  const da = (nome: string) => artes.find((a) => chaveRede(a.nome) === chaveRede(nome));
  return (rede.trim() && da(rede)) || da(ARTE_GERAL) || null;
}
/** Redes (sem repetir) que ficariam sem arte no dia. Unidade sem rede depende da arte geral. */
export function redesSemArte(campanhas: CampanhaComArte[], redes: string[], dia: string) {
  return [...new Set(redes.map((r) => r.trim()))]
    .filter((r) => !arteDaRede(campanhas, r, dia))
    .map((r) => r || "lojas sem rede")
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
}
export const avisoSemArte = (redes: string[], dia: string) =>
  `Falta a arte de ${redes.join(", ")} para ${dia.split("-").reverse().join("/")}. Cadastre em Marketing › Campanhas, em uma campanha publicada que valha nesse dia.`;
