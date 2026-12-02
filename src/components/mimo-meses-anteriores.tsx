import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarRange } from "lucide-react";
import { historicoMensalMimo } from "@/lib/mimo-dashboard.functions";
import type { ResumoMes } from "@/lib/mimo-dashboard";
import { limitesMes, periodoMesAtualMimo } from "@/lib/mimo-periodo";
import { cn } from "@/lib/utils";
import { MimoAviso } from "./mimo-ui";

const VAZIO = "—";
const mesAno = new Intl.DateTimeFormat("pt-BR", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const reais = (v: number | null) =>
  v === null
    ? VAZIO
    : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pct = (v: number | null) =>
  v === null ? VAZIO : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

const rotuloMes = (competencia: string) =>
  mesAno
    .format(new Date(competencia + "T00:00:00Z"))
    .replace(" de ", "/")
    .replace(".", "");

const contagem = (n: number, singular: string, plural: string) =>
  `${n.toLocaleString("pt-BR")} ${n === 1 ? singular : plural}`;

const mesVazio = (m: ResumoMes) =>
  m.leads === 0 && m.clientes === 0 && !m.receita && !m.investimento && m.vendas === null;

/**
 * Miniaturas dos meses fechados. Clicar em uma abre o dashboard naquele mês;
 * "Mês atual" volta para o mês corrente, que é o padrão e vira sozinho no dia 1º.
 */
export function MimoMesesAnteriores({
  selecionado,
  escolher,
}: {
  selecionado: { inicio: string; fim: string };
  escolher: (periodo: { inicio: string; fim: string } | null) => void;
}) {
  const fn = useServerFn(historicoMensalMimo);
  const q = useQuery({
    queryKey: ["mimo-historico-mensal", periodoMesAtualMimo().inicio],
    queryFn: () => fn(),
    staleTime: 10 * 60_000,
  });
  if (q.isError)
    return (
      <MimoAviso tom="erro" role="alert">
        Não foi possível carregar os meses anteriores.
      </MimoAviso>
    );
  if (!q.data?.permitido) return null;
  // Meses sem nenhum dado (antes de o painel ser usado) não viram miniatura.
  const meses = q.data.meses.filter((m) => !mesVazio(m));
  if (!meses.length) return null;
  const ativo = (m: ResumoMes) => {
    const l = limitesMes(m.competencia);
    return l.inicio === selecionado.inicio && l.fim === selecionado.fim;
  };
  const algumAtivo = meses.some(ativo);
  return (
    <section aria-label="Meses anteriores" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
          <CalendarRange className="h-4 w-4" aria-hidden /> Meses anteriores
        </h2>
        {algumAtivo && (
          <button
            type="button"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
            onClick={() => escolher(null)}
          >
            Voltar ao mês atual
          </button>
        )}
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {meses.map((m) => (
          <li key={m.competencia}>
            <button
              type="button"
              aria-pressed={ativo(m)}
              onClick={() => escolher(limitesMes(m.competencia))}
              className={cn(
                "w-full rounded-lg border bg-card p-3 text-left text-xs shadow-sm transition hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                ativo(m) && "border-primary ring-1 ring-primary",
              )}
            >
              <span className="block text-sm font-semibold capitalize">
                {rotuloMes(m.competencia)}
              </span>
              {m.vendas ? (
                <span className="mt-1 block">
                  <span className="block text-base font-bold tabular-nums">
                    {reais(m.vendas.realizado / 100)}
                  </span>
                  <span className="text-muted-foreground">
                    {m.vendas.coberturaBps === null
                      ? "sem meta"
                      : `${pct(m.vendas.coberturaBps / 100)} da meta`}
                  </span>
                </span>
              ) : (
                <span className="mt-1 block">
                  <span className="block text-base font-bold tabular-nums">{reais(m.receita)}</span>
                  <span className="text-muted-foreground">em pedidos fechados</span>
                </span>
              )}
              <span className="mt-1 block text-muted-foreground tabular-nums">
                {contagem(m.leads, "lead", "leads")} · {contagem(m.clientes, "cliente", "clientes")}
              </span>
              <span className="block text-muted-foreground tabular-nums">
                Conversão {pct(m.taxaConversao)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
