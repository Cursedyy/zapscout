import { useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { MimoAviso, MimoRecolhivel, MimoSelo, mimoCartao, type MimoTom } from "@/components/mimo-ui";
import { MimoMetasIndicadores } from "@/components/mimo-metas-indicadores";
import {
  ATALHOS_ADS,
  CAMPOS_METAS_ADS,
  fatorProjecao,
  fracaoDoMes,
  linhasFunilAds,
  montarPerformanceAds,
  statusAds,
  type AtalhoAds,
  type ColunaAds,
  type LinhaAds,
} from "@/lib/mimo-performance-ads";
import { performanceMetaAdsMimo } from "@/lib/mimo-performance-ads.functions";
import { hojeMimo } from "@/lib/mimo-periodo";
import { contarDias, DIAS_HISTORICO, PERIODOS, type StatusFunil } from "@/lib/mimo-sales-performance";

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
      ? v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })
      : formato === "moeda"
        ? `R$ ${decimais(v / 100, 2)}`
        : formato === "vezes"
          ? decimais(v, 2)
          : porcento(v);
const dia = (data: string) => `${data.slice(8)}/${data.slice(5, 7)}`;
const dividir = (n: number | null, d: number | null) => (n === null || !d ? null : n / d);

const STATUS: Record<Exclude<StatusFunil, null>, { rotulo: string; tom: MimoTom; barra: string }> = {
  ok: { rotulo: "OK", tom: "ativo", barra: "bg-success" },
  atencao: { rotulo: "Atenção", tom: "atencao", barra: "bg-[var(--warning)]" },
  critico: { rotulo: "Crítico", tom: "erro", barra: "bg-destructive" },
};
const Selo = ({ status }: { status: StatusFunil }) =>
  status && <MimoSelo tom={STATUS[status].tom}>{STATUS[status].rotulo}</MimoSelo>;

/** Barra de 0 a 1; `marca` é a posição do traço da meta. Só reforça o número ao lado. */
function Barra({ fracao, cor, marca }: { fracao: number | null; cor: string; marca?: number }) {
  return (
    <div aria-hidden="true" className="relative h-2 rounded bg-muted">
      <div
        className={cn("h-full rounded", cor)}
        style={{ width: `${Math.max(0, Math.min(fracao ?? 0, 1)) * 100}%` }}
      />
      {marca !== undefined && (
        <div className="absolute -top-1 h-4 w-0.5 bg-foreground" style={{ left: `${marca * 100}%` }} />
      )}
    </div>
  );
}

/** Placar: os oito números da matinal. `volume`: mostra média por dia e projeção do mês. */
const PLACAR: { chave: ColunaAds; rotulo: string; formato: Formato; volume?: true; nota?: string }[] = [
  { chave: "investimento", rotulo: "Investimento", formato: "moeda", volume: true },
  { chave: "capturados", rotulo: "Leads capturados", formato: "inteiro", volume: true },
  { chave: "cpl", rotulo: "CPL", formato: "moeda", nota: "Quanto menor, melhor" },
  { chave: "roas", rotulo: "ROAS", formato: "vezes", nota: "Retorno por R$ 1 investido" },
  { chave: "qualificados", rotulo: "Leads qualificados", formato: "inteiro", volume: true },
  { chave: "cpql", rotulo: "CPQL", formato: "moeda", nota: "Quanto menor, melhor" },
  { chave: "convertidos", rotulo: "Leads convertidos", formato: "inteiro", volume: true },
  { chave: "faturamento", rotulo: "Faturamento", formato: "moeda", volume: true },
];
/** O que o placar não mostra fica nos detalhes. */
const TAXAS: { chave: ColunaAds; rotulo: string; formato: Formato }[] = [
  { chave: "roi", rotulo: "ROI", formato: "porcento" },
  { chave: "txCapturado", rotulo: "Tx capturado", formato: "porcento" },
  { chave: "txQualificado", rotulo: "Tx qualificado", formato: "porcento" },
  { chave: "txConvertido", rotulo: "Tx convertido", formato: "porcento" },
];
const ETAPAS = [
  { chave: "capturados", rotulo: "Capturados" },
  { chave: "qualificados", rotulo: "Qualificados" },
  { chave: "convertidos", rotulo: "Convertidos" },
] as const;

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

/** Funil de uma campanha (ou do total) em três barras na mesma escala, com investimento, CPL e ROAS. */
function FunilCampanha({ linha, escala, cor }: { linha: LinhaAds; escala: number | null; cor: string }) {
  return (
    <>
      <div className="space-y-2">
        {ETAPAS.map((e) => (
          <div key={e.chave} className="grid grid-cols-[5.5rem_minmax(0,1fr)_3.5rem] items-center gap-2.5 text-sm">
            <span className="text-muted-foreground">{e.rotulo}</span>
            <Barra fracao={dividir(linha[e.chave], escala)} cor={cor} />
            <span className="text-right font-medium tabular-nums">{formatar(linha[e.chave], "inteiro")}</span>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {porcento(linha.txQualificado, 1)} qualificam ·{" "}
        {porcento(dividir(linha.convertidos, linha.qualificados), 1)} dos qualificados compram
      </p>
      <dl className="grid grid-cols-3 gap-2 border-t border-border pt-3">
        {(["investimento", "cpl", "roas"] as const).map((c) => (
          <div key={c}>
            <dt className="text-xs text-muted-foreground">
              {c === "investimento" ? "Investimento" : c.toUpperCase()}
            </dt>
            <dd className="font-display tabular-nums">{formatar(linha[c], c === "roas" ? "vezes" : "moeda")}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/**
 * Tráfego pago em uma tela (escolha do líder em 21/12/2026): placar dos números principais, um funil por
 * campanha, com as campanhas marcáveis, e os detalhes recolhidos.
 */
export function MimoPerformanceAds() {
  const consultar = useServerFn(performanceMetaAdsMimo);
  const qc = useQueryClient();
  const hoje = hojeMimo();
  /** Um atalho do Tele-venda ou um mês "AAAA-MM". */
  const [escolha, setEscolha] = useState<string>("ontem");
  /** Campanhas desmarcadas (identidade): ficam fora do placar, dos totais e do histórico. */
  const [fora, setFora] = useState<string[]>([]);
  const mes = escolha.includes("-") ? escolha : "";
  const q = useQuery({
    queryKey: ["mimo-performance-ads", escolha],
    queryFn: () =>
      consultar({ data: mes ? { competencia: `${mes}-01` } : { periodo: escolha as AtalhoAds } }),
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const dados = q.data?.permitido ? q.data : null;
  const calculo = useMemo(() => {
    if (!dados) return null;
    const todas = dados.campanhas ?? [];
    const marcadas = todas.filter((c) => !fora.includes(c.identidade));
    const filtrado = marcadas.length < todas.length;
    const ids = new Set(marcadas.map((c) => c.identidade));
    return {
      // Todas as campanhas, para os cartões: a escala das barras não muda ao desmarcar.
      todas: montarPerformanceAds(todas, {}).campanhas,
      painel: montarPerformanceAds(marcadas, dados.metas.metas, dados.periodo ? fracaoDoMes(dados.periodo) : 1),
      // Com campanhas desmarcadas, o "antes" é o das mesmas campanhas.
      antes: dados.historico
        ? montarPerformanceAds(
            dados.historico.filter((c) => !filtrado || ids.has(c.identidade)),
            {},
          ).total
        : null,
      filtrado,
    };
  }, [dados, fora]);
  if (q.data && !q.data.permitido) return null;
  const periodo = dados?.periodo ?? null;
  const painel = calculo?.painel ?? null;
  const historico = calculo?.antes ?? null;
  const linhas = painel ? linhasFunilAds(painel, historico, periodo) : [];
  const dias = periodo ? contarDias(periodo).corridos : 0;
  const projecao = fatorProjecao(periodo);
  const textoPeriodo = !periodo
    ? null
    : periodo.inicio === periodo.fim
      ? `${dia(periodo.fim)}/${periodo.fim.slice(0, 4)}`
      : `${dia(periodo.inicio)} a ${dia(periodo.fim)}/${periodo.fim.slice(0, 4)}`;
  const td = "px-3 py-2.5 text-right tabular-nums whitespace-nowrap";
  const maior = Math.max(0, ...(calculo?.todas ?? []).map((c) => c.capturados ?? 0)) || null;

  return (
    <section aria-labelledby="performance-ads" className="mx-auto max-w-7xl px-4 pt-6 md:px-8 md:pt-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="performance-ads" className="font-display text-xl">
            Funil do tráfego pago
          </h2>
          <p className="text-sm text-muted-foreground">
            {!dados
              ? "O que os anúncios trouxeram em cada etapa, até ontem (D-1)."
              : !textoPeriodo
                ? "Sem dias fechados neste mês"
                : periodo?.fechado
                  ? `Mês fechado · ${textoPeriodo}`
                  : `${textoPeriodo} · ${dias} ${dias === 1 ? "dia" : "dias"} · até ontem (D-1)`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Período do funil" className="flex flex-wrap gap-1">
            {ATALHOS_ADS.map((p) => (
              <Button
                key={p}
                type="button"
                size="sm"
                variant={escolha === p ? "default" : "outline"}
                aria-pressed={escolha === p}
                onClick={() => setEscolha(p)}
              >
                {PERIODOS[p]}
              </Button>
            ))}
          </div>
          <label htmlFor="performance-ads-mes" className="sr-only">
            Escolher um mês
          </label>
          <Input
            id="performance-ads-mes"
            type="month"
            className="w-auto"
            value={mes}
            max={hoje.slice(0, 7)}
            onChange={(e) => e.target.value && setEscolha(e.target.value)}
          />
          {dados && (
            <MimoMetasIndicadores
              dados={dados.metas}
              campos={CAMPOS_METAS_ADS}
              descricao="Metas do mês inteiro: em períodos menores o painel usa a parte proporcional aos dias. CPL, CPQL, ROAS, ROI e as taxas são calculados destas metas."
              aoSalvar={() => void qc.invalidateQueries({ queryKey: ["mimo-performance-ads"] })}
            />
          )}
        </div>
      </div>

      {q.isError ? (
        <MimoAviso tom="erro" role="alert">
          {q.error instanceof Error && q.error.message ? q.error.message : "Não foi possível carregar a performance."}{" "}
          <Button variant="link" onClick={() => void q.refetch()}>
            Tentar novamente
          </Button>
        </MimoAviso>
      ) : !dados || !calculo || !painel ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando performance…
        </p>
      ) : (
        <div className={cn("space-y-3", q.isPlaceholderData && "opacity-60")} aria-busy={q.isPlaceholderData}>
          {!periodo ? (
            <MimoAviso>
              Sem dias fechados neste mês: a visão é D-1 e o realizado aparece a partir do dia seguinte ao primeiro
              dia do mês.
            </MimoAviso>
          ) : dados.aviso ? (
            <MimoAviso tom="erro" role="alert">
              {dados.aviso} O realizado fica em branco, não zerado.
            </MimoAviso>
          ) : !calculo.todas.length ? (
            <MimoAviso tom="atencao" role="alert">
              Nenhuma campanha captada tem dados do Meta Ads neste período. Atualize ou importe o Meta Ads; o
              realizado fica em branco, não zerado.
            </MimoAviso>
          ) : (
            <>
              {calculo.filtrado && (
                <MimoAviso>
                  Mostrando {painel.campanhas.length} de {calculo.todas.length} campanhas. As metas continuam
                  sendo as de todas as campanhas.{" "}
                  <Button variant="link" className="h-auto p-0" onClick={() => setFora([])}>
                    Marcar todas
                  </Button>
                </MimoAviso>
              )}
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

          <dl aria-label="Placar do período" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {PLACAR.map((p) => {
              const valor = painel.total[p.chave];
              const meta = painel.meta[p.chave];
              const atingimento = painel.cobertura[p.chave];
              const status = statusAds(p.chave, atingimento);
              const antes = historico?.[p.chave] ?? null;
              const metaMes = (dados.metas.metas as Record<string, number | null | undefined>)[`ads_${p.chave}`];
              return (
                <div key={p.chave} className={cn(mimoCartao, "flex flex-col gap-2.5")}>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-sm text-muted-foreground">{p.rotulo}</dt>
                    <Selo status={status} />
                  </div>
                  <dd className="font-display text-3xl tabular-nums">{formatar(valor, p.formato)}</dd>
                  {atingimento !== null && (
                    // A barra vai até 125% da meta; o traço marca os 100%.
                    <Barra
                      fracao={atingimento / 1.25}
                      cor={status ? STATUS[status].barra : "bg-muted-foreground"}
                      marca={0.8}
                    />
                  )}
                  <dd className="text-xs text-muted-foreground">
                    {meta === null
                      ? "Sem meta"
                      : `meta ${formatar(meta, p.formato)} · ${porcento(atingimento, 1)} da meta`}
                  </dd>
                  <dd className="mt-auto space-y-0.5 border-t border-border pt-2.5 text-xs text-muted-foreground">
                    {p.volume ? (
                      <>
                        <span className="block">
                          {valor !== null && dias > 1 && `${formatar(valor / dias, p.formato)}/dia · `}antes{" "}
                          {antes === null ? "—" : `${formatar(antes / DIAS_HISTORICO, p.formato)}/dia`}
                        </span>
                        {projecao !== null && valor !== null && (
                          <span className="block">
                            Projeção do mês: {formatar(Math.round(valor * projecao), p.formato)}
                            {typeof metaMes === "number" && ` de ${formatar(metaMes, p.formato)}`}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="block">antes {formatar(antes, p.formato)}</span>
                        <span className="block">{p.nota}</span>
                      </>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>

          {calculo.todas.length > 0 && (
            <>
              <div className="pt-3">
                <h3 className="font-display text-lg">Funil por campanha</h3>
                <p className="text-sm text-muted-foreground">
                  Barras na mesma escala. Desmarque uma campanha para tirá-la do placar e do total.
                </p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {calculo.todas.map((c) => {
                  const marcada = !fora.includes(c.identidade);
                  return (
                    <li key={c.identidade} className={cn(mimoCartao, "space-y-3", !marcada && "opacity-60")}>
                      <label className="flex cursor-pointer items-center gap-2.5 font-medium">
                        <Checkbox
                          checked={marcada}
                          onCheckedChange={() =>
                            setFora((f) =>
                              marcada ? [...f, c.identidade] : f.filter((i) => i !== c.identidade),
                            )
                          }
                        />
                        <span className="min-w-0 break-words">{c.campanha}</span>
                      </label>
                      <FunilCampanha linha={c} escala={maior} cor="bg-primary" />
                    </li>
                  );
                })}
                <li className={cn(mimoCartao, "space-y-3 bg-muted")}>
                  <p className="font-medium">
                    {calculo.filtrado ? `Campanhas marcadas (${painel.campanhas.length})` : "Todas as campanhas"}
                  </p>
                  <FunilCampanha linha={painel.total} escala={painel.total.capturados} cor="bg-foreground" />
                </li>
              </ul>
            </>
          )}

          <MimoRecolhivel titulo="Detalhes do funil e das campanhas">
            <div className={cn(mimoCartao, "overflow-x-auto p-0")}>
              <table className="w-full text-sm">
                <caption className="sr-only">Funil do tráfego pago: histórico, meta, realizado e atingimento</caption>
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2 text-left font-medium">
                      Indicador
                    </th>
                    {["Histórico", "Meta", "Realizado", "Atingimento"].map((c) => (
                      <th key={c} scope="col" className={th}>
                        {c}
                      </th>
                    ))}
                    <th scope="col" className="px-4 py-2 text-right font-medium">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l) => (
                    <tr key={l.chave} className="border-t border-border">
                      <th scope="row" className="px-4 py-2.5 text-left font-medium">
                        {l.rotulo}
                      </th>
                      <td className={cn(td, "text-muted-foreground")}>
                        {l.historicoDia === null ? "—" : `${formatar(l.historicoDia, "inteiro")}/dia`}
                      </td>
                      <td className={td}>{formatar(l.metaPeriodo, "inteiro")}</td>
                      <td className={td}>
                        <span className="font-display text-lg">{formatar(l.realizado, "inteiro")}</span>
                        {l.realizadoDia !== null && (
                          <span className="block text-xs text-muted-foreground">
                            {formatar(l.realizadoDia, "inteiro")}/dia
                          </span>
                        )}
                      </td>
                      <td className={td}>{porcento(l.atingimento, 1)}</td>
                      <td className="px-4 py-2.5 text-right">
                        {l.status ? (
                          <Selo status={l.status} />
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {l.metaPeriodo === null ? "Sem meta" : "—"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <dl className={cn(mimoCartao, "grid grid-cols-2 gap-4 sm:grid-cols-4")}>
              {TAXAS.map((c) => (
                <div key={c.chave}>
                  <dt className="text-xs text-muted-foreground">{c.rotulo}</dt>
                  <dd className="flex items-center gap-2 font-display text-lg tabular-nums">
                    {formatar(painel.total[c.chave], c.formato)}
                    <Selo status={statusAds(c.chave, painel.cobertura[c.chave])} />
                  </dd>
                  <dd className="text-xs text-muted-foreground">
                    meta: {formatar(painel.meta[c.chave], c.formato)} · antes:{" "}
                    {formatar(historico?.[c.chave] ?? null, c.formato)}
                  </dd>
                </div>
              ))}
            </dl>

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
            {calculo.todas.length > 0 && dados.leadsSemCampanha > 0 && (
              <p className="text-xs text-muted-foreground">
                {dados.leadsSemCampanha.toLocaleString("pt-BR")} lead(s) do período não têm campanha atribuída e ficam
                fora deste painel.
              </p>
            )}
          </MimoRecolhivel>

          <MimoRecolhivel titulo="Como cada número é calculado">
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                <strong className="text-foreground">Período:</strong> sempre fecha ontem (D-1), no horário de São
                Paulo. Último dia útil vai do último dia útil até ontem; na segunda cobre sexta a domingo.
              </li>
              <li>
                <strong className="text-foreground">Campanhas:</strong> desmarcar uma campanha tira os números dela
                do placar, do total, dos detalhes e do “antes”. As metas não mudam: são de todas as campanhas.
              </li>
              <li>
                <strong className="text-foreground">Histórico e “antes”:</strong> os {DIAS_HISTORICO} dias
                anteriores ao período, em média por dia nos volumes e em dinheiro.
              </li>
              <li>
                <strong className="text-foreground">Meta:</strong> digitada para o mês inteiro. Em períodos menores
                vale a parte proporcional: meta × dias do período ÷ dias do mês em que ele termina.
              </li>
              <li>
                <strong className="text-foreground">Projeção do mês:</strong> o realizado no ritmo atual até o fim
                do mês (realizado ÷ dias × dias do mês). Só aparece no mês em andamento.
              </li>
              <li>
                <strong className="text-foreground">Períodos curtos:</strong> convertidos e faturamento são dos
                leads que entraram no período. O lead leva dias para comprar, então no último dia útil eles ficam
                baixos perto do histórico, que já teve tempo de converter.
              </li>
              <li>
                <strong className="text-foreground">Alcance e impressões:</strong> soma das linhas do Meta Ads no
                período. O alcance é somado por dia e por anúncio, então a mesma pessoa pode ser contada mais de
                uma vez.
              </li>
              <li>
                <strong className="text-foreground">Investimento:</strong> gasto das campanhas captadas.{" "}
                <strong className="text-foreground">Faturamento:</strong> pedidos confirmados (sem amostra e sem o frete
                cobrado do cliente, como nas Vendas diárias)
                dos leads atribuídos à campanha.
              </li>
              <li>
                <strong className="text-foreground">Leads capturado:</strong> leads do CRM que entraram no período
                e chegaram pelo anúncio da campanha (ID do anúncio no contato do WhatsApp).{" "}
                <strong className="text-foreground">Qualificado:</strong> os que estão marcados como qualificados.{" "}
                <strong className="text-foreground">Convertido:</strong> os que têm ao menos um pedido confirmado
                no período.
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
                <strong className="text-foreground">Atingimento</strong> = realizado ÷ meta; sem meta, fica "—". As
                metas de CPL, CPQL, ROAS, ROI e das taxas são calculadas das metas digitadas.{" "}
                <strong className="text-foreground">Status:</strong> OK a partir de 100% da meta, atenção de 80% a
                99%, crítico abaixo de 80%. Investimento, CPL e CPQL não têm status: gastar menos ou mais não se lê
                como bater a meta.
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
