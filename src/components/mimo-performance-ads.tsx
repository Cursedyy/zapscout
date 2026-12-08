import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoAviso, MimoRecolhivel } from "@/components/mimo-ui";
import { MimoMetasIndicadores } from "@/components/mimo-metas-indicadores";
import {
  CAMPOS_METAS_ADS,
  montarPerformanceAds,
  tomCobertura,
  type ColunaAds,
  type LinhaAds,
} from "@/lib/mimo-performance-ads";
import { performanceMetaAdsMimo } from "@/lib/mimo-performance-ads.functions";
import { hojeMimo } from "@/lib/mimo-periodo";

type Formato = "inteiro" | "moeda" | "vezes" | "porcento";
const COLUNAS: { chave: ColunaAds; rotulo: string; formato: Formato }[] = [
  { chave: "alcance", rotulo: "Alcance", formato: "inteiro" },
  { chave: "impressoes", rotulo: "Impressões", formato: "inteiro" },
  { chave: "faturamento", rotulo: "Faturamento", formato: "moeda" },
  { chave: "investimento", rotulo: "Investimento", formato: "moeda" },
  { chave: "capturados", rotulo: "Leads capturado", formato: "inteiro" },
  { chave: "qualificados", rotulo: "Leads qualificado", formato: "inteiro" },
  { chave: "convertidos", rotulo: "Leads convertido", formato: "inteiro" },
  { chave: "cpl", rotulo: "CPL", formato: "moeda" },
  { chave: "cpql", rotulo: "CPQL", formato: "moeda" },
  { chave: "roas", rotulo: "ROAS", formato: "vezes" },
  { chave: "roi", rotulo: "ROI", formato: "porcento" },
  { chave: "txCapturado", rotulo: "Tx capturado", formato: "porcento" },
  { chave: "txQualificado", rotulo: "Tx qualificado", formato: "porcento" },
  { chave: "txConvertido", rotulo: "Tx convertido", formato: "porcento" },
];

const decimais = (v: number, casas: number) =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const porcento = (v: number | null, casas = 2) =>
  v === null ? "—" : `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: casas })}%`;
const formatar = (v: number | null, formato: Formato) =>
  v === null
    ? "—"
    : formato === "inteiro"
      ? v.toLocaleString("pt-BR")
      : formato === "moeda"
        ? `R$ ${decimais(v / 100, 2)}`
        : formato === "vezes"
          ? decimais(v, 2)
          : porcento(v);
const dia = (data: string) => `${data.slice(8)}/${data.slice(5, 7)}`;

const celula = "px-3 py-1.5 text-right tabular-nums whitespace-nowrap";
const th = "px-3 py-2 text-right font-medium whitespace-nowrap";
const primeiraColuna = "sticky left-0 px-3 py-1.5 text-left";
const cartao = "overflow-x-auto rounded-2xl border border-border bg-card";

function Celulas({ linha }: { linha: LinhaAds }) {
  return (
    <>
      {COLUNAS.map((c) => (
        <td key={c.chave} className={celula}>
          {formatar(linha[c.chave], c.formato)}
        </td>
      ))}
    </>
  );
}

/**
 * "MiMo | Performance Meta Ads - Televendas" no formato da planilha modelo (dez/2026): Painel Geral com
 * Meta, Realizado e Cobertura% e a tabela por campanha com TOTAL, acumulados até ontem (D-1).
 */
export function MimoPerformanceAds() {
  const consultar = useServerFn(performanceMetaAdsMimo);
  const qc = useQueryClient();
  const hoje = hojeMimo();
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const q = useQuery({
    queryKey: ["mimo-performance-ads", mes],
    queryFn: () => consultar({ data: { competencia: `${mes}-01` } }),
    retry: false,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const dados = q.data?.permitido ? q.data : null;
  const painel = useMemo(
    () => (dados ? montarPerformanceAds(dados.campanhas ?? [], dados.metas.metas) : null),
    [dados],
  );
  if (q.data && !q.data.permitido) return null;
  const periodo = dados?.periodo ?? null;
  const textoPeriodo = periodo ? `${dia(periodo.inicio)} a ${dia(periodo.fim)}/${periodo.fim.slice(0, 4)}` : null;

  return (
    <section aria-labelledby="performance-ads" className="mx-auto max-w-7xl px-4 pt-6 md:px-8 md:pt-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="performance-ads" className="font-display text-xl">
            MiMo | Performance Meta Ads - Televendas
          </h2>
          <p className="text-sm text-muted-foreground">
            {!dados
              ? "Visão acumulada D-1 (dia anterior)"
              : !textoPeriodo
                ? "Visão acumulada D-1 (dia anterior) · sem dias fechados neste mês"
                : periodo?.fechado
                  ? `Mês fechado · ${textoPeriodo}`
                  : `Visão acumulada D-1 (dia anterior) · ${textoPeriodo}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dados && (
            <MimoMetasIndicadores
              dados={dados.metas}
              campos={CAMPOS_METAS_ADS}
              descricao="Metas do mês inteiro. CPL, CPQL, ROAS, ROI e as taxas são calculados destas metas."
              aoSalvar={() => void qc.invalidateQueries({ queryKey: ["mimo-performance-ads"] })}
            />
          )}
          <label htmlFor="performance-ads-mes" className="sr-only">
            Mês da performance
          </label>
          <Input
            id="performance-ads-mes"
            type="month"
            className="w-auto"
            value={mes}
            max={hoje.slice(0, 7)}
            onChange={(e) => e.target.value && setMes(e.target.value)}
          />
        </div>
      </div>

      {q.isError ? (
        <MimoAviso tom="erro" role="alert">
          {q.error instanceof Error && q.error.message ? q.error.message : "Não foi possível carregar a performance."}{" "}
          <Button variant="link" onClick={() => void q.refetch()}>
            Tentar novamente
          </Button>
        </MimoAviso>
      ) : !dados || !painel ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando performance…
        </p>
      ) : (
        <div className="space-y-3">
          {!periodo ? (
            <MimoAviso>
              Sem dias fechados neste mês: a visão é D-1 e o realizado aparece a partir do dia seguinte ao primeiro
              dia do mês.
            </MimoAviso>
          ) : dados.aviso ? (
            <MimoAviso tom="erro" role="alert">
              {dados.aviso} O realizado fica em branco, não zerado.
            </MimoAviso>
          ) : !painel.campanhas.length ? (
            <MimoAviso tom="atencao" role="alert">
              Nenhuma campanha captada tem dados do Meta Ads neste período. Atualize ou importe o Meta Ads; o
              realizado fica em branco, não zerado.
            </MimoAviso>
          ) : (
            <>
              {!dados.pedidosDisponiveis && (
                <MimoAviso>
                  Faturamento, leads convertidos, ROAS e ROI dependem dos pedidos, que não estão disponíveis para o
                  seu acesso.
                </MimoAviso>
              )}
              {painel.incompletas > 0 && (
                <MimoAviso tom="atencao">
                  {painel.incompletas} campanha(s) sem algum dado do Meta ou sem vínculo com os leads. As colunas
                  afetadas ficam sem total em vez de mostrar uma soma parcial.
                </MimoAviso>
              )}
              {dados.linhasParciais > 0 && (
                <MimoAviso tom="atencao">
                  {dados.linhasParciais} linha(s) do Meta cobrem datas fora do período e ficaram de fora.
                </MimoAviso>
              )}
            </>
          )}

          <div className={cartao}>
            <table className="w-full text-sm">
              <caption className="sr-only">Painel Geral: meta, realizado e cobertura</caption>
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="sticky left-0 bg-muted px-3 py-2 text-left font-medium">
                    Painel Geral
                  </th>
                  {COLUNAS.map((c) => (
                    <th key={c.chave} scope="col" className={th}>
                      {c.rotulo}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-border">
                  <th scope="row" className={cn(primeiraColuna, "bg-card font-normal")}>
                    Meta
                  </th>
                  <Celulas linha={painel.meta} />
                </tr>
                <tr className="border-t border-border font-medium">
                  <th scope="row" className={cn(primeiraColuna, "bg-card font-medium")}>
                    Realizado
                  </th>
                  <Celulas linha={painel.total} />
                </tr>
                <tr className="border-t border-border bg-muted/60">
                  <th scope="row" className={cn(primeiraColuna, "bg-muted font-normal")}>
                    Cobertura%
                  </th>
                  {COLUNAS.map((c) => {
                    const tom = tomCobertura(c.chave, painel.cobertura[c.chave], !!periodo?.fechado);
                    return (
                      <td
                        key={c.chave}
                        className={cn(
                          celula,
                          tom === "bom" && "text-success",
                          tom === "ruim" && "text-destructive",
                        )}
                      >
                        {porcento(painel.cobertura[c.chave], 1)}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>

          {painel.campanhas.length > 0 && textoPeriodo && (
            <div className={cartao}>
              <table className="w-full text-sm">
                <caption className="sr-only">Performance por campanha no período</caption>
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="sticky left-0 bg-muted px-3 py-2 text-left font-medium">
                      Campanha
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Período
                    </th>
                    {COLUNAS.map((c) => (
                      <th key={c.chave} scope="col" className={th}>
                        {c.rotulo}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {painel.campanhas.map((c) => (
                    <tr key={c.identidade} className="border-t border-border">
                      <th scope="row" className={cn(primeiraColuna, "min-w-44 max-w-64 bg-card font-normal")}>
                        {c.campanha}
                      </th>
                      <td className="px-3 py-1.5 tabular-nums whitespace-nowrap text-muted-foreground">
                        {textoPeriodo}
                      </td>
                      <Celulas linha={c} />
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border bg-muted/60 font-medium">
                    <th scope="row" className={cn(primeiraColuna, "bg-muted font-semibold")}>
                      TOTAL
                    </th>
                    <td className="px-3 py-1.5 tabular-nums whitespace-nowrap">{textoPeriodo}</td>
                    <Celulas linha={painel.total} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {painel.campanhas.length > 0 && dados.leadsSemCampanha > 0 && (
            <p className="text-xs text-muted-foreground">
              {dados.leadsSemCampanha.toLocaleString("pt-BR")} lead(s) do período não têm campanha atribuída e ficam
              fora deste painel.
            </p>
          )}

          <MimoRecolhivel titulo="Como cada número é calculado">
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                <strong className="text-foreground">Período:</strong> do dia 1 até ontem (D-1) no mês atual e o mês
                inteiro nos meses fechados, no horário de São Paulo. As metas são do mês inteiro: a cobertura
                compara o acumulado até ontem com a meta do mês.
              </li>
              <li>
                <strong className="text-foreground">Alcance e impressões:</strong> soma das linhas do Meta Ads no
                período. O alcance é somado por dia e por anúncio, então a mesma pessoa pode ser contada mais de
                uma vez.
              </li>
              <li>
                <strong className="text-foreground">Investimento:</strong> gasto das campanhas captadas (as mesmas
                do Retorno por campanha). <strong className="text-foreground">Faturamento:</strong> pedidos
                faturados, enviados ou entregues dos leads atribuídos à campanha.
              </li>
              <li>
                <strong className="text-foreground">Leads capturado:</strong> leads do CRM que entraram no período
                e chegaram pelo anúncio da campanha (ID do anúncio no contato do WhatsApp).{" "}
                <strong className="text-foreground">Qualificado:</strong> os que estão marcados como qualificados.{" "}
                <strong className="text-foreground">Convertido:</strong> os que têm ao menos um pedido confirmado
                no período; o retorno por campanha não tem um campo próprio de convertido, por isso vale o lead
                com pedido atribuído.
              </li>
              <li>
                CPL = investimento ÷ capturados · CPQL = investimento ÷ qualificados · ROAS = faturamento ÷
                investimento · ROI = (faturamento − investimento) ÷ investimento.
              </li>
              <li>
                Tx capturado = capturados ÷ alcance · Tx qualificado = qualificados ÷ capturados · Tx convertido =
                convertidos ÷ capturados.
              </li>
              <li>
                <strong className="text-foreground">Cobertura%</strong> = realizado ÷ meta; sem meta, fica "—". As
                metas de CPL, CPQL, ROAS, ROI e das taxas são calculadas das metas digitadas. Em CPL e CPQL, quanto
                menor, melhor: a cobertura aparece sem cor, como a do investimento. Nos volumes, o vermelho só
                aparece com o mês fechado.
              </li>
              <li>
                Divisão por zero e dado indisponível ficam "—". No TOTAL, as razões são recalculadas dos totais,
                nunca somadas.
              </li>
            </ul>
          </MimoRecolhivel>
        </div>
      )}
    </section>
  );
}
