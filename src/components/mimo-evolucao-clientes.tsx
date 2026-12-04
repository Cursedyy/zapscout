import { useId, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { agruparClientes, type Dashboard, type PeriodoClientes } from "@/lib/mimo-dashboard";
import { cn } from "@/lib/utils";
import { mimoCartao } from "./mimo-ui";

const series = [
  { chave: "atendidos", nome: "Atendidos", cor: "var(--chart-2)" },
  { chave: "qualificados", nome: "Qualificados", cor: "var(--chart-3)" },
  { chave: "convertidos", nome: "Convertidos", cor: "var(--chart-1)" },
] as const;
const periodos = { dia: "Dia", semana: "Semana", mes: "Mês" } as const;
const dataCurta = (dia: string) => dia.slice(8) + "/" + dia.slice(5, 7);
const mesCurto = new Intl.DateTimeFormat("pt-BR", {
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
});

export function MimoEvolucaoClientes({ dias }: { dias: Dashboard["evolucaoClientes"] }) {
  const id = useId().replace(/:/g, "");
  const [periodo, setPeriodo] = useState<PeriodoClientes>("semana");
  const pontos = agruparClientes(dias, periodo);
  const rotulo = (chave: unknown) => {
    if (typeof chave !== "string") return "";
    if (/^\d{4}-\d{2}$/.test(chave)) return mesCurto.format(new Date(chave + "-01T00:00:00Z"));
    return /^\d{4}-\d{2}-\d{2}$/.test(chave) ? dataCurta(chave) : "";
  };
  return (
    <figure className={cn(mimoCartao, "min-w-0")}>
      <figcaption className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg">Evolução de clientes</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Primeiro atendimento, primeira qualificação e fechamento (no CRM ou pedido confirmado no
            Tira-pedido) dos leads que entraram no período.
          </p>
        </div>
        <div
          role="group"
          aria-label="Agrupar evolução de clientes"
          className="inline-flex rounded-full border border-border bg-muted/60 p-0.5"
        >
          {(Object.keys(periodos) as PeriodoClientes[]).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={periodo === p}
              onClick={() => setPeriodo(p)}
              className="rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-accent aria-pressed:text-accent-foreground motion-reduce:transition-none"
            >
              {periodos[p]}
            </button>
          ))}
        </div>
      </figcaption>
      <div className="mt-5 h-72">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={pontos}
            accessibilityLayer
            margin={{ top: 8, right: 12, bottom: 2, left: 0 }}
          >
            <defs>
              {series.map((s) => (
                <linearGradient key={s.chave} id={id + s.chave} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={s.cor} stopOpacity={0.13} />
                  <stop offset="100%" stopColor={s.cor} stopOpacity={0.015} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
            <XAxis
              dataKey="periodo"
              tickFormatter={rotulo}
              minTickGap={28}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickLine={false}
            />
            <YAxis
              width={38}
              allowDecimals={false}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              labelFormatter={(v) =>
                periodo === "semana" && rotulo(v) ? "Semana de " + rotulo(v) : rotulo(v)
              }
            />
            <Legend iconType="plainline" wrapperStyle={{ fontSize: 13 }} />
            {series.map((s) => (
              <Area
                key={s.chave}
                type="linear"
                dataKey={s.chave}
                name={s.nome}
                stroke={s.cor}
                strokeWidth={2.5}
                fill={"url(#" + id + s.chave + ")"}
                dot={pontos.length <= 35 ? { r: 3, fill: "var(--card)", strokeWidth: 1.5 } : false}
                activeDot={{ r: 4 }}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}
