import { queryOptions } from "@tanstack/react-query";
import { funilPeriodosMimo } from "./mimo-sales-performance.functions";
import { consultarVendasMensais } from "./mimo-vendas-mensais.functions";

/** As duas leituras que abrem o Tele-venda da gestão, com as mesmas chaves na tela e no adiantamento. */
export const funilTelevendaOptions = queryOptions({
  queryKey: ["mimo-sales-performance"],
  queryFn: () => funilPeriodosMimo(),
  staleTime: 60_000,
  retry: false,
});
/** `competencia` vazia = mês mais recente; o servidor abre sozinho o mês corrente no dia 1º. */
export const vendasMensaisOptions = (usuario: string | undefined, competencia = "") =>
  queryOptions({
    queryKey: ["mimo-vendas-mensais", usuario, competencia],
    queryFn: () => consultarVendasMensais({ data: competencia ? { competencia } : {} }),
    staleTime: 60_000,
  });
