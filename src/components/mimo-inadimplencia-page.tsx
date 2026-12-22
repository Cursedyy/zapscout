import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Loader2, RefreshCw, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoCabecalho, MimoAviso, MimoRecolhivel, mimoCartao } from "@/components/mimo-ui";
import { MimoCreditoConsulta } from "@/components/mimo-credito-consulta";
import {
  consultarInadimplenciaMimo,
  nomesClientesInadimplenciaMimo,
} from "@/lib/mimo-inadimplencia.functions";
import {
  clientesSemNome,
  csvInadimplencia,
  dataBrIso,
  nomeCliente,
  nomeVendedor,
  percentualBr,
  periodoInadimplenciaSchema,
  periodoPadrao,
  reais,
  resultadoDaBase,
  type PeriodoInadimplencia,
  type ResultadoInadimplencia,
} from "@/lib/mimo-inadimplencia";

const MAX_CLIENTES_TELA = 30;
const tabela = "overflow-x-auto rounded-2xl border border-border bg-card";
const cabecalhoTabela = "bg-muted/50 text-xs text-muted-foreground [&_th]:font-medium";
const celula = "px-4 py-2";
const celulaNumero = "px-4 py-2 text-right tabular-nums";

function baixarCsv(resultado: ResultadoInadimplencia) {
  const blob = new Blob([csvInadimplencia(resultado)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `inadimplencia-mimo-${resultado.periodo.de}-a-${resultado.periodo.ate}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function Indicador({ titulo, valor, detalhe }: { titulo: string; valor: string; detalhe: string }) {
  return (
    <div className="rounded-xl bg-muted/60 px-4 py-3">
      <dt className="text-xs text-muted-foreground">{titulo}</dt>
      <dd className="mt-1 font-display text-2xl tabular-nums">{valor}</dd>
      <dd className="mt-1 text-xs text-muted-foreground">{detalhe}</dd>
    </div>
  );
}

const titulos = (n: number) => `${n.toLocaleString("pt-BR")} título${n === 1 ? "" : "s"}`;

function Painel({ r }: { r: ResultadoInadimplencia }) {
  const semBase = r.baseVencida.quantidade === 0;
  const [todos, setTodos] = useState(false);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Vencimentos de {dataBrIso(r.periodo.de)} a {dataBrIso(r.periodo.ate)} · posição em{" "}
          {dataBrIso(r.hoje)} · {titulos(r.titulosLidos)} lidos no Omie
        </p>
        <Button variant="outline" onClick={() => baixarCsv(r)}>
          <Download /> Exportar CSV
        </Button>
      </div>
      {r.avisos.length > 0 && (
        <ul
          role="status"
          className="space-y-1 rounded-xl border border-accent-foreground/20 bg-accent/60 px-4 py-3 text-sm"
        >
          {r.avisos.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}
      {r.total.quantidade === 0 && r.cancelados.quantidade === 0 ? (
        <MimoAviso>Nenhum título com vencimento neste período foi encontrado no Omie.</MimoAviso>
      ) : (
        <>
          <dl className={cn(mimoCartao, "grid gap-3 sm:grid-cols-2 xl:grid-cols-3")}>
            <Indicador
              titulo="Índice de inadimplência (valor)"
              valor={percentualBr(r.indiceValor)}
              detalhe={
                semBase
                  ? "Nenhum título vencido no período."
                  : `${reais(r.vencidoAberto.valor)} em aberto de ${reais(r.baseVencida.valor)} vencidos`
              }
            />
            <Indicador
              titulo="Índice de inadimplência (títulos)"
              valor={percentualBr(r.indiceQuantidade)}
              detalhe={
                semBase
                  ? "Nenhum título vencido no período."
                  : `${titulos(r.vencidoAberto.quantidade)} em aberto de ${titulos(r.baseVencida.quantidade)} vencidos`
              }
            />
            <Indicador
              titulo="Vencido em aberto"
              valor={reais(r.vencidoAberto.valor)}
              detalhe={titulos(r.vencidoAberto.quantidade)}
            />
            <Indicador
              titulo="A receber (a vencer)"
              valor={reais(r.aVencer.valor)}
              detalhe={`${titulos(r.aVencer.quantidade)} com vencimento a partir de hoje`}
            />
            <Indicador
              titulo="Recebido"
              valor={reais(r.recebido.valor)}
              detalhe={titulos(r.recebido.quantidade)}
            />
            <Indicador
              titulo="Total do período"
              valor={reais(r.total.valor)}
              detalhe={`${titulos(r.total.quantidade)} · ${titulos(r.cancelados.quantidade)} cancelado(s) excluído(s) (${reais(r.cancelados.valor)})`}
            />
          </dl>

          <section aria-labelledby="inad-faixas" className="space-y-2">
            <h2 id="inad-faixas" className="text-lg">
              Vencido em aberto por faixa de atraso
            </h2>
            <div className={tabela}>
              <table className="w-full text-left text-sm">
                <thead className={cabecalhoTabela}>
                  <tr>
                    <th scope="col" className={celula}>
                      Faixa
                    </th>
                    <th scope="col" className="px-4 py-2 text-right">
                      Valor
                    </th>
                    <th scope="col" className="px-4 py-2 text-right">
                      Títulos
                    </th>
                    <th scope="col" className="px-4 py-2 text-right">
                      % do vencido em aberto
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {r.faixas.map((f) => (
                    <tr key={f.id} className="border-t border-border">
                      <td className={celula}>{f.rotulo}</td>
                      <td className={celulaNumero}>{reais(f.valor)}</td>
                      <td className={celulaNumero}>{f.quantidade}</td>
                      <td className={celulaNumero}>
                        {r.vencidoAberto.valor
                          ? percentualBr(
                              Math.round((f.valor * 10000) / r.vencidoAberto.valor) / 100,
                            )
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="inad-clientes" className="space-y-2">
            <h2 id="inad-clientes" className="text-lg">
              Clientes com maior valor vencido em aberto
            </h2>
            {r.clientes.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum cliente inadimplente no período.
              </p>
            ) : (
              <div className={tabela}>
                <table className="w-full text-left text-sm">
                  <thead className={cabecalhoTabela}>
                    <tr>
                      <th scope="col" className={celula}>
                        #
                      </th>
                      <th scope="col" className={celula}>
                        Cliente
                      </th>
                      <th scope="col" className="px-4 py-2 text-right">
                        Vencido em aberto
                      </th>
                      <th scope="col" className="px-4 py-2 text-right">
                        Títulos
                      </th>
                      <th scope="col" className="px-4 py-2 text-right">
                        Maior atraso
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(todos ? r.clientes : r.clientes.slice(0, MAX_CLIENTES_TELA)).map((c, i) => (
                      <tr key={c.cliente} className="border-t border-border">
                        <td className="px-4 py-2 tabular-nums text-muted-foreground">{i + 1}</td>
                        <td className={celula}>{nomeCliente(c)}</td>
                        <td className={celulaNumero}>{reais(c.valor)}</td>
                        <td className={celulaNumero}>{c.quantidade}</td>
                        <td className={celulaNumero}>{c.maiorAtraso} dias</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {r.clientes.length > MAX_CLIENTES_TELA && (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-xs text-muted-foreground">
                  Exibindo {todos ? r.clientes.length : MAX_CLIENTES_TELA} de {r.clientes.length}{" "}
                  clientes.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  aria-expanded={todos}
                  onClick={() => setTodos(!todos)}
                >
                  {todos ? `Mostrar só os ${MAX_CLIENTES_TELA} primeiros` : "Mostrar todos"}
                </Button>
              </div>
            )}
          </section>

          <section aria-labelledby="inad-vendedores" className="space-y-2">
            <h2 id="inad-vendedores" className="text-lg">
              Por vendedor (cadastro do Omie)
            </h2>
            {r.vendedores.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum título vencido no período.</p>
            ) : (
              <div className={tabela}>
                <table className="w-full text-left text-sm">
                  <thead className={cabecalhoTabela}>
                    <tr>
                      <th scope="col" className={celula}>
                        Vendedor
                      </th>
                      <th scope="col" className="px-4 py-2 text-right">
                        Vencido no período
                      </th>
                      <th scope="col" className="px-4 py-2 text-right">
                        Em aberto
                      </th>
                      <th scope="col" className="px-4 py-2 text-right">
                        Índice (valor)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.vendedores.map((v) => (
                      <tr key={v.vendedor ?? "sem"} className="border-t border-border">
                        <td className={celula}>{nomeVendedor(v)}</td>
                        <td className={celulaNumero}>{reais(v.vencidoValor)}</td>
                        <td className={celulaNumero}>
                          {reais(v.emAbertoValor)} · {titulos(v.emAbertoQuantidade)}
                        </td>
                        <td className={celulaNumero}>{percentualBr(v.indiceValor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
      <MimoRecolhivel titulo="Como o índice é calculado">
        <p className="text-muted-foreground">
          Índice = valor (ou quantidade) dos títulos vencidos no período ainda sem baixa no Omie ÷
          valor (ou quantidade) de todos os títulos vencidos no período, sem cancelados. Títulos que
          vencem hoje ainda não contam como vencidos. Baixas parciais não são descontadas: o título
          conta pelo valor do documento até ser baixado. Consulta somente leitura; nada é alterado
          no Omie.
        </p>
      </MimoRecolhivel>
    </div>
  );
}

export function MimoInadimplenciaPage() {
  const consultar = useServerFn(consultarInadimplenciaMimo);
  const consultarNomes = useServerFn(nomesClientesInadimplenciaMimo);
  const [rascunho, setRascunho] = useState<PeriodoInadimplencia>(() => periodoPadrao());
  const [periodo, setPeriodo] = useState<PeriodoInadimplencia>(rascunho);
  const [erroPeriodo, setErroPeriodo] = useState("");
  // Uma leitura do Omie serve a todos os períodos: trocar as datas recalcula aqui, sem nova
  // consulta (leituras repetidas em sequência são bloqueadas pelo Omie).
  const consulta = useQuery({
    queryKey: ["mimo-inadimplencia"],
    queryFn: () => consultar({ data: periodo }),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const base = consulta.data?.disponivel ? consulta.data.base : undefined;
  const semNomes = useMemo(
    () =>
      base ? clientesSemNome(resultadoDaBase(base, periodo), base.nomes) : [],
    [base, periodo],
  );
  const nomesExtras = useQuery({
    queryKey: ["mimo-inadimplencia-nomes", semNomes.join(",")],
    queryFn: () => consultarNomes({ data: { codigos: semNomes } }),
    enabled: semNomes.length > 0,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const resultado = useMemo(() => {
    if (!consulta.data?.disponivel) return null;
    if (!base) return consulta.data.resultado;
    const servidor = consulta.data.resultado;
    const r =
      servidor.periodo.de === periodo.de && servidor.periodo.ate === periodo.ate
        ? servidor
        : resultadoDaBase(base, periodo);
    return {
      ...r,
      clientes: r.clientes.map((c) => ({
        ...c,
        nome: c.nome ?? nomesExtras.data?.[String(c.cliente)] ?? null,
      })),
    };
  }, [consulta.data, base, periodo, nomesExtras.data]);
  return (
    <section className="mx-auto max-w-6xl space-y-6 p-4 md:p-8" aria-labelledby="inad-titulo">
      <MimoCabecalho
        id="inad-titulo"
        faixa="Gestão"
        titulo="Inadimplência"
        icon={Wallet}
        descricao="Índice de inadimplência do comercial interno a partir das contas a receber do Omie, pelo vencimento dos títulos."
      />
      <MimoCreditoConsulta />
      <form
        className={cn(mimoCartao, "flex flex-wrap items-end gap-3")}
        onSubmit={(e) => {
          e.preventDefault();
          const r = periodoInadimplenciaSchema.safeParse(rascunho);
          if (!r.success) {
            setErroPeriodo(r.error.issues[0]?.message ?? "Período inválido.");
            return;
          }
          setErroPeriodo("");
          setPeriodo(r.data);
        }}
      >
        <label className="grid gap-1 text-sm">
          Vencimento de
          <Input
            type="date"
            value={rascunho.de}
            onChange={(e) => setRascunho({ ...rascunho, de: e.target.value })}
          />
        </label>
        <label className="grid gap-1 text-sm">
          até
          <Input
            type="date"
            value={rascunho.ate}
            onChange={(e) => setRascunho({ ...rascunho, ate: e.target.value })}
          />
        </label>
        <Button disabled={consulta.isFetching}>Consultar</Button>
        {base && (
          <Button
            type="button"
            variant="outline"
            disabled={consulta.isFetching}
            title="Lê de novo as contas a receber no Omie"
            onClick={() => void consulta.refetch()}
          >
            <RefreshCw aria-hidden="true" className="size-4" /> Atualizar do Omie
          </Button>
        )}
      </form>
      {erroPeriodo && (
        <MimoAviso tom="erro" role="alert">
          {erroPeriodo}
        </MimoAviso>
      )}
      {consulta.isFetching ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Consultando
          contas a receber no Omie…
        </p>
      ) : consulta.isError ? (
        <div role="alert" className={cn(mimoCartao, "space-y-3 text-sm")}>
          <p className="text-destructive">
            {consulta.error instanceof Error && consulta.error.message
              ? consulta.error.message
              : "Não foi possível consultar o Omie."}
          </p>
          <p className="text-muted-foreground">Nenhum indicador foi calculado.</p>
          <Button variant="outline" onClick={() => void consulta.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : consulta.data && !consulta.data.disponivel ? (
        <MimoAviso tom="atencao">{consulta.data.mensagem}</MimoAviso>
      ) : resultado ? (
        <Painel r={resultado} />
      ) : null}
    </section>
  );
}
