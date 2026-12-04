import { z } from "zod";
import { textoOmie } from "./mimo-omie-texto";
import { diasEntre, type Titulo } from "./mimo-inadimplencia";

/**
 * Consulta de crédito do cliente a partir do que a API do Omie expõe: limite de crédito,
 * bloqueio de faturamento e títulos a receber em aberto. Módulo puro, sem rede.
 * A consulta de restrições em birôs (Boa Vista/Quod) do Omie não tem API e fica fora daqui.
 */
export const apenasDigitos = (valor: string) => valor.replace(/\D/g, "");

export const documentoCreditoSchema = z.object({
  documento: z
    .string()
    .trim()
    .max(30)
    .transform(apenasDigitos)
    .refine((d) => d.length === 11 || d.length === 14, "Informe um CNPJ (14 dígitos) ou CPF (11 dígitos)."),
});

export function mascararDocumento(digitos: string) {
  if (digitos.length === 14)
    return digitos.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (digitos.length === 11) return digitos.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return digitos;
}

const simNao = z
  .string()
  .nullish()
  .catch(null)
  .transform((v) => (v ?? "").trim().toUpperCase() === "S");

/** Campos lidos de cada item de `clientes_cadastro` (ListarClientes); extras são ignorados. */
// O Omie nem sempre devolve número como número; texto numérico vale, o resto vira "sem limite".
const numeroOmie = z.union([
  z.number(),
  z
    .string()
    .trim()
    .regex(/^\d+([.,]\d+)?$/)
    .transform((v) => Number(v.replace(",", "."))),
]);
export const clienteCreditoOmieSchema = z.object({
  codigo_cliente_omie: numeroOmie.pipe(z.number().int().positive()),
  razao_social: z.string().nullish().catch(null),
  nome_fantasia: z.string().nullish().catch(null),
  cnpj_cpf: z.string().nullish().catch(null),
  valor_limite_credito: numeroOmie.pipe(z.number().finite().nonnegative()).nullish().catch(null),
  bloquear_faturamento: simNao,
  inativo: simNao,
});
export type ClienteCreditoOmie = z.infer<typeof clienteCreditoOmieSchema>;

export type SituacaoCredito = "bloqueado" | "inativo" | "em_atraso" | "limite_excedido" | "liberado";
export const ROTULO_SITUACAO_CREDITO: Record<SituacaoCredito, string> = {
  bloqueado: "Faturamento bloqueado no Omie",
  inativo: "Cliente inativo no Omie",
  em_atraso: "Títulos em atraso",
  limite_excedido: "Limite de crédito excedido",
  liberado: "Sem pendências",
};

export type TituloCredito = {
  documento: string;
  vencimento: string;
  valor: number;
  diasAtraso: number;
};

export type ResultadoCredito = {
  documento: string;
  nome: string;
  situacao: SituacaoCredito;
  bloqueado: boolean;
  inativo: boolean;
  /** Centavos. `null` quando o Omie não controla limite para o cliente (limite zero). */
  limite: number | null;
  emAberto: number;
  vencido: number;
  aVencer: number;
  /** Limite menos o total em aberto; pode ficar negativo. `null` sem limite cadastrado. */
  disponivel: number | null;
  titulosEmAberto: number;
  titulosVencidos: number;
  maiorAtrasoDias: number;
  /** Títulos em aberto, dos mais atrasados para os que vencem por último. */
  titulos: TituloCredito[];
  titulosOmitidos: number;
  /** Registros que o painel não conseguiu ler; nunca entram nos totais. */
  ignorados: number;
  consultadoEm: string;
};

export const MAX_TITULOS_CREDITO = 50;

export function calcularCredito(
  cliente: ClienteCreditoOmie,
  titulos: Titulo[],
  ignorados: number,
  hoje: string,
  consultadoEm: string,
): ResultadoCredito {
  const abertos = titulos
    .filter((t) => t.cliente === cliente.codigo_cliente_omie && t.situacao === "aberto")
    .map((t) => ({
      documento: t.documento,
      vencimento: t.vencimento,
      valor: t.valor,
      diasAtraso: t.vencimento < hoje ? diasEntre(t.vencimento, hoje) : 0,
    }))
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const desconhecidos = titulos.filter(
    (t) => t.cliente === cliente.codigo_cliente_omie && t.situacao === "desconhecido",
  ).length;
  const vencidos = abertos.filter((t) => t.diasAtraso > 0);
  const total = (lista: TituloCredito[]) => lista.reduce((s, t) => s + t.valor, 0);
  const emAberto = total(abertos);
  const vencido = total(vencidos);
  const limiteCentavos = Math.round((cliente.valor_limite_credito ?? 0) * 100);
  const limite = limiteCentavos > 0 ? limiteCentavos : null;
  const disponivel = limite === null ? null : limite - emAberto;
  const situacao: SituacaoCredito = cliente.bloquear_faturamento
    ? "bloqueado"
    : cliente.inativo
      ? "inativo"
      : vencido > 0
        ? "em_atraso"
        : disponivel !== null && disponivel < 0
          ? "limite_excedido"
          : "liberado";
  return {
    documento: mascararDocumento(apenasDigitos(cliente.cnpj_cpf ?? "")),
    nome:
      textoOmie(cliente.razao_social?.trim() || cliente.nome_fantasia?.trim() || "") ||
      `Cliente ${cliente.codigo_cliente_omie}`,
    situacao,
    bloqueado: cliente.bloquear_faturamento,
    inativo: cliente.inativo,
    limite,
    emAberto,
    vencido,
    aVencer: emAberto - vencido,
    disponivel,
    titulosEmAberto: abertos.length,
    titulosVencidos: vencidos.length,
    maiorAtrasoDias: vencidos.reduce((m, t) => Math.max(m, t.diasAtraso), 0),
    titulos: abertos.slice(0, MAX_TITULOS_CREDITO),
    titulosOmitidos: Math.max(0, abertos.length - MAX_TITULOS_CREDITO),
    ignorados: ignorados + desconhecidos,
    consultadoEm,
  };
}
