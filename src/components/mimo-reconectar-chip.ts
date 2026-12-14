import { createContext, useContext } from "react";

/**
 * Pedido de reconexão feito na aba Chips: a página troca para a aba "Números e conexão" e o cartão
 * Números de disparo começa a reconexão desse chip (vínculo) sem exigir um segundo clique.
 */
export type ReconectarChip = {
  /** Vínculo do chip a reconectar; null quando não há pedido. */
  pedido: string | null;
  pedir: (vinculoId: string) => void;
  /** O cartão já começou a atender o pedido. */
  atendido: () => void;
};
export const ReconectarChipContexto = createContext<ReconectarChip>({
  pedido: null,
  pedir: () => undefined,
  atendido: () => undefined,
});
export const useReconectarChip = () => useContext(ReconectarChipContexto);
