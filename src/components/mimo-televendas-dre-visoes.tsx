import { useState } from "react";
import { dec, str } from "@/lib/mimo-arvore";
import {
  formatarDecimalDre,
  RESUMO_DRE,
  LINHAS_DRE,
  type DreCalculada,
  type CompetenciaHistoricoDre,
} from "@/lib/mimo-televendas-dre";
import { Button } from "./ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { MimoAviso } from "./mimo-ui";

type Linha = DreCalculada["linhas"][number];
const mes = (competencia: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(competencia + "T00:00:00Z"));
const percentual = (v: string | null) =>
  v === null ? "—" : `${formatarDecimalDre(str(dec(v) * 100n))}%`;
const valor = (v: string | null, unidade: Linha["unidade"]) =>
  v === null
    ? "—"
    : unidade === "percentual"
      ? percentual(v)
      : unidade === "quantidade"
        ? formatarDecimalDre(v, 0)
        : `R$ ${formatarDecimalDre(v)}`;
const desvio = (l: Linha) =>
  l.desvio === null
    ? "—"
    : l.unidade === "percentual"
      ? `${formatarDecimalDre(l.desvio)} p.p.`
      : valor(l.desvio, l.unidade);

/** Presentation only: callers must supply authorized, company-scoped calculated data. */
export function MimoTelevendasDreVisoes({
  dados,
  historico = [],
}: {
  dados: DreCalculada | null;
  historico?: CompetenciaHistoricoDre[];
}) {
  const [aba, setAba] = useState<"dre" | "resumo" | "historico">("dre");
  const abas = [
    ["dre", "DRE"],
    ["resumo", "Resumo executivo"],
    ["historico", "Histórico mensal"],
  ] as const;
  const meses = [...historico].sort((a, b) => a.competencia.localeCompare(b.competencia));
  return (
    <section aria-label="Demonstrativo de resultado de Tele Vendas" className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Visões da DRE">
        {abas.map(([id, label]) => (
          <Button
            key={id}
            variant={aba === id ? "default" : "outline"}
            aria-pressed={aba === id}
            onClick={() => setAba(id)}
          >
            {label}
          </Button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        Valores gerenciais por competência. Ausência de valor aparece como “—”; zero é um valor
        informado. Cálculo disponível não significa validação financeira.
      </p>
      {aba !== "historico" &&
        dados &&
        (dados.pendencias.orcado.length > 0 || dados.pendencias.realizado.length > 0) && (
          <MimoAviso>
            Preenchimento incompleto: resultados dependentes de custos, despesas ou tributos
            ausentes ficam pendentes.
          </MimoAviso>
        )}
      {aba !== "historico" &&
        dados &&
        Object.values(dados.origemTributos.realizado).includes("estimado") && (
          <MimoAviso>
            Há tributos estimados por taxa. Os valores apurados, quando informados, substituem as
            estimativas.
          </MimoAviso>
        )}
      {aba === "historico" ? (
        meses.length === 0 ? (
          <p role="status">Nenhuma competência disponível para comparação.</p>
        ) : (
          <div className="overflow-x-auto">
            <p className="mb-3 text-sm text-muted-foreground">
              Comparativo das linhas do resumo executivo, na última versão salva de cada mês. Para
              consultar todas as despesas e tributos, selecione a competência e abra DRE. Validação
              pela gestão não transforma tributos estimados em apurados.
            </p>
            <Table>
              <caption className="sr-only">
                Histórico mensal — valores orçados e realizados por competência
              </caption>
              <TableHeader>
                <TableRow>
                  <TableHead>Indicador</TableHead>
                  {meses.map((m) => (
                    <TableHead key={m.competencia} colSpan={2} className="text-center">
                      {mes(m.competencia)}
                      <p>
                        {m.estado === "validado" ? "Validado pela gestão" : "Rascunho não validado"}{" "}
                        · versão {m.versao}
                      </p>
                      <SituacaoHistorica dados={m} lado="orcado" />
                      <SituacaoHistorica dados={m} lado="realizado" />
                    </TableHead>
                  ))}
                </TableRow>
                <TableRow>
                  <TableHead />
                  <>
                    {meses.map((m) => (
                      <HeaderMes key={m.competencia} />
                    ))}
                  </>
                </TableRow>
              </TableHeader>
              <TableBody>
                {RESUMO_DRE.map((chave) => {
                  const first = meses[0].linhas.find((l) => l.chave === chave)!;
                  return (
                    <TableRow key={chave}>
                      <TableCell className="font-medium">{first.rotulo}</TableCell>
                      {meses.map((m) => {
                        const l = m.linhas.find((x) => x.chave === chave)!;
                        return <ValoresMes key={m.competencia} linha={l} />;
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )
      ) : !dados ? (
        <p role="status">Nenhum demonstrativo disponível para esta competência.</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <caption className="sr-only">
              {aba === "dre" ? "DRE" : "Resumo executivo"} — {mes(dados.competencia)}
            </caption>
            <TableHeader>
              <TableRow>
                <TableHead>Indicador</TableHead>
                <TableHead>Orçado</TableHead>
                <TableHead>Realizado</TableHead>
                {aba === "dre" && (
                  <>
                    <TableHead>Realizado / faturamento</TableHead>
                    <TableHead>Meta / faturamento</TableHead>
                    <TableHead>Desvio vertical (p.p.)</TableHead>
                  </>
                )}
                <TableHead>Cobertura</TableHead>
                <TableHead>Desvio R$ / p.p. / clientes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {dados.linhas
                .filter((l) => aba === "dre" || RESUMO_DRE.includes(l.chave))
                .map((l) => (
                  <TableRow key={l.chave} className={l.total ? "font-semibold bg-muted/30" : ""}>
                    <TableCell>{l.rotulo}</TableCell>
                    <ValoresMes linha={l} />
                    {aba === "dre" && (
                      <>
                        <TableCell>{percentual(l.verticalReal)}</TableCell>
                        <TableCell>{percentual(l.verticalMeta)}</TableCell>
                        <TableCell>
                          {l.desvioPp === null ? "—" : `${formatarDecimalDre(l.desvioPp)} p.p.`}
                        </TableCell>
                      </>
                    )}
                    <TableCell>{percentual(l.cobertura)}</TableCell>
                    <TableCell>{desvio(l)}</TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Percentuais sobre faturamento bruto. EBITDA gerencial ajustado inclui antecipação de
        recebíveis como dedução. Cobertura acima de 100% não significa, por si só, melhora em custos
        ou tributos.
      </p>
    </section>
  );
}
function SituacaoHistorica({ dados, lado }: { dados: DreCalculada; lado: "orcado" | "realizado" }) {
  const origens = Object.entries(dados.origemTributos[lado]);
  const nomes = (origem: string) =>
    origens
      .filter(([, valor]) => valor === origem)
      .map(([chave]) => LINHAS_DRE.find((l) => l.chave === chave)?.rotulo ?? chave)
      .join(", ");
  const estimados = nomes("estimado"),
    pendentes = nomes("pendente");
  return (
    <div className="mt-2 text-xs font-normal">
      <p className="font-medium">{lado === "orcado" ? "Orçado" : "Realizado"}</p>
      {estimados && <p>Tributos estimados por taxa: {estimados}.</p>}
      {pendentes && <p>Tributos pendentes: {pendentes}.</p>}
      {!estimados && !pendentes && <p>Tributos apurados.</p>}
      {dados.pendencias[lado].length > 0 && (
        <p>Preenchimento incompleto; resultados dependentes permanecem pendentes.</p>
      )}
    </div>
  );
}
function HeaderMes() {
  return (
    <>
      <TableHead>Orçado</TableHead>
      <TableHead>Realizado</TableHead>
    </>
  );
}
function ValoresMes({ linha }: { linha: Linha }) {
  return (
    <>
      <TableCell className="tabular-nums whitespace-nowrap">
        {valor(linha.orcado, linha.unidade)}
      </TableCell>
      <TableCell className="tabular-nums whitespace-nowrap">
        {valor(linha.realizado, linha.unidade)}
      </TableCell>
    </>
  );
}
