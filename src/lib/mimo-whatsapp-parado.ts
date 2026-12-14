import { diaLocal } from "./mimo-dashboard";
import { contarDias } from "./mimo-sales-performance";

/** Ao vivo no provedor: conectado, caído (ou com outro número) ou sem resposta agora. */
export type ConexaoVendedor = "conectado" | "desconectado" | "indisponivel";
export type WhatsappVendedor = {
  nome: string;
  /** Últimos 4 dígitos. */
  final: string;
  conexao: ConexaoVendedor;
  /** Última mensagem registrada; null = nenhuma desde que o número foi confirmado. */
  ultimaMensagem: string | null;
  confirmadoEm: string;
};
export type WhatsappParado = WhatsappVendedor & { situacao: "caiu" | "silencio" };

const DIAS_SILENCIO = 2;
const somarDia = (data: string, n: number) =>
  new Date(Date.parse(data) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Números de vendedor que pararam de registrar conversas: a conexão caiu, ou passaram dois dias úteis inteiros
 * sem nenhuma mensagem. Hoje não conta, porque o dia ainda não acabou.
 */
export function whatsappsParados(numeros: WhatsappVendedor[], hoje: string): WhatsappParado[] {
  return numeros.flatMap((n): WhatsappParado[] => {
    if (n.conexao === "desconectado") return [{ ...n, situacao: "caiu" }];
    const { uteis } = contarDias({
      inicio: somarDia(diaLocal(n.ultimaMensagem ?? n.confirmadoEm), 1),
      fim: somarDia(hoje, -1),
    });
    return uteis >= DIAS_SILENCIO ? [{ ...n, situacao: "silencio" }] : [];
  });
}
