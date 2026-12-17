import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { salesPerformanceMimo } from "@/lib/mimo-sales-performance.functions";
import {
  CAMPOS_METAS_FUNIL,
  contarDias,
  DIAS_HISTORICO,
  linhasDoFunil,
  metasDasTaxas,
  statusDaTaxa,
  PERIODOS,
  taxasDoFunil,
  type LinhaFunil,
  type PeriodoFunil,
  type StatusFunil,
} from "@/lib/mimo-sales-performance";
import { CAMPOS_METAS_TELEVENDAS } from "@/lib/mimo-metas-indicadores";
import { cn } from "@/lib/utils";
import { MimoMetasIndicadores } from "./mimo-metas-indicadores";
import { MimoWhatsappParado } from "./mimo-whatsapp-parado";
import { MimoAviso, MimoRecolhivel, MimoSelo, mimoCartao, type MimoTom } from "./mimo-ui";

const num = (v: number | null, casas = 0) =>
  v === null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: casas });
const pct = (v: number | null) =>
  v === null ? "—" : v.toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const brl = (centavos: number | null) =>
  centavos === null
    ? "—"
    : (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dia = (d: string) => d.slice(5).split("-").reverse().join("/");

const CAMPOS = [...CAMPOS_METAS_FUNIL, ...CAMPOS_METAS_TELEVENDAS];
const STATUS: Record<Exclude<StatusFunil, null>, { rotulo: string; tom: MimoTom }> = {
  ok: { rotulo: "OK", tom: "ativo" },
  atencao: { rotulo: "Atenção", tom: "atencao" },
  critico: { rotulo: "Crítico", tom: "erro" },
};

function Linha({ l, etapa }: { l: LinhaFunil; etapa: boolean }) {
  const td = "px-3 py-2.5 text-right tabular-nums whitespace-nowrap";
  return (
    <tr className="border-t border-border">
      <th scope="row" className="px-4 py-2.5 text-left font-medium">
        {etapa && (
          <span className="block text-xs font-normal text-muted-foreground">{l.etapa}</span>
        )}
        {l.rotulo}
      </th>
      <td className={cn(td, "text-muted-foreground")}>
        {l.historicoDia === null ? "—" : `${num(l.historicoDia, 1)}/dia`}
      </td>
      <td className={td}>{num(l.metaPeriodo)}</td>
      <td className={td}>
        <span className="font-display text-lg">{num(l.realizado)}</span>
        {l.realizadoDia !== null && (
          <span className="block text-xs text-muted-foreground">{num(l.realizadoDia, 1)}/dia</span>
        )}
      </td>
      <td className={td}>{pct(l.atingimento)}</td>
      <td className="px-4 py-2.5 text-right">
        {l.status ? (
          <MimoSelo tom={STATUS[l.status].tom}>{STATUS[l.status].rotulo}</MimoSelo>
        ) : (
          <span className="text-xs text-muted-foreground">{l.meta ? "Sem meta" : "—"}</span>
        )}
      </td>
    </tr>
  );
}

/** O funil do Tele-venda para a matinal: histórico, meta, realizado, atingimento e status por indicador. */
export function MimoSalesPerformance() {
  const consultar = useServerFn(salesPerformanceMimo);
  const qc = useQueryClient();
  const [periodo, setPeriodo] = useState<PeriodoFunil>("ontem");
  const q = useQuery({
    queryKey: ["mimo-sales-performance", periodo],
    queryFn: () => consultar({ data: { periodo } }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  });
  if (q.data && !q.data.permitido) return null;
  const d = q.data?.permitido ? q.data : null;
  const linhas = d ? linhasDoFunil(d.atual, d.historico, d.metas.metas, d.periodo) : [];
  const taxas = d ? taxasDoFunil(d.atual) : null;
  const antes = d ? taxasDoFunil(d.historico) : null;
  const metaTaxa = d ? metasDasTaxas(d.metas.metas) : null;
  const dias = d ? contarDias(d.periodo) : null;

  return (
    <section aria-labelledby="funil-tv" className="mx-auto max-w-7xl space-y-3 px-4 pt-6 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="funil-tv" className="font-display text-xl">
            Funil de vendas
          </h2>
          <p className="text-sm text-muted-foreground">
            {d && dias
              ? `${d.periodo.inicio === d.periodo.fim ? dia(d.periodo.inicio) : `${dia(d.periodo.inicio)} a ${dia(d.periodo.fim)}`} · ${dias.uteis} ${dias.uteis === 1 ? "dia útil" : "dias úteis"}`
              : "O que a operação fez em cada etapa."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Período do funil" className="flex flex-wrap gap-1">
            {(Object.keys(PERIODOS) as PeriodoFunil[]).map((p) => (
              <Button
                key={p}
                type="button"
                size="sm"
                variant={periodo === p ? "default" : "outline"}
                aria-pressed={periodo === p}
                onClick={() => setPeriodo(p)}
              >
                {PERIODOS[p]}
              </Button>
            ))}
          </div>
          {d && (
            <MimoMetasIndicadores
              dados={d.metas}
              campos={CAMPOS}
              descricao="Meta por dia de cada indicador; o painel multiplica pelos dias do período. As taxas são em %."
              aoSalvar={() => {
                void qc.invalidateQueries({ queryKey: ["mimo-sales-performance"] });
                void qc.invalidateQueries({ queryKey: ["mimo-indicadores-tv"] });
              }}
            />
          )}
        </div>
      </div>

      {d && <MimoWhatsappParado />}

      {q.isError ? (
        <MimoAviso tom="erro" role="alert">
          {q.error instanceof Error && q.error.message
            ? q.error.message
            : "Não foi possível carregar o funil."}{" "}
          <Button variant="link" onClick={() => void q.refetch()}>
            Tentar novamente
          </Button>
        </MimoAviso>
      ) : !d || !taxas || !antes || !metaTaxa ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando funil…
        </p>
      ) : (
        <div
          className={cn("space-y-3", q.isPlaceholderData && "opacity-60")}
          aria-busy={q.isPlaceholderData}
        >
          <div className={cn(mimoCartao, "overflow-x-auto p-0")}>
            <table className="w-full text-sm">
              <caption className="sr-only">Indicadores do funil em {PERIODOS[periodo]}</caption>
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2 text-left font-medium">
                    Indicador
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Histórico
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Meta
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Realizado
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Atingimento
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l, i) => (
                  <Linha key={l.chave} l={l} etapa={linhas[i - 1]?.etapa !== l.etapa} />
                ))}
              </tbody>
            </table>
          </div>
          {d.atual.contatos === null && (
            <MimoAviso tom="atencao">
              Não foi possível apurar os contatos da equipe agora.
            </MimoAviso>
          )}
          <dl className={cn(mimoCartao, "grid grid-cols-2 gap-4 sm:grid-cols-4")}>
            {[
              ["Taxa de resposta", pct(taxas.resposta), `antes: ${pct(antes.resposta)}`],
              [
                "Taxa de qualificação",
                pct(taxas.qualificacao),
                `meta: ${pct(metaTaxa.qualificacao)} · antes: ${pct(antes.qualificacao)}`,
                statusDaTaxa(taxas.qualificacao, metaTaxa.qualificacao),
              ],
              [
                "Conversão dos qualificados",
                pct(taxas.fechamento),
                `antes: ${pct(antes.fechamento)}`,
              ],
              [
                "Taxa de conversão",
                pct(taxas.conversao),
                `meta: ${pct(metaTaxa.conversao)} · antes: ${pct(antes.conversao)}`,
                statusDaTaxa(taxas.conversao, metaTaxa.conversao),
              ],
              ["Ticket médio", brl(taxas.ticket), `antes: ${brl(antes.ticket)}`],
              [
                "Ciclo de venda",
                d.atual.cicloDias === null ? "—" : `${num(d.atual.cicloDias, 1)} dias`,
                `antes: ${d.historico.cicloDias === null ? "—" : `${num(d.historico.cicloDias, 1)} dias`}`,
              ],
              [
                "Em negociação agora",
                brl(d.negociacao.valor),
                `${num(d.negociacao.quantidade)} ${d.negociacao.quantidade === 1 ? "pedido aberto" : "pedidos abertos"}`,
              ],
            ].map(([rotulo, valor, nota, status]: (string | StatusFunil)[]) => (
              <div key={rotulo}>
                <dt className="text-xs text-muted-foreground">{rotulo}</dt>
                <dd className="flex items-center gap-2 font-display text-lg tabular-nums">
                  {valor}
                  {status && (
                    <MimoSelo tom={STATUS[status as Exclude<StatusFunil, null>].tom}>
                      {STATUS[status as Exclude<StatusFunil, null>].rotulo}
                    </MimoSelo>
                  )}
                </dd>
                <dd className="text-xs text-muted-foreground">{nota}</dd>
              </div>
            ))}
          </dl>
          <MimoRecolhivel titulo="Como cada número é contado">
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                Cada evento conta no dia em que aconteceu. Histórico e “antes” são os{" "}
                {DIAS_HISTORICO} dias anteriores ao período. Quando o período tem mais de um dia, o
                Realizado mostra o total e a média por dia, para comparar com o Histórico.
              </li>
              <li>
                <strong className="text-foreground">Contatos da equipe:</strong> leads que receberam
                mensagem de uma pessoa pelos números ligados ao painel ou que a equipe marcou como
                atendidos no aviso do WhatsApp. Cada lead conta uma vez; mensagens do agente não
                contam. Taxa de resposta: só as conversas dos números ligados ao painel.
              </li>
              <li>
                <strong className="text-foreground">Qualificados:</strong> leads que o agente
                pré-qualificou e entregou à equipe, mais os marcados como qualificados na ficha.
                Cada lead conta uma vez; os rejeitados pela equipe e os não qualificados saem.
              </li>
              <li>
                <strong className="text-foreground">Visitas online:</strong> agendadas pelo botão
                “Agendar visita online” na ficha do lead; realizada quando a visita é marcada assim.
              </li>
              <li>
                <strong className="text-foreground">Propostas:</strong> pedidos montados no
                Tira-pedido, em qualquer status, sem amostras.
              </li>
              <li>
                <strong className="text-foreground">Convertidos:</strong> primeira compra do lead
                confirmada no Tira-pedido, sem amostras.{" "}
                <strong className="text-foreground">Recompras:</strong> pedidos confirmados de quem
                já tinha comprado.
              </li>
              <li>
                <strong className="text-foreground">Ticket médio:</strong> total dos pedidos
                confirmados, sem o frete cobrado do cliente, dividido pela quantidade.{" "}
                <strong className="text-foreground">Ciclo:</strong> dias entre a entrada do lead e a
                primeira compra.
              </li>
              <li>
                <strong className="text-foreground">Metas das taxas:</strong> qualificação
                (qualificados ÷ leads) e conversão (convertidos ÷ leads) seguem a meta do botão
                Metas; em branco, 30% e 10%.
              </li>
              <li>
                <strong className="text-foreground">Status:</strong> OK a partir de 100% da meta,
                atenção de 80% a 99%, crítico abaixo de 80%.
              </li>
            </ul>
          </MimoRecolhivel>
        </div>
      )}
    </section>
  );
}
