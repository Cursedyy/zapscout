import { Fragment, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  competenciasDoAno,
  montarIndicadores,
  type LinhaIndicadores,
  type Par,
} from "@/lib/mimo-indicadores";
import { indicadoresTelevendasMimo } from "@/lib/mimo-indicadores.functions";
import { hojeMimo } from "@/lib/mimo-periodo";

type Tipo = "moeda" | "inteiro";
type Grupo = { chave: keyof LinhaIndicadores; rotulo: string; tipo: Tipo; neutro?: boolean };
const FATURAMENTO: Grupo = { chave: "faturamento", rotulo: "Faturamento · R$", tipo: "moeda" };
// Gastar acima ou abaixo do orçado não é bom nem ruim por si só: o delta do investimento fica sem cor.
const INVESTIMENTO: Grupo = {
  chave: "investimento",
  rotulo: "Investimento · R$",
  tipo: "moeda",
  neutro: true,
};
const CLIENTES: Grupo = { chave: "clientes", rotulo: "Clientes", tipo: "inteiro" };
const LEADS: Grupo[] = [
  { chave: "capturados", rotulo: "Capturado", tipo: "inteiro" },
  { chave: "qualificados", rotulo: "Qualificado", tipo: "inteiro" },
  { chave: "convertidos", rotulo: "Convertido", tipo: "inteiro" },
];
const GRUPOS: Grupo[] = [FATURAMENTO, INVESTIMENTO, CLIENTES, ...LEADS];

const numero = (v: number, tipo: Tipo) =>
  tipo === "moeda"
    ? (v / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : v.toLocaleString("pt-BR");
const porcento = (v: number | null) =>
  v === null ? "—" : `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const comSinal = (v: number, tipo: Tipo) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${numero(Math.abs(v), tipo)}`;
const nomeMes = (competencia: string) =>
  new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${competencia}T00:00:00Z`),
  );

const celula = "px-3 py-1.5 text-right tabular-nums whitespace-nowrap";
const divisa = "border-l border-border";

function CelulasPar({
  par,
  grupo,
  semRealizado,
}: {
  par: Par;
  grupo: Grupo;
  semRealizado?: boolean;
}) {
  return (
    <>
      <td className={cn(celula, divisa)}>
        {par.orcado === null ? "—" : numero(par.orcado, grupo.tipo)}
      </td>
      <td className={cn(celula, "font-medium")}>
        {semRealizado ? "—" : numero(par.realizado, grupo.tipo)}
      </td>
      <td className={celula}>{semRealizado ? "—" : porcento(par.cobertura)}</td>
      <td
        className={cn(
          celula,
          !semRealizado &&
            !grupo.neutro &&
            par.delta !== null &&
            par.delta < 0 &&
            "text-destructive",
          !semRealizado && !grupo.neutro && par.delta !== null && par.delta > 0 && "text-success",
        )}
      >
        {semRealizado || par.delta === null ? "—" : comSinal(par.delta, grupo.tipo)}
      </td>
    </>
  );
}

function CelulasLinha({
  linha,
  semRealizado,
}: {
  linha: LinhaIndicadores;
  semRealizado?: boolean;
}) {
  return (
    <>
      {GRUPOS.map((grupo) => (
        <Fragment key={grupo.chave}>
          <CelulasPar par={linha[grupo.chave] as Par} grupo={grupo} semRealizado={semRealizado} />
          {grupo.chave === "clientes" && (
            <td className={cn(celula, divisa)}>
              {semRealizado || linha.ticket === null
                ? "—"
                : numero(Math.round(linha.ticket), "moeda")}
            </td>
          )}
        </Fragment>
      ))}
      <td className={cn(celula, divisa)}>{semRealizado ? "—" : porcento(linha.txConversao)}</td>
      <td className={celula}>{semRealizado ? "—" : porcento(linha.txQualificacao)}</td>
      <td className={celula}>{semRealizado ? "—" : porcento(linha.txFechamento)}</td>
    </>
  );
}

function Cabecalho() {
  const grupoTh = "border-l border-border px-3 py-2 text-center font-medium";
  const th = "px-3 py-1.5 text-right font-medium";
  return (
    <thead className="bg-muted/50 text-xs text-muted-foreground">
      <tr>
        <th
          scope="col"
          rowSpan={2}
          className="sticky left-0 bg-muted px-3 py-2 text-left font-medium"
        >
          Mês
        </th>
        {GRUPOS.map((grupo) => (
          <Fragment key={grupo.chave}>
            <th scope="colgroup" colSpan={4} className={grupoTh}>
              {grupo.rotulo}
            </th>
            {grupo.chave === "clientes" && (
              <th scope="colgroup" className={grupoTh}>
                Ticket méd.
              </th>
            )}
          </Fragment>
        ))}
        <th scope="colgroup" colSpan={3} className={grupoTh}>
          Taxa
        </th>
      </tr>
      <tr>
        {GRUPOS.map((grupo) => (
          <Fragment key={grupo.chave}>
            <th scope="col" className={cn(th, divisa)}>
              Orçado
            </th>
            <th scope="col" className={th}>
              Realizado
            </th>
            <th scope="col" className={th}>
              Cob.%
            </th>
            <th scope="col" className={th}>
              Delta
            </th>
            {grupo.chave === "clientes" && (
              <th scope="col" className={cn(th, divisa)}>
                Realizado
              </th>
            )}
          </Fragment>
        ))}
        <th scope="col" className={cn(th, divisa)}>
          Conversão
        </th>
        <th scope="col" className={th}>
          Qualificação
        </th>
        <th scope="col" className={th}>
          Fechamento
        </th>
      </tr>
    </thead>
  );
}

const primeiraColuna = "sticky left-0 px-3 py-1.5 text-left font-normal whitespace-nowrap";

/** Consolidado do ano do Tele-venda, um mês por linha, no formato da planilha modelo (dez/2026). */
export function MimoIndicadoresTelevendas() {
  const consultar = useServerFn(indicadoresTelevendasMimo);
  const hoje = hojeMimo();
  const [ano, setAno] = useState(Number(hoje.slice(0, 4)));
  const meses = competenciasDoAno(ano);
  const consultas = useQueries({
    queries: meses.map((c) => ({
      queryKey: ["mimo-indicadores-tv", c],
      queryFn: () => consultar({ data: { competencia: c } }),
      retry: false,
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
    })),
  });
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        Ano
        <Input
          type="number"
          className="w-24"
          min={2026}
          max={Number(hoje.slice(0, 4))}
          value={ano}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (n >= 2026 && n <= Number(hoje.slice(0, 4))) setAno(n);
          }}
        />
      </label>
      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <caption className="sr-only">Consolidado de {ano} por mês</caption>
          <Cabecalho />
          <tbody>
            {meses.map((c, i) => {
              const d = consultas[i].data;
              const futuro = c > `${hoje.slice(0, 7)}-01`;
              return (
                <tr
                  key={c}
                  className={cn("border-t border-border", futuro && "text-muted-foreground")}
                >
                  <th scope="row" className={cn(primeiraColuna, "bg-card capitalize")}>
                    {nomeMes(c)}
                  </th>
                  {d?.permitido ? (
                    <CelulasLinha
                      linha={montarIndicadores(d.dias, d.metas.metas, d.temVendas).total}
                      semRealizado={futuro}
                    />
                  ) : (
                    <td colSpan={28} className="px-3 py-1.5 text-muted-foreground">
                      {consultas[i].isError ? "Não foi possível carregar este mês." : "Carregando…"}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Faturamento das Vendas diárias, investimento do Meta Ads, clientes do Tira-pedido.
        Qualificados e convertidos contam os leads que entraram no próprio mês.
      </p>
    </div>
  );
}
