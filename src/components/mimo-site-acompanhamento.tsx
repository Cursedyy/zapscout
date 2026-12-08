import { Fragment, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MimoAviso } from "@/components/mimo-ui";
import {
  CHAVE_METAS_INDICADORES,
  MimoMetasIndicadores,
  type MetasDoMes,
} from "@/components/mimo-metas-indicadores";
import type { DiaSite } from "@/lib/mimo-dashboard-canais";
import {
  CAMPOS_METAS_SITE,
  LANCAMENTOS_SITE,
  chaveLancamentoSite,
  montarAcompanhamentoSite,
  type LinhaSite,
} from "@/lib/mimo-dashboard-site";
import { lerCampoMeta, textoCampoMeta } from "@/lib/mimo-metas-indicadores";
import {
  consultarMetasIndicadores,
  salvarMetasIndicadores,
} from "@/lib/mimo-metas-indicadores.functions";

const moeda = (v: number | null) =>
  v === null
    ? "—"
    : (Math.round(v) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inteiro = (v: number | null) => (v === null ? "—" : v.toLocaleString("pt-BR"));
const porcento = (v: number | null) =>
  v === null ? "—" : `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const vezes = (v: number | null) =>
  v === null ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DIAS = ["dom.", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb."];
const diaSemana = (data: string) => DIAS[new Date(`${data}T00:00:00Z`).getUTCDay()];
const diaMes = (data: string) => `${data.slice(8)}/${data.slice(5, 7)}`;
const nomeMes = (mes: string) =>
  new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${mes}-01T00:00:00Z`),
  );

/** Colunas da planilha modelo, na ordem dela. `previsto` aparece também nos dias que ainda não chegaram. */
type Coluna = { rotulo: string; texto: (l: LinhaSite) => string; previsto?: boolean; delta?: boolean };
const GRUPOS: { rotulo: string; colunas: Coluna[] }[] = [
  {
    rotulo: "Faturamento · R$",
    colunas: [
      { rotulo: "Orçado", texto: (l) => moeda(l.orcado), previsto: true },
      { rotulo: "Realizado", texto: (l) => moeda(l.realizado) },
      { rotulo: "Cob.%", texto: (l) => porcento(l.cobertura) },
      {
        rotulo: "Delta",
        texto: (l) =>
          l.delta === null ? "—" : `${l.delta > 0 ? "+" : l.delta < 0 ? "−" : ""}${moeda(Math.abs(l.delta))}`,
        delta: true,
      },
    ],
  },
  {
    rotulo: "Mídia",
    colunas: [
      { rotulo: "Investimento", texto: (l) => moeda(l.investimento) },
      { rotulo: "Cliques no link", texto: (l) => inteiro(l.cliques) },
    ],
  },
  {
    rotulo: "Funil do site",
    colunas: [
      { rotulo: "Visitas", texto: (l) => inteiro(l.visitas) },
      { rotulo: "Adição ao carrinho", texto: (l) => inteiro(l.carrinho) },
      { rotulo: "Checkouts iniciados", texto: (l) => inteiro(l.checkouts) },
      { rotulo: "Pedidos concluídos", texto: (l) => inteiro(l.pedidos) },
    ],
  },
  {
    rotulo: "Taxas",
    colunas: [
      { rotulo: "Tx Conversão", texto: (l) => porcento(l.txConversao) },
      { rotulo: "Conversão do checkout", texto: (l) => porcento(l.txCheckout) },
      { rotulo: "Tx adição ao carrinho", texto: (l) => porcento(l.txCarrinho) },
    ],
  },
  {
    rotulo: "Resultado",
    colunas: [
      { rotulo: "CPA", texto: (l) => moeda(l.cpa) },
      { rotulo: "Ticket médio", texto: (l) => moeda(l.ticket) },
      { rotulo: "ROI simplificado", texto: (l) => porcento(l.roi) },
      { rotulo: "ROAS", texto: (l) => vezes(l.roas) },
    ],
  },
];

const celula = "px-3 py-1.5 text-right tabular-nums whitespace-nowrap";
const divisa = "border-l border-border";
const linhaTotal = "border-t border-border bg-muted/60 font-medium";
const primeiraColuna = "sticky left-0 px-3 py-1.5 text-left font-normal whitespace-nowrap";

function Celulas({ linha, futuro }: { linha: LinhaSite; futuro?: boolean }) {
  return (
    <>
      {GRUPOS.map((g) =>
        g.colunas.map((c, i) => (
          <td
            key={c.rotulo}
            className={cn(
              celula,
              i === 0 && divisa,
              c.rotulo === "Realizado" && "font-medium",
              c.delta && !futuro && linha.delta !== null && linha.delta < 0 && "text-destructive",
              c.delta && !futuro && linha.delta !== null && linha.delta > 0 && "text-success",
            )}
          >
            {futuro && !c.previsto ? "—" : c.texto(linha)}
          </td>
        )),
      )}
    </>
  );
}

/** Diálogo "Lançar dados do dia": grava só as chaves daquele dia, com a versão lida junto com os valores. */
function LancarDia({ dia, dados, aoFechar }: { dia: string; dados: MetasDoMes; aoFechar: () => void }) {
  const salvar = useServerFn(salvarMetasIndicadores);
  const qc = useQueryClient();
  const [versao] = useState(dados.versao);
  const [textos, setTextos] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      LANCAMENTOS_SITE.map((c) => [c.chave, textoCampoMeta(dados.metas[chaveLancamentoSite(c.chave, dia)], c.tipo)]),
    ),
  );
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const metas: Record<string, number | null> = {};
    for (const campo of LANCAMENTOS_SITE) {
      const valor = lerCampoMeta(textos[campo.chave] ?? "", campo.tipo);
      if (valor === undefined) {
        setErro(
          `Confira "${campo.rotulo}": use ${campo.tipo === "moeda" ? "um valor como 1.500,00" : "um número inteiro"}.`,
        );
        return;
      }
      metas[chaveLancamentoSite(campo.chave, dia)] = valor;
    }
    setSalvando(true);
    setErro(null);
    try {
      await salvar({ data: { competencia: dados.competencia, versao, metas } });
      toast.success("Lançamento salvo");
      aoFechar();
    } catch (falha) {
      setErro(falha instanceof Error && falha.message ? falha.message : "Não foi possível salvar o lançamento.");
    } finally {
      setSalvando(false);
      // Também na falha: se outra pessoa mexeu nas metas do mês, reabrir o diálogo já traz a versão nova.
      void qc.invalidateQueries({ queryKey: [CHAVE_METAS_INDICADORES] });
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !salvando && aoFechar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            Lançar dados do dia · {diaMes(dia)} {diaSemana(dia)}
          </DialogTitle>
          <DialogDescription>
            Números que ainda não chegam por integração. Deixe em branco o que não foi apurado.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={enviar} className="space-y-3">
          {LANCAMENTOS_SITE.map((campo) => (
            <div key={campo.chave} className="grid grid-cols-[1fr_9rem] items-center gap-3">
              <Label htmlFor={`lancar-${campo.chave}`} className="text-sm font-normal">
                {campo.rotulo}
              </Label>
              <Input
                id={`lancar-${campo.chave}`}
                inputMode={campo.tipo === "moeda" ? "decimal" : "numeric"}
                placeholder={campo.tipo === "moeda" ? "R$ 0,00" : "0"}
                className="text-right tabular-nums"
                value={textos[campo.chave] ?? ""}
                onChange={(e) => setTextos((t) => ({ ...t, [campo.chave]: e.target.value }))}
              />
            </div>
          ))}
          {erro && (
            <MimoAviso tom="erro" role="alert">
              {erro}
            </MimoAviso>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={aoFechar} disabled={salvando}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando}>
              {salvando ? "Salvando…" : "Salvar lançamento"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Acompanhamento diário do Site no formato da planilha modelo (dez/2026): um dia por linha, totais por
 * semana e do mês. Realizado e pedidos vêm da loja (`dias`); orçado e lançamentos manuais, das metas do mês.
 */
export function MimoSiteAcompanhamento({ mes, hoje, dias }: { mes: string; hoje: string; dias: DiaSite[] }) {
  const consultar = useServerFn(consultarMetasIndicadores);
  const competencia = `${mes}-01`;
  const metas = useQuery({
    queryKey: [CHAVE_METAS_INDICADORES, "site", competencia],
    queryFn: () => consultar({ data: { competencia } }),
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const [lancando, setLancando] = useState<string | null>(null);
  const tabela = useMemo(
    () => montarAcompanhamentoSite(mes, dias, metas.data?.metas ?? {}),
    [mes, dias, metas.data],
  );
  const podeLancar = !!metas.data && metas.data.podeEditar && !metas.data.migracaoPendente;

  return (
    <section className="space-y-3" aria-labelledby="site-dias">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="site-dias" className="font-display text-lg">
          Acompanhamento diário · {nomeMes(mes)}
        </h2>
        {metas.data && !metas.data.migracaoPendente && (
          <MimoMetasIndicadores
            dados={metas.data}
            campos={CAMPOS_METAS_SITE}
            descricao="Meta de faturamento do site no mês; o orçado de cada dia é a meta dividida pelos dias do mês. Continua nos meses seguintes até você mudar."
          />
        )}
      </div>
      {metas.data?.migracaoPendente && (
        <MimoAviso tom="atencao">
          Orçado e lançamentos manuais (investimento, cliques, visitas, carrinho e checkouts) dependem da
          migração de metas dos indicadores, que ainda não foi aplicada. Por enquanto a tabela mostra só o que
          vem da loja.
        </MimoAviso>
      )}
      {metas.isError && (
        <MimoAviso tom="atencao" role="alert">
          Não foi possível carregar o orçado e os lançamentos manuais; a tabela mostra só o que vem da loja.{" "}
          <Button variant="link" onClick={() => void metas.refetch()}>
            Tentar novamente
          </Button>
        </MimoAviso>
      )}
      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <caption className="sr-only">Acompanhamento do site por dia em {nomeMes(mes)}</caption>
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              <th scope="col" rowSpan={2} className="sticky left-0 bg-muted px-3 py-2 text-left font-medium">
                Data
              </th>
              {GRUPOS.map((g) => (
                <th
                  key={g.rotulo}
                  scope="colgroup"
                  colSpan={g.colunas.length}
                  className="border-l border-border px-3 py-2 text-center font-medium"
                >
                  {g.rotulo}
                </th>
              ))}
            </tr>
            <tr>
              {GRUPOS.map((g) =>
                g.colunas.map((c, i) => (
                  <th
                    key={c.rotulo}
                    scope="col"
                    className={cn("px-3 py-1.5 text-right font-medium whitespace-nowrap", i === 0 && divisa)}
                  >
                    {c.rotulo}
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {tabela.semanas.map((semana) => (
              <Fragment key={semana.numero}>
                {semana.dias.map((d) => (
                  <tr
                    key={d.data}
                    className={cn(
                      "border-t border-border",
                      d.data > hoje && "text-muted-foreground",
                      d.data === hoje && "bg-primary/5",
                    )}
                  >
                    <th scope="row" className={cn(primeiraColuna, d.data === hoje ? "bg-secondary" : "bg-card")}>
                      <span className="flex items-center justify-between gap-2">
                        <span>
                          <span className="tabular-nums">{diaMes(d.data)}</span>{" "}
                          <span className="text-xs text-muted-foreground">{diaSemana(d.data)}</span>
                        </span>
                        {podeLancar && d.data <= hoje && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-6"
                            aria-label={`Lançar dados de ${diaMes(d.data)}`}
                            title="Lançar dados do dia"
                            onClick={() => setLancando(d.data)}
                          >
                            <Pencil aria-hidden="true" className="size-3.5" />
                          </Button>
                        )}
                      </span>
                    </th>
                    <Celulas linha={d} futuro={d.data > hoje} />
                  </tr>
                ))}
                <tr className={linhaTotal}>
                  <th scope="row" className={cn(primeiraColuna, "bg-muted font-medium")}>
                    Total · S{semana.numero}
                  </th>
                  <Celulas linha={semana.total} futuro={semana.dias[0].data > hoje} />
                </tr>
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr className={cn(linhaTotal, "border-t-2")}>
              <th scope="row" className={cn(primeiraColuna, "bg-muted font-semibold")}>
                Total do mês
              </th>
              <Celulas linha={tabela.total} />
            </tr>
          </tfoot>
        </table>
      </div>
      {lancando && metas.data && (
        <LancarDia key={lancando} dia={lancando} dados={metas.data} aoFechar={() => setLancando(null)} />
      )}
    </section>
  );
}
