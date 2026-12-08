import { Fragment, useMemo, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoAviso, MimoRecolhivel } from "@/components/mimo-ui";
import { MimoMetasIndicadores } from "@/components/mimo-metas-indicadores";
import {
  competenciasDoAno,
  montarIndicadores,
  taxasDaMeta,
  type LinhaIndicadores,
  type Par,
} from "@/lib/mimo-indicadores";
import { indicadoresTelevendasMimo } from "@/lib/mimo-indicadores.functions";
import { CAMPOS_METAS_TELEVENDAS } from "@/lib/mimo-metas-indicadores";
import { hojeMimo } from "@/lib/mimo-periodo";

type Aba = "vendas" | "leads" | "ano";
const ABAS: { id: Aba; rotulo: string }[] = [
  { id: "vendas", rotulo: "Faturamento e clientes" },
  { id: "leads", rotulo: "Leads" },
  { id: "ano", rotulo: "Consolidado do ano" },
];
type Tipo = "moeda" | "inteiro";
type Grupo = { chave: keyof LinhaIndicadores; rotulo: string; tipo: Tipo; neutro?: boolean };
const FATURAMENTO: Grupo = { chave: "faturamento", rotulo: "Faturamento · R$", tipo: "moeda" };
// Gastar acima ou abaixo do orçado não é bom nem ruim por si só: o delta do investimento fica sem cor.
const INVESTIMENTO: Grupo = { chave: "investimento", rotulo: "Investimento · R$", tipo: "moeda", neutro: true };
const CLIENTES: Grupo = { chave: "clientes", rotulo: "Clientes", tipo: "inteiro" };
const LEADS: Grupo[] = [
  { chave: "capturados", rotulo: "Capturado", tipo: "inteiro" },
  { chave: "qualificados", rotulo: "Qualificado", tipo: "inteiro" },
  { chave: "convertidos", rotulo: "Convertido", tipo: "inteiro" },
];
const GRUPOS: Record<Aba, { pares: Grupo[]; ticket: boolean; taxas: boolean }> = {
  vendas: { pares: [FATURAMENTO, INVESTIMENTO, CLIENTES], ticket: true, taxas: false },
  leads: { pares: [INVESTIMENTO, ...LEADS], ticket: false, taxas: true },
  ano: { pares: [FATURAMENTO, INVESTIMENTO, CLIENTES, ...LEADS], ticket: true, taxas: true },
};

const numero = (v: number, tipo: Tipo) =>
  tipo === "moeda"
    ? (v / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : v.toLocaleString("pt-BR");
const porcento = (v: number | null) =>
  v === null ? "—" : `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const comSinal = (v: number, tipo: Tipo) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${numero(Math.abs(v), tipo)}`;
const DIAS = ["dom.", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb."];
const diaSemana = (data: string) => DIAS[new Date(`${data}T00:00:00Z`).getUTCDay()];
const nomeMes = (competencia: string, estilo: "long" | "short" = "long") =>
  new Intl.DateTimeFormat("pt-BR", { month: estilo, year: "numeric", timeZone: "UTC" }).format(
    new Date(`${competencia}T00:00:00Z`),
  );

const celula = "px-3 py-1.5 text-right tabular-nums whitespace-nowrap";
const divisa = "border-l border-border";

function CelulasPar({ par, grupo, semRealizado }: { par: Par; grupo: Grupo; semRealizado?: boolean }) {
  return (
    <>
      <td className={cn(celula, divisa)}>{par.orcado === null ? "—" : numero(par.orcado, grupo.tipo)}</td>
      <td className={cn(celula, "font-medium")}>{semRealizado ? "—" : numero(par.realizado, grupo.tipo)}</td>
      <td className={celula}>{semRealizado ? "—" : porcento(par.cobertura)}</td>
      <td
        className={cn(
          celula,
          !semRealizado && !grupo.neutro && par.delta !== null && par.delta < 0 && "text-destructive",
          !semRealizado && !grupo.neutro && par.delta !== null && par.delta > 0 && "text-success",
        )}
      >
        {semRealizado || par.delta === null ? "—" : comSinal(par.delta, grupo.tipo)}
      </td>
    </>
  );
}

function CelulasLinha({ linha, aba, semRealizado }: { linha: LinhaIndicadores; aba: Aba; semRealizado?: boolean }) {
  const g = GRUPOS[aba];
  return (
    <>
      {g.pares.map((grupo) => (
        <Fragment key={grupo.chave}>
          <CelulasPar par={linha[grupo.chave] as Par} grupo={grupo} semRealizado={semRealizado} />
          {grupo.chave === "clientes" && g.ticket && (
            <td className={cn(celula, divisa)}>
              {semRealizado || linha.ticket === null ? "—" : numero(Math.round(linha.ticket), "moeda")}
            </td>
          )}
        </Fragment>
      ))}
      {g.taxas && (
        <>
          <td className={cn(celula, divisa)}>{semRealizado ? "—" : porcento(linha.txConversao)}</td>
          <td className={celula}>{semRealizado ? "—" : porcento(linha.txQualificacao)}</td>
          <td className={celula}>{semRealizado ? "—" : porcento(linha.txFechamento)}</td>
        </>
      )}
    </>
  );
}

function Cabecalho({ aba, primeira }: { aba: Aba; primeira: string }) {
  const g = GRUPOS[aba];
  const grupoTh = "border-l border-border px-3 py-2 text-center font-medium";
  const th = "px-3 py-1.5 text-right font-medium";
  return (
    <thead className="bg-muted/50 text-xs text-muted-foreground">
      <tr>
        <th scope="col" rowSpan={2} className="sticky left-0 bg-muted px-3 py-2 text-left font-medium">
          {primeira}
        </th>
        {g.pares.map((grupo) => (
          <Fragment key={grupo.chave}>
            <th scope="colgroup" colSpan={4} className={grupoTh}>
              {grupo.rotulo}
            </th>
            {grupo.chave === "clientes" && g.ticket && (
              <th scope="colgroup" className={grupoTh}>
                Ticket méd.
              </th>
            )}
          </Fragment>
        ))}
        {g.taxas && (
          <th scope="colgroup" colSpan={3} className={grupoTh}>
            Taxa
          </th>
        )}
      </tr>
      <tr>
        {g.pares.map((grupo) => (
          <Fragment key={grupo.chave}>
            <th scope="col" className={cn(th, divisa)}>Orçado</th>
            <th scope="col" className={th}>Realizado</th>
            <th scope="col" className={th}>Cob.%</th>
            <th scope="col" className={th}>Delta</th>
            {grupo.chave === "clientes" && g.ticket && (
              <th scope="col" className={cn(th, divisa)}>Realizado</th>
            )}
          </Fragment>
        ))}
        {g.taxas && (
          <>
            <th scope="col" className={cn(th, divisa)}>Conversão</th>
            <th scope="col" className={th}>Qualificação</th>
            <th scope="col" className={th}>Fechamento</th>
          </>
        )}
      </tr>
    </thead>
  );
}

const linhaTotal = "border-t border-border bg-muted/60 font-medium";
const primeiraColuna = "sticky left-0 px-3 py-1.5 text-left font-normal whitespace-nowrap";

/**
 * Indicadores de Tele Vendas no formato das planilhas modelo (dez/2026): por dia com totais por semana
 * (faturamento, investimento, clientes, ticket médio e o funil de leads) e o consolidado do ano por mês.
 */
export function MimoIndicadoresTelevendas() {
  const consultar = useServerFn(indicadoresTelevendasMimo);
  const qc = useQueryClient();
  const hoje = hojeMimo();
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [aba, setAba] = useState<Aba>("vendas");
  const competencia = `${mes}-01`;
  const opcoes = { retry: false, staleTime: 5 * 60_000, refetchOnWindowFocus: false } as const;
  const consulta = (c: string) => ({
    queryKey: ["mimo-indicadores-tv", c],
    queryFn: () => consultar({ data: { competencia: c } }),
    ...opcoes,
  });
  const q = useQuery(consulta(competencia));
  const meses = useMemo(() => competenciasDoAno(Number(mes.slice(0, 4))), [mes]);
  const ano = useQueries({ queries: meses.map((c) => ({ ...consulta(c), enabled: aba === "ano" })) });

  const dados = q.data?.permitido ? q.data : null;
  const tabela = useMemo(
    () => (dados ? montarIndicadores(dados.dias, dados.metas.metas, dados.temVendas) : null),
    [dados],
  );
  if (q.data && !q.data.permitido) return null;
  const metaTaxas = dados ? taxasDaMeta(dados.metas.metas) : null;
  const recarregar = () => void qc.invalidateQueries({ queryKey: ["mimo-indicadores-tv"] });

  const linhasAno = meses.map((c, i) => {
    const d = ano[i].data;
    return {
      competencia: c,
      carregando: ano[i].isPending,
      erro: ano[i].isError,
      futuro: c > `${hoje.slice(0, 7)}-01`,
      total: d?.permitido ? montarIndicadores(d.dias, d.metas.metas, d.temVendas).total : null,
    };
  });

  return (
    <section aria-labelledby="indicadores-tv" className="mx-auto max-w-7xl px-4 pt-6 md:px-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="indicadores-tv" className="font-display text-xl">
            Indicadores de Tele Vendas
          </h2>
          <p className="text-sm text-muted-foreground">
            Orçado e realizado por dia, com totais por semana e o consolidado do ano.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dados && (
            <MimoMetasIndicadores
              dados={dados.metas}
              campos={CAMPOS_METAS_TELEVENDAS}
              descricao="Metas por dia. O faturamento usa a meta das Vendas diárias."
              aoSalvar={recarregar}
            />
          )}
          <label htmlFor="indicadores-mes" className="sr-only">
            Mês dos indicadores
          </label>
          <Input
            id="indicadores-mes"
            type="month"
            className="w-auto"
            value={mes}
            max={`${hoje.slice(0, 4)}-12`}
            onChange={(e) => e.target.value && setMes(e.target.value)}
          />
        </div>
      </div>

      <div role="tablist" aria-label="Visões dos indicadores" className="mb-3 flex flex-wrap gap-1">
        {ABAS.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={aba === a.id}
            onClick={() => setAba(a.id)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              aba === a.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {a.rotulo}
          </button>
        ))}
      </div>

      {q.isError ? (
        <MimoAviso tom="erro" role="alert">
          {q.error instanceof Error && q.error.message ? q.error.message : "Não foi possível carregar os indicadores."}{" "}
          <Button variant="link" onClick={() => void q.refetch()}>
            Tentar novamente
          </Button>
        </MimoAviso>
      ) : !dados || !tabela ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando indicadores…
        </p>
      ) : (
        <div className="space-y-3">
          {dados.avisos.map((aviso) => (
            <MimoAviso key={aviso} tom="atencao">
              {aviso}
            </MimoAviso>
          ))}
          {!dados.temVendas && aba !== "leads" && (
            <MimoAviso>
              Este mês não tem Vendas diárias abertas: o faturamento fica sem orçado e sem realizado.
            </MimoAviso>
          )}
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            {aba === "ano" ? (
              <table className="w-full text-sm">
                <caption className="sr-only">Consolidado de {mes.slice(0, 4)} por mês</caption>
                <Cabecalho aba="ano" primeira="Mês" />
                <tbody>
                  {linhasAno.map((l) => (
                    <tr
                      key={l.competencia}
                      className={cn("border-t border-border", l.futuro && "text-muted-foreground")}
                    >
                      <th scope="row" className={cn(primeiraColuna, "bg-card capitalize")}>
                        {nomeMes(l.competencia, "short")}
                      </th>
                      {l.total ? (
                        <CelulasLinha linha={l.total} aba="ano" semRealizado={l.futuro} />
                      ) : (
                        <td colSpan={28} className="px-3 py-1.5 text-muted-foreground">
                          {l.erro ? "Não foi possível carregar este mês." : "Carregando…"}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-sm">
                <caption className="sr-only">
                  {aba === "vendas" ? "Faturamento, investimento e clientes" : "Acompanhamento de leads"} por dia
                  em {nomeMes(competencia)}
                </caption>
                <Cabecalho aba={aba} primeira="Data" />
                <tbody>
                  {tabela.semanas.map((semana) => (
                    <Fragment key={semana.numero}>
                      {semana.dias.map((d) => (
                        <tr
                          key={d.data}
                          className={cn(
                            "border-t border-border",
                            d.data > dados.hoje && "text-muted-foreground",
                            d.data === dados.hoje && "bg-primary/5",
                          )}
                        >
                          <th
                            scope="row"
                            className={cn(primeiraColuna, d.data === dados.hoje ? "bg-secondary" : "bg-card")}
                          >
                            <span className="tabular-nums">
                              {d.data.slice(8)}/{d.data.slice(5, 7)}
                            </span>{" "}
                            <span className="text-xs text-muted-foreground">{diaSemana(d.data)}</span>
                          </th>
                          <CelulasLinha linha={d} aba={aba} semRealizado={d.data > dados.hoje} />
                        </tr>
                      ))}
                      <tr className={linhaTotal}>
                        <th scope="row" className={cn(primeiraColuna, "bg-muted font-medium")}>
                          Total · S{semana.numero}
                        </th>
                        <CelulasLinha linha={semana.total} aba={aba} />
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
                <tfoot>
                  <tr className={cn(linhaTotal, "border-t-2")}>
                    <th scope="row" className={cn(primeiraColuna, "bg-muted font-semibold")}>
                      Total do mês
                    </th>
                    <CelulasLinha linha={tabela.total} aba={aba} />
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
          {aba === "leads" && metaTaxas && (metaTaxas.conversao !== null || metaTaxas.qualificacao !== null) && (
            <p className="text-xs text-muted-foreground">
              Taxas que as metas pedem: conversão {porcento(metaTaxas.conversao)} · qualificação{" "}
              {porcento(metaTaxas.qualificacao)} · fechamento {porcento(metaTaxas.fechamento)}.
            </p>
          )}
          <MimoRecolhivel titulo="De onde vem cada número">
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                <strong className="text-foreground">Faturamento:</strong> a mesma meta e o mesmo realizado das Vendas
                diárias (pedidos do Tira-pedido mais os lançamentos da gestão). Pedido de fim de semana entra no
                próximo dia útil.
              </li>
              <li>
                <strong className="text-foreground">Clientes:</strong> pedidos do Tira-pedido que contam nas vendas
                (fora rascunhos, cancelados e amostras), no dia em que o faturamento entra. Ticket médio = faturamento
                ÷ clientes.
              </li>
              <li>
                <strong className="text-foreground">Investimento:</strong> gasto diário das campanhas captadas do Meta
                Ads (as mesmas do Tráfego pago).
              </li>
              <li>
                <strong className="text-foreground">Capturado:</strong> leads que entraram no CRM no dia.{" "}
                <strong className="text-foreground">Qualificado:</strong> dia em que o lead foi marcado como
                qualificado. <strong className="text-foreground">Convertido:</strong> dia do pedido fechado no CRM ou
                da primeira confirmação no Tira-pedido, o que vier primeiro.
              </li>
              <li>
                Qualificados e convertidos contam os leads que entraram no próprio mês, como no Dashboard. Conversão =
                convertido ÷ capturado; qualificação = qualificado ÷ capturado; fechamento = convertido ÷ qualificado.
              </li>
            </ul>
          </MimoRecolhivel>
        </div>
      )}
    </section>
  );
}
