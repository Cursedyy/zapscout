/**
 * Números de disparo da prospecção em massa: chips conectados como conexão comercial adicional
 * (instância própria na UAZAPI) com finalidade "entrada". Nunca o número do agente (conexão
 * principal) nem o número pessoal de vendedor (finalidade "fechamento").
 */
export const ESPACOS_DISPARO = ["comercial_1", "comercial_2", "comercial_3"] as const;
export type EspacoDisparo = (typeof ESPACOS_DISPARO)[number];

export type InstanciaPainel = {
  id: string;
  nome: string | null;
  tipo: string;
  status: string | null;
};
export type VinculoPainel = {
  id: string;
  instancia_id: string | null;
  numero_comercial: string;
  finalidade: string | null;
  ativo: boolean;
  confirmado_em: string;
};

const ehEspaco = (tipo: string): tipo is EspacoDisparo =>
  (ESPACOS_DISPARO as readonly string[]).includes(tipo);

/** Chips de disparo já confirmados (ativos ou pausados), do mais antigo para o mais novo. */
export function numerosDisparo(vinculos: VinculoPainel[]) {
  return vinculos
    .filter((v) => v.instancia_id !== null && v.finalidade === "entrada")
    .sort((a, b) => a.confirmado_em.localeCompare(b.confirmado_em));
}

export type ProximoEspaco =
  | { tipo: "usar"; id: string; espaco: EspacoDisparo }
  | { tipo: "criar"; espaco: EspacoDisparo }
  | { tipo: "esgotado"; travados: number };

/**
 * Onde conectar o próximo chip: primeiro um espaço já criado e sem número ativo; senão, um espaço
 * ainda não criado. Espaço com criação interrompida ("criacao_incerta") nunca é reaproveitado
 * nem recriado automaticamente: o servidor recusa, para não deixar conexão órfã na UAZAPI.
 */
export function proximoEspacoDisparo(
  instancias: InstanciaPainel[],
  vinculos: VinculoPainel[],
): ProximoEspaco {
  const ocupadas = new Set(
    vinculos.filter((v) => v.ativo && v.instancia_id).map((v) => v.instancia_id),
  );
  for (const espaco of ESPACOS_DISPARO) {
    const i = instancias.find((x) => x.tipo === espaco);
    if (i && i.status !== "criacao_incerta" && !ocupadas.has(i.id))
      return { tipo: "usar", id: i.id, espaco };
  }
  const livre = ESPACOS_DISPARO.find((e) => !instancias.some((i) => i.tipo === e));
  if (livre) return { tipo: "criar", espaco: livre };
  return {
    tipo: "esgotado",
    travados: instancias.filter((i) => ehEspaco(i.tipo) && i.status === "criacao_incerta").length,
  };
}
