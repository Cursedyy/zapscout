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

/** Chips de disparo já confirmados (ativos ou pausados), do mais antigo para o mais novo. */
export function numerosDisparo(vinculos: VinculoPainel[]) {
  return vinculos
    .filter((v) => v.instancia_id !== null && v.finalidade === "entrada")
    .sort((a, b) => a.confirmado_em.localeCompare(b.confirmado_em));
}

export type ProximoEspaco =
  | { tipo: "usar"; id: string; espaco: EspacoDisparo }
  | { tipo: "criar"; espaco: EspacoDisparo }
  | { tipo: "esgotado" };

/**
 * Onde conectar o próximo chip: primeiro um espaço já criado e sem número ativo; depois, um espaço
 * ainda não criado; por último, um espaço cuja criação foi interrompida ("criacao_incerta"). Um
 * espaço existente sempre passa pela recuperação no servidor (renovarEspacoMimo) antes de ser
 * usado: ela confere o token na UAZAPI e só cria conexão nova quando a antiga não existe mais.
 */
export function proximoEspacoDisparo(
  instancias: InstanciaPainel[],
  vinculos: VinculoPainel[],
): ProximoEspaco {
  const ocupadas = new Set(
    vinculos.filter((v) => v.ativo && v.instancia_id).map((v) => v.instancia_id),
  );
  const livres = (travadas: boolean) =>
    ESPACOS_DISPARO.flatMap((espaco) => {
      const i = instancias.find((x) => x.tipo === espaco);
      return i && (i.status === "criacao_incerta") === travadas && !ocupadas.has(i.id)
        ? [{ tipo: "usar" as const, id: i.id, espaco }]
        : [];
    });
  const pronta = livres(false)[0];
  if (pronta) return pronta;
  const nova = ESPACOS_DISPARO.find((e) => !instancias.some((i) => i.tipo === e));
  if (nova) return { tipo: "criar", espaco: nova };
  return livres(true)[0] ?? { tipo: "esgotado" };
}
