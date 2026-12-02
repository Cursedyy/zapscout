/** Situação de veiculação de uma campanha no Meta. Módulo puro, compartilhado por UI e servidor. */
export type SituacaoCampanhaMeta =
  | "ativa"
  | "sem_anuncio_ativo"
  | "concluida"
  | "desativada"
  | "arquivada"
  | "excluida"
  | "em_analise"
  | "com_problemas"
  | "desconhecida";

export const SITUACOES_META: Record<
  SituacaoCampanhaMeta | "nao_encontrada",
  { rotulo: string; tom: "ativo" | "atencao" | "erro" | "neutro" }
> = {
  ativa: { rotulo: "Ativa no Meta", tom: "ativo" },
  sem_anuncio_ativo: { rotulo: "Sem anúncio ativo", tom: "atencao" },
  concluida: { rotulo: "Concluída", tom: "neutro" },
  desativada: { rotulo: "Desativada", tom: "neutro" },
  arquivada: { rotulo: "Arquivada", tom: "neutro" },
  excluida: { rotulo: "Excluída", tom: "neutro" },
  em_analise: { rotulo: "Em análise", tom: "atencao" },
  com_problemas: { rotulo: "Com problemas", tom: "erro" },
  desconhecida: { rotulo: "Situação desconhecida", tom: "atencao" },
  nao_encontrada: { rotulo: "Não encontrada na conta", tom: "erro" },
};

export type CampanhaMetaStatus = { id: string; nome: string; situacao: SituacaoCampanhaMeta };

/** Resume as campanhas vinculadas a um código: quantas estão de fato veiculando. */
export function resumoCodigoMeta(ids: string[], campanhas: Map<string, CampanhaMetaStatus>) {
  const ativas = ids.filter((id) => campanhas.get(id)?.situacao === "ativa").length;
  return { ativas, total: ids.length };
}

/** Campanhas ativas no Meta que nenhum código cobre: o investimento delas fica "Não atribuído". */
export function ativasSemCodigo(campanhas: CampanhaMetaStatus[], vinculadas: Set<string>) {
  return campanhas.filter((c) => c.situacao === "ativa" && !vinculadas.has(c.id));
}
