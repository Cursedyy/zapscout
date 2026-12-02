import { queryOptions } from "@tanstack/react-query";
import {
  listarCodigosCampanhaMimo,
  situacaoCampanhasMetaMimo,
} from "./mimo-campanhas-codigos.functions";

export const codigosCampanhaOptions = queryOptions({
  queryKey: ["mimo-codigos-campanha"],
  queryFn: () => listarCodigosCampanhaMimo(),
  staleTime: 60_000,
});

// Situação ao vivo no Meta: não repetir em erro para não gastar o limite de consultas.
export const situacaoCampanhasMetaOptions = queryOptions({
  queryKey: ["mimo-meta-situacao-campanhas"],
  queryFn: () => situacaoCampanhasMetaMimo(),
  staleTime: 5 * 60_000,
  retry: false,
});
