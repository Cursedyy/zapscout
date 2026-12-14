import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, Pencil } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { levarDiasParaLinhas, SEM_FUNIL, somarFunil, type FunilDia } from "@/lib/mimo-indicadores";
import { indicadoresTelevendasMimo } from "@/lib/mimo-indicadores.functions";
import { consultarVendasMensais, salvarValorVendas } from "@/lib/mimo-vendas-mensais.functions";
import {
  valorEmCentavos,
  type EdicaoVendas,
  type TotaisVendas,
  type VendasMensais,
} from "@/lib/mimo-vendas-mensais";
import { Button } from "./ui/button";
import { MimoAviso } from "./mimo-ui";

const reais = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const dinheiro = (centavos: number) => reais.format(centavos / 100);
const cobertura = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const mes = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const diaMes = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "UTC",
});
const diaSemana = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" });
const foco = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function ResumoMeta({ dados }: { dados: VendasMensais }) {
  const a = dados.andamento;
  if (!a) return null;
  const { orcado, realizado, coberturaBps } = dados.total;
  const dias = `${a.diasRestantes} ${a.diasRestantes === 1 ? "dia útil restante" : "dias úteis restantes"}`;
  const cartoes = [
    [
      "Já vendido",
      `R$ ${dinheiro(realizado)}`,
      coberturaBps === null
        ? "Sem meta definida"
        : `${cobertura.format(coberturaBps / 10000)} da meta`,
    ],
    [
      "Falta vender",
      `R$ ${dinheiro(a.falta)}`,
      orcado === 0
        ? "Sem meta definida"
        : a.falta > 0
          ? `para a meta de R$ ${dinheiro(orcado)}`
          : `Meta batida${a.excedente ? `, R$ ${dinheiro(a.excedente)} acima` : ""}`,
    ],
    [
      "Meta por dia útil",
      a.metaPorDia === null ? "—" : `R$ ${dinheiro(a.metaPorDia)}`,
      a.metaPorDia === null
        ? "Sem dias úteis restantes"
        : a.faltaHoje === null
          ? dias
          : `${a.faltaHoje > 0 ? `Hoje faltam R$ ${dinheiro(a.faltaHoje)}` : "Meta de hoje batida"} · ${dias}`,
    ],
    [
      "Projeção do mês",
      a.projecao === null ? "—" : `R$ ${dinheiro(a.projecao)}`,
      a.projecao === null ? "Só com o mês em andamento" : "no ritmo dos dias já encerrados",
    ],
  ];
  return (
    <div className="space-y-3 border-t border-border px-5 py-4">
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cartoes.map(([rotulo, valor, nota]) => (
          <div key={rotulo}>
            <dt className="text-sm text-muted-foreground">{rotulo}</dt>
            <dd className="font-display text-xl tabular-nums">{valor}</dd>
            <dd className="text-xs text-muted-foreground">{nota}</dd>
          </div>
        ))}
      </dl>
      {coberturaBps !== null && (
        <div
          role="progressbar"
          aria-label="Meta do mês atingida"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, Math.floor(coberturaBps / 100))}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${Math.min(100, coberturaBps / 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}

function Valores({
  linha,
  realizado,
  original,
}: {
  linha: TotaisVendas;
  realizado?: ReactNode;
  original?: number;
}) {
  return (
    <>
      <td
        title={
          original !== undefined && original !== linha.orcado
            ? `Meta original: R$ ${dinheiro(original)}`
            : undefined
        }
      >
        {dinheiro(linha.orcado)}
      </td>
      <td>{realizado ?? dinheiro(linha.realizado)}</td>
      <td>{linha.coberturaBps === null ? "—" : cobertura.format(linha.coberturaBps / 10000)}</td>
      <td>{dinheiro(linha.diferenca)}</td>
    </>
  );
}

function CelulasFunil({ v }: { v: FunilDia }) {
  return (
    <>
      <td>{dinheiro(v.investimento)}</td>
      <td>{v.capturados}</td>
      <td>{v.qualificados}</td>
      <td>{v.convertidos}</td>
    </>
  );
}

type EdicaoAberta = { dia: string | null; esperado: number; texto: string };
export function TabelaVendasMensais({
  dados,
  salvar,
  funil,
  aoAbrirDetalhe,
}: {
  dados: VendasMensais;
  salvar: (edicao: EdicaoVendas) => Promise<void>;
  /** Investimento e leads por data da tabela; sem ele, só as colunas de vendas. */
  funil?: Map<string, FunilDia>;
  aoAbrirDetalhe?: () => void;
}) {
  const [edicao, setEdicao] = useState<EdicaoAberta | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState("");
  const periodo = mes.format(new Date(dados.competencia + "T00:00:00Z"));

  async function confirmar(e: FormEvent) {
    e.preventDefault();
    if (!edicao || salvando) return;
    const valor = valorEmCentavos(edicao.texto);
    if (valor === null) {
      setAviso("Informe um valor em reais, como 1.234,56.");
      return;
    }
    setSalvando(true);
    setAviso("");
    try {
      await salvar({
        competencia: dados.competencia,
        dia: edicao.dia,
        esperado: edicao.esperado,
        valor,
      });
      setEdicao(null);
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : "Não foi possível salvar a alteração.");
    } finally {
      setSalvando(false);
    }
  }

  // `atual` é o valor editável (manual); `pedidos` só aparece somado no botão e como dica no formulário.
  function controle(dia: string | null, atual: number, rotulo: string, pedidos = 0) {
    if (edicao && edicao.dia === dia)
      return (
        <form onSubmit={confirmar} className="inline-flex flex-wrap items-center justify-end gap-2">
          <input
            aria-label={rotulo + " em reais"}
            autoFocus
            inputMode="decimal"
            type="text"
            value={edicao.texto}
            className={
              "w-32 rounded-md border border-input bg-background px-2 py-1 text-right text-foreground disabled:opacity-50 " +
              foco
            }
            onFocus={(e) => e.currentTarget.select()}
            disabled={salvando}
            onChange={(e) => {
              setEdicao({ ...edicao, texto: e.target.value });
              setAviso("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !salvando) {
                setEdicao(null);
                setAviso("");
              }
            }}
          />
          <button
            type="submit"
            disabled={salvando}
            className={
              "rounded-full bg-primary px-3 py-1 text-primary-foreground disabled:opacity-50 " +
              foco
            }
          >
            {salvando ? "Salvando…" : "Salvar"}
          </button>
          <button
            type="button"
            disabled={salvando}
            className={"rounded underline underline-offset-4 disabled:opacity-50 " + foco}
            onClick={() => {
              setEdicao(null);
              setAviso("");
            }}
          >
            Cancelar
          </button>
          {pedidos > 0 && (
            <span className="basis-full text-right text-xs text-muted-foreground">
              Valor fora dos pedidos; somado a R$ {dinheiro(pedidos)} em pedidos do dia.
            </span>
          )}
          {aviso && (
            <span role="alert" className="basis-full text-sm text-destructive">
              {aviso}
            </span>
          )}
        </form>
      );
    return (
      <button
        type="button"
        aria-label={"Editar " + rotulo}
        title={
          pedidos > 0
            ? `Pedidos: R$ ${dinheiro(pedidos)} · manual: R$ ${dinheiro(atual)}`
            : undefined
        }
        disabled={!!edicao}
        className={
          "inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 font-medium text-primary transition-colors hover:bg-primary/10 motion-reduce:transition-none " +
          foco
        }
        onClick={() => {
          setEdicao({ dia, esperado: atual, texto: dinheiro(atual) });
          setAviso("");
        }}
      >
        {dia === null && "R$ "}
        {dinheiro(atual + pedidos)} <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
        <h2 className="font-display text-lg">Vendas · {periodo}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Meta mensal</span>
          {controle(null, dados.total.orcado, "meta mensal")}
        </div>
      </div>
      <ResumoMeta dados={dados} />
      <details
        className="group border-t border-border"
        onToggle={(e) => e.currentTarget.open && aoAbrirDetalhe?.()}
      >
        <summary
          className={
            "flex cursor-pointer list-none items-center justify-between gap-3 rounded-b-2xl px-5 py-3 text-sm font-medium transition-colors hover:bg-muted/50 motion-reduce:transition-none [&::-webkit-details-marker]:hidden " +
            foco
          }
        >
          Detalhe por dia
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <p className="px-5 pb-3 text-sm text-muted-foreground">
          {dados.diasUteis > 0
            ? `Meta distribuída entre ${dados.diasUteis} dias úteis.`
            : "Sem dias úteis cadastrados para distribuir a meta."}{" "}
          {dados.andamento &&
            dados.andamento.diasRestantes > 0 &&
            "O que falta é redividido a cada dia entre os dias úteis restantes; os dias passados mantêm a meta original. "}
          O realizado soma sozinho os pedidos do dia (menos rascunhos e cancelados); clique nele
          para lançar vendas fora do sistema.
          {funil && " Investimento e leads do fim de semana entram no próximo dia útil."}
        </p>
        <div
          className={"max-h-[28rem] overflow-auto rounded-b-2xl " + foco}
          role="region"
          aria-label="Vendas diárias por semana"
          tabIndex={0}
        >
          <table className="w-full min-w-[37rem] border-separate border-spacing-0 text-right text-sm tabular-nums [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3 [&_th]:py-1.5">
            <caption className="sr-only">Vendas em {periodo}, valores em reais</caption>
            <thead className="sticky top-0 z-10 bg-secondary text-secondary-foreground">
              <tr>
                {[
                  "Data",
                  "Dia",
                  "Orçado (R$)",
                  "Realizado (R$)",
                  "Cobertura",
                  "Diferença (R$)",
                ].map((col, i) => (
                  <th key={col} scope="col" className={i < 2 ? "text-left" : "whitespace-nowrap"}>
                    {col}
                  </th>
                ))}
                {funil &&
                  ["Investimento (R$)", "Leads", "Qualificados", "Convertidos"].map((col) => (
                    <th key={col} scope="col" className="whitespace-nowrap">
                      {col}
                    </th>
                  ))}
              </tr>
            </thead>
            {dados.semanas.map((semana) => (
              <tbody key={semana.numero}>
                {semana.dias.map((linha) => {
                  const data = new Date(linha.data + "T00:00:00Z");
                  const rotulo = diaMes.format(data);
                  return (
                    <tr key={linha.data} className="odd:bg-muted/20">
                      <th scope="row" className="text-left font-normal">
                        {rotulo}
                      </th>
                      <td className="text-left text-muted-foreground">
                        {linha.feriado ? "Feriado" : diaSemana.format(data)}
                      </td>
                      <Valores
                        linha={linha}
                        original={linha.orcadoOriginal}
                        realizado={controle(
                          linha.data,
                          linha.manual,
                          "realizado de " + rotulo,
                          linha.pedidos,
                        )}
                      />
                      {funil && <CelulasFunil v={funil.get(linha.data) ?? SEM_FUNIL} />}
                    </tr>
                  );
                })}
                <tr className="bg-muted font-semibold">
                  <th scope="row" colSpan={2} className="text-left">
                    Total · S{semana.numero}
                  </th>
                  <Valores linha={semana.total} />
                  {funil && (
                    <CelulasFunil
                      v={somarFunil(semana.dias.map((d) => funil.get(d.data) ?? SEM_FUNIL))}
                    />
                  )}
                </tr>
              </tbody>
            ))}
            <tfoot className="sticky bottom-0 bg-secondary font-bold text-secondary-foreground">
              <tr>
                <th scope="row" colSpan={2} className="text-left">
                  Total do mês
                </th>
                <Valores linha={dados.total} />
                {funil && <CelulasFunil v={somarFunil([...funil.values()])} />}
              </tr>
            </tfoot>
          </table>
        </div>
      </details>
    </div>
  );
}

export function MimoVendasMensais() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const consultar = useServerFn(consultarVendasMensais);
  const alterar = useServerFn(salvarValorVendas);
  // Vazio = mês mais recente; o servidor abre sozinho o mês corrente no dia 1º.
  const [competencia, setCompetencia] = useState("");
  const queryKey = ["mimo-vendas-mensais", user?.id, competencia];
  const q = useQuery({
    queryKey,
    queryFn: () => consultar({ data: competencia ? { competencia } : {} }),
    enabled: !!user?.id,
    staleTime: 60_000,
    refetchInterval: competencia ? false : 10 * 60_000,
  });
  // Investimento e leads por dia só são lidos quando alguém abre o detalhe.
  const [detalhe, setDetalhe] = useState(false);
  const consultarFunil = useServerFn(indicadoresTelevendasMimo);
  const aberta = q.data?.competencia;
  const f = useQuery({
    queryKey: ["mimo-indicadores-tv", aberta],
    queryFn: () => consultarFunil({ data: { competencia: aberta! } }),
    enabled: detalhe && !!aberta,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const funil = useMemo(
    () =>
      q.data && f.data?.permitido
        ? levarDiasParaLinhas(
            q.data.semanas.flatMap((s) => s.dias.map((d) => d.data)),
            f.data.dias,
          )
        : undefined,
    [q.data, f.data],
  );
  async function salvar(edicao: EdicaoVendas) {
    await qc.cancelQueries({ queryKey });
    try {
      const nova = await alterar({ data: edicao });
      qc.setQueryData(queryKey, {
        ...nova,
        competencias: q.data?.competencias ?? [nova.competencia],
      });
    } finally {
      void qc.invalidateQueries({ queryKey });
    }
  }
  if (!user || (!q.data && !q.isPending && !q.isError)) return null;
  const competencias = q.data?.competencias ?? [];
  return (
    <section
      aria-label="Acompanhamento mensal de vendas"
      className="mx-auto max-w-7xl px-4 pt-6 md:px-8"
    >
      {competencias.length > 1 && (
        <div className="mb-2 flex items-center justify-end gap-2 text-sm">
          <label htmlFor="vendas-mes" className="text-muted-foreground">
            Mês das vendas diárias
          </label>
          <select
            id="vendas-mes"
            className={`rounded-md border bg-background px-2 py-1 capitalize ${foco}`}
            value={competencia || competencias[0]}
            onChange={(e) =>
              setCompetencia(e.target.value === competencias[0] ? "" : e.target.value)
            }
          >
            {competencias.map((c, i) => (
              <option key={c} value={c}>
                {mes.format(new Date(c + "T00:00:00Z"))}
                {i === 0 ? " (mais recente)" : ""}
              </option>
            ))}
          </select>
        </div>
      )}
      {q.data ? (
        <>
          <TabelaVendasMensais
            key={q.data.competencia}
            dados={q.data}
            salvar={salvar}
            funil={funil}
            aoAbrirDetalhe={() => setDetalhe(true)}
          />
          {detalhe && f.isError && (
            <MimoAviso tom="erro" role="alert" className="mt-2">
              Não foi possível carregar investimento e leads por dia.
            </MimoAviso>
          )}
        </>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          Não foi possível carregar as vendas diárias.{" "}
          <Button variant="link" onClick={() => void q.refetch()}>
            Tentar novamente
          </Button>
        </MimoAviso>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando vendas diárias…
        </p>
      )}
    </section>
  );
}
