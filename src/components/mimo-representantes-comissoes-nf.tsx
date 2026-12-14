import { Fragment, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  MimoAviso,
  MimoIndicador,
  MimoRecolhivel,
  MimoSelo,
  mimoCampo,
  mimoCartao,
  type MimoTom,
} from "@/components/mimo-ui";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  centavosParaReais,
  formatarBps,
  periodoRepresentantesSchema,
  type PeriodoRepresentantes,
  type RepresentanteComercial,
} from "@/lib/mimo-representantes-comerciais";
import {
  ROTULO_ENTREGA,
  ROTULO_RECEBIMENTO,
  ROTULO_STATUS_COMISSAO,
  agendaPagamentos,
  csvComissoesNf,
  dataPagamentoParcela,
  datasPagamento,
  filtrarComissoesNf,
  hojeSaoPaulo,
  montarComissoesNf,
  periodoPadraoComissoes,
  totaisComissoesNf,
  type LancamentoComissaoNf,
  type LancamentoParcela,
  type LinhaComissaoNf,
  type StatusComissao,
  type VinculoVendedorOmie,
} from "@/lib/mimo-representantes-comissoes-nf";
import {
  comissoesNfOmieRepresentantes,
  lancamentosComissoesNf,
  salvarLancamentoComissaoNf,
  vincularVendedorOmie,
} from "@/lib/mimo-representantes-comerciais.functions";

const CHAVE = ["mimo-representantes-comerciais", "comissoes-nf"] as const;
const chaveOmie = (p: PeriodoRepresentantes) => [...CHAVE, "omie", p] as const;
const CHAVE_LANC = [...CHAVE, "lancamentos"] as const;
const OMIE_FRESCO = 5 * 60_000;
const POR_PAGINA = 30;

const TABELA =
  "overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]";
const br = (iso: string | null | undefined) => (iso ? iso.split("-").reverse().join("/") : "—");

const TOM_STATUS: Record<StatusComissao, MimoTom> = {
  paga: "ativo",
  a_pagar: "ativo",
  programada: "neutro",
  retida: "erro",
  sem_vencimento: "atencao",
};

function baixarCsv(conteudo: string, nome: string) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

type Lancamentos = Awaited<ReturnType<typeof lancamentosComissoesNf>>;

/**
 * Aba "Clientes e comissões" no modelo da planilha Gestão Executiva | Representantes:
 * uma linha por NF de venda do Omie feita por representante (vendedor do pedido no Omie), com a
 * comissão aberta por parcela (cada uma paga no dia 10 do mês seguinte ao seu vencimento).
 */
export function ClientesComissoesNf({
  representantes,
}: {
  representantes: Pick<RepresentanteComercial, "id" | "nome" | "comissao_bps" | "ativo">[];
}) {
  const qc = useQueryClient();
  const [rascunho, setRascunho] = useState<PeriodoRepresentantes>(() => periodoPadraoComissoes());
  const [periodo, setPeriodo] = useState<PeriodoRepresentantes>(rascunho);
  const [rep, setRep] = useState("");
  const [status, setStatus] = useState<StatusComissao | "">("");
  const [busca, setBusca] = useState("");
  const [vencDe, setVencDe] = useState("");
  const [vencAte, setVencAte] = useState("");
  const [pagamento, setPagamento] = useState("");
  const [pagina, setPagina] = useState(1);
  const [editar, setEditar] = useState<LinhaComissaoNf | null>(null);
  const valido = periodoRepresentantesSchema.safeParse(rascunho);

  // Uma consulta ao abrir a aba; depois só em "Consultar" (o Omie bloqueia consultas repetidas).
  const omie = useQuery({
    queryKey: chaveOmie(periodo),
    queryFn: () => comissoesNfOmieRepresentantes({ data: periodo }),
    staleTime: OMIE_FRESCO,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const lanc = useQuery({
    queryKey: CHAVE_LANC,
    queryFn: () => lancamentosComissoesNf() as Promise<Lancamentos>,
  });
  const dados = omie.data?.disponivel ? omie.data.dados : null;
  const hoje = hojeSaoPaulo();
  const resultado = useMemo(
    () =>
      dados && lanc.data
        ? montarComissoesNf({
            dados,
            representantes,
            vinculos: lanc.data.vinculos,
            lancamentos: lanc.data.lancamentos,
            hoje,
          })
        : null,
    [dados, lanc.data, representantes, hoje],
  );
  const linhas = useMemo(() => resultado?.linhas ?? [], [resultado]);
  const filtradas = useMemo(
    () =>
      filtrarComissoesNf(linhas, {
        representanteId: rep,
        status,
        busca,
        vencimentoDe: vencDe,
        vencimentoAte: vencAte,
        pagamento,
      }),
    [linhas, rep, status, busca, vencDe, vencAte, pagamento],
  );
  const opcoesPagamento = useMemo(() => datasPagamento(linhas), [linhas]);
  const filtrando = Boolean(rep || status || busca.trim() || vencDe || vencAte || pagamento);
  const total = totaisComissoesNf(filtradas);
  const agenda = agendaPagamentos(filtradas).filter((a) => a.data >= hoje.slice(0, 8) + "01");
  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const atual = Math.min(pagina, paginas);
  const ordenados = useMemo(
    () => [...representantes].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [representantes],
  );

  async function consultar() {
    if (!valido.success) return;
    const p = valido.data;
    setPeriodo(p);
    setPagina(1);
    try {
      await qc.fetchQuery({
        queryKey: chaveOmie(p),
        queryFn: () => comissoesNfOmieRepresentantes({ data: p }),
        staleTime: OMIE_FRESCO,
        retry: false,
      });
    } catch {
      // O erro aparece pelo estado da consulta.
    }
  }
  const filtrar = (f: () => void) => {
    f();
    setPagina(1);
  };

  return (
    <section aria-label="Clientes e comissões por nota fiscal" className="space-y-4">
      <div className={cn(mimoCartao, "flex flex-wrap items-end gap-3")}>
        <label className="text-sm">
          Faturamento de
          <Input
            type="date"
            aria-label="Data inicial do faturamento"
            value={rascunho.de}
            onChange={(e) => setRascunho((p) => ({ ...p, de: e.target.value }))}
          />
        </label>
        <label className="text-sm">
          Até
          <Input
            type="date"
            aria-label="Data final do faturamento"
            value={rascunho.ate}
            onChange={(e) => setRascunho((p) => ({ ...p, ate: e.target.value }))}
          />
        </label>
        <Button disabled={!valido.success || omie.isFetching} onClick={consultar}>
          Consultar
        </Button>
        <Button
          variant="outline"
          disabled={!filtradas.length}
          onClick={() =>
            baixarCsv(
              csvComissoesNf(filtradas),
              `comissoes-representantes-${periodo.de}-${periodo.ate}.csv`,
            )
          }
        >
          Exportar CSV
        </Button>
        {!valido.success && (
          <MimoAviso tom="erro" role="alert" className="basis-full">
            {valido.error.issues[0]?.message}
          </MimoAviso>
        )}
      </div>

      <MimoRecolhivel titulo="De onde vem cada coluna e regra de pagamento">
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>
            Uma linha por NF-e de venda do Omie (saída, finalidade normal, autorizada) cujo pedido
            tem como vendedor um vendedor do Omie vinculado ao representante (quadro “Vendedores do
            Omie”, abaixo).
          </li>
          <li>
            Do Omie: data de faturamento (emissão), Nº NF, cliente, valor total dos produtos (menos
            descontos; sem frete, IPI ou ST), prazo e vencimentos (contas a receber), recebimento e
            se o pedido foi marcado como devolvido.
          </li>
          <li>
            Lançados no painel (o Omie não tem): data de carregamento (sem lançamento, vale a data
            de saída da NF), data de entrega, valor devolvido e, por parcela, recebimento confirmado
            e data em que a comissão foi paga.
          </li>
          <li>Comissão = (valor dos produtos − devolução) × % do representante.</li>
          <li>
            Pagamento sempre no{" "}
            <strong>dia 10 do mês seguinte ao vencimento de cada parcela</strong>, com a venda
            parcelada ou em parcela única. A comissão da NF é dividida pelas parcelas, na proporção
            do valor de cada uma.
          </li>
          <li>
            Para liberar a parte de uma parcela: entrega realizada integralmente, aquela parcela
            recebida e devolução (se houver) com o valor informado. Chegado o dia 10: “A pagar” se
            tudo estiver concluído; senão “Retida”, com o que falta.
          </li>
        </ul>
      </MimoRecolhivel>

      {lanc.data && !lanc.data.habilitado && (
        <MimoAviso tom="atencao" role="status">
          Os vínculos de vendedores e os lançamentos por NF ainda não estão habilitados no banco
          (migração pendente: mimo-representantes-comissoes-nf.sql). Sem eles, nenhuma NF aparece
          como de representante.
        </MimoAviso>
      )}
      {lanc.data?.habilitado && !lanc.data.parcelasHabilitadas && (
        <MimoAviso tom="atencao" role="status">
          As datas e os valores já seguem cada parcela, mas lançar recebimento e pagamento por
          parcela ainda não está habilitado no banco (migração pendente:
          mimo-representantes-comissoes-parcelas.sql). Até lá, esses dois lançamentos valem para a
          NF inteira.
        </MimoAviso>
      )}
      {lanc.isError && (
        <MimoAviso tom="erro" role="alert">
          {lanc.error.message}
        </MimoAviso>
      )}
      {omie.isFetching ? (
        <MimoAviso role="status">
          Consultando notas, pedidos e contas a receber no Omie… pode levar alguns segundos.
        </MimoAviso>
      ) : omie.isError ? (
        <MimoAviso tom="erro" role="alert">
          {omie.error.message}
        </MimoAviso>
      ) : omie.data && !omie.data.disponivel ? (
        <MimoAviso tom="atencao" role="alert">
          {omie.data.mensagem}
        </MimoAviso>
      ) : null}
      {dados?.avisos.map((a) => (
        <MimoAviso key={a} tom="atencao" role="status">
          {a}
        </MimoAviso>
      ))}

      {resultado && !omie.isFetching && (
        <>
          <p className="text-sm font-medium">
            NF emitidas de {br(dados!.periodo.de)} a {br(dados!.periodo.ate)}
          </p>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <MimoIndicador rotulo="Valor TT produtos" valor={centavosParaReais(total.produtos)} />
            <MimoIndicador rotulo="Comissão total" valor={centavosParaReais(total.comissao)} />
            <MimoIndicador rotulo="A pagar" valor={centavosParaReais(total.porStatus.a_pagar)} />
            <MimoIndicador rotulo="Retida" valor={centavosParaReais(total.porStatus.retida)} />
            <MimoIndicador
              rotulo="Programada"
              valor={centavosParaReais(total.porStatus.programada)}
            />
            <MimoIndicador rotulo="Paga" valor={centavosParaReais(total.porStatus.paga)} />
          </div>
          {agenda.length > 0 && (
            <div className={cn(mimoCartao, "text-sm")}>
              <p className="font-medium">Próximos pagamentos (dia 10)</p>
              <ul className="mt-2 space-y-1">
                {agenda.map((a) => (
                  <li key={a.data} className="flex flex-wrap gap-x-3 tabular-nums">
                    <span className="font-medium">{br(a.data)}</span>
                    <span>
                      {centavosParaReais(a.comissao)} em {a.parcelas}{" "}
                      {a.parcelas === 1 ? "parcela" : "parcelas"}
                    </span>
                    <span className="text-muted-foreground">
                      liberado até agora: {centavosParaReais(a.liberadas)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <div className={cn(mimoCartao, "flex flex-wrap items-end gap-3")}>
        <label className="text-sm">
          Representante
          <select
            aria-label="Filtrar por representante"
            className={cn(mimoCampo, "block")}
            value={rep}
            onChange={(e) => filtrar(() => setRep(e.target.value))}
          >
            <option value="">Todos</option>
            {ordenados.map((r) => (
              <option key={r.id} value={r.id}>
                {r.nome}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Status da comissão
          <select
            aria-label="Filtrar por status da comissão"
            className={cn(mimoCampo, "block")}
            value={status}
            onChange={(e) => filtrar(() => setStatus(e.target.value as StatusComissao | ""))}
          >
            <option value="">Todos</option>
            {(Object.keys(ROTULO_STATUS_COMISSAO) as StatusComissao[]).map((s) => (
              <option key={s} value={s}>
                {ROTULO_STATUS_COMISSAO[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Buscar
          <Input
            aria-label="Buscar cliente, NF ou CNPJ"
            placeholder="Cliente, NF ou CNPJ"
            value={busca}
            onChange={(e) => filtrar(() => setBusca(e.target.value))}
          />
        </label>
        <label className="text-sm">
          Vencimento de
          <Input
            type="date"
            aria-label="Vencimento a partir de"
            value={vencDe}
            onChange={(e) => filtrar(() => setVencDe(e.target.value))}
          />
        </label>
        <label className="text-sm">
          Vencimento até
          <Input
            type="date"
            aria-label="Vencimento até"
            value={vencAte}
            onChange={(e) => filtrar(() => setVencAte(e.target.value))}
          />
        </label>
        <label className="text-sm">
          Pagamento da comissão
          <select
            aria-label="Filtrar por data de pagamento da comissão"
            className={cn(mimoCampo, "block")}
            value={pagamento}
            onChange={(e) => filtrar(() => setPagamento(e.target.value))}
          >
            <option value="">Todas</option>
            {opcoesPagamento.map((d) => (
              <option key={d} value={d}>
                {br(d)}
              </option>
            ))}
          </select>
        </label>
        {filtrando && (
          <Button
            variant="ghost"
            className="self-end"
            onClick={() =>
              filtrar(() => {
                setRep("");
                setStatus("");
                setBusca("");
                setVencDe("");
                setVencAte("");
                setPagamento("");
              })
            }
          >
            Limpar filtros
          </Button>
        )}
        <p className="ml-auto self-center text-sm tabular-nums text-muted-foreground">
          {filtradas.length} NF
        </p>
      </div>

      <div className={TABELA}>
        <table aria-label="Comissões por nota fiscal" className="w-full text-left text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              {[
                "Representante",
                "Data faturamento",
                "Data carregamento",
                "Nº NF",
                "Cliente",
                "Valor TT produtos",
                "Prazo",
                "Vencimento",
                "Devolução",
                "% Comissão",
                "Comissão",
                "Data pgto comissão",
                "Status comissão",
                "Data entrega",
                "Status entrega",
                "",
              ].map((l, i) => (
                <th key={i} className="whitespace-nowrap p-3 font-medium">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtradas.slice((atual - 1) * POR_PAGINA, atual * POR_PAGINA).map((l) => {
              const n = l.parcelas.length;
              const total = l.parcelas[0].de;
              return (
                <Fragment key={l.nf}>
                  {l.parcelas.map((p, i) => (
                    <tr
                      key={p.numero}
                      className={cn("align-top", i === 0 && "border-t border-border")}
                    >
                      {i === 0 && (
                        <>
                          <td rowSpan={n} className="whitespace-nowrap p-3">
                            {l.representante}
                          </td>
                          <td rowSpan={n} className="p-3 tabular-nums">
                            {br(l.emissao)}
                          </td>
                          <td rowSpan={n} className="p-3 tabular-nums">
                            {br(l.carregamento)}
                            {l.carregamentoFonte === "nf" && (
                              <p className="text-xs text-muted-foreground">saída da NF</p>
                            )}
                          </td>
                          <td rowSpan={n} className="p-3 tabular-nums">
                            {l.numero}
                          </td>
                          <td rowSpan={n} className="min-w-48 p-3">
                            {l.cliente}
                          </td>
                          <td rowSpan={n} className="whitespace-nowrap p-3 tabular-nums">
                            {centavosParaReais(l.produtos)}
                          </td>
                          <td rowSpan={n} className="whitespace-nowrap p-3 tabular-nums">
                            {l.prazo || "—"}
                          </td>
                        </>
                      )}
                      <td className="whitespace-nowrap p-3 tabular-nums">
                        {total > 1 && (
                          <span className="mr-2 text-muted-foreground">
                            {p.numero}/{p.de}
                          </span>
                        )}
                        {br(p.vencimento)}
                        <p className="text-xs text-muted-foreground">
                          {ROTULO_RECEBIMENTO[p.recebimento]}
                        </p>
                      </td>
                      {i === 0 && (
                        <>
                          <td rowSpan={n} className="whitespace-nowrap p-3 tabular-nums">
                            {l.devolucao.centavos !== null ? (
                              centavosParaReais(l.devolucao.centavos)
                            ) : l.devolucao.omie ? (
                              <MimoSelo tom="atencao">Sim (informar valor)</MimoSelo>
                            ) : (
                              "Não"
                            )}
                          </td>
                          <td rowSpan={n} className="p-3 tabular-nums">
                            {formatarBps(l.comissaoBps)}
                            {total > 1 && (
                              <p className="whitespace-nowrap text-xs text-muted-foreground">
                                {centavosParaReais(l.comissao)} na NF
                              </p>
                            )}
                          </td>
                        </>
                      )}
                      <td className="whitespace-nowrap p-3 tabular-nums">
                        {centavosParaReais(p.comissao)}
                      </td>
                      <td className="whitespace-nowrap p-3 tabular-nums">
                        {br(dataPagamentoParcela(p))}
                        {p.pagaEm && <p className="text-xs text-muted-foreground">paga</p>}
                      </td>
                      <td className="p-3">
                        <MimoSelo tom={TOM_STATUS[p.status]} className="whitespace-nowrap">
                          {ROTULO_STATUS_COMISSAO[p.status]}
                        </MimoSelo>
                        {p.status !== "paga" && p.pendencias.length > 0 && (
                          <ul className="mt-1 max-w-56 space-y-0.5 text-xs text-muted-foreground">
                            {p.pendencias.map((x) => (
                              <li key={x}>{x}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                      {i === 0 && (
                        <>
                          <td rowSpan={n} className="p-3 tabular-nums">
                            {br(l.entrega.data)}
                          </td>
                          <td rowSpan={n} className="whitespace-nowrap p-3">
                            {ROTULO_ENTREGA[l.entrega.status]}
                          </td>
                          <td rowSpan={n} className="p-3">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={!lanc.data?.habilitado}
                              // A linha filtrada pode ter só parte das parcelas; o lançamento abre todas.
                              onClick={() => setEditar(linhas.find((x) => x.nf === l.nf) ?? l)}
                            >
                              Lançar
                            </Button>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-border bg-muted/30 font-medium">
              <td className="p-3" colSpan={5}>
                Total{filtrando ? " do filtro" : ""}: {total.notas} NF
              </td>
              <td className="whitespace-nowrap p-3 tabular-nums">
                {centavosParaReais(total.produtos)}
              </td>
              <td colSpan={4} />
              <td className="whitespace-nowrap p-3 tabular-nums">
                {centavosParaReais(total.comissao)}
              </td>
              <td colSpan={5} />
            </tr>
          </tfoot>
        </table>
        {!filtradas.length && (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {resultado
              ? "Nenhuma NF de representante no período."
              : omie.isFetching || lanc.isPending
                ? "Carregando…"
                : "Consulte o período para ver as notas."}
          </p>
        )}
      </div>
      {paginas > 1 && (
        <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
          <Button variant="outline" disabled={atual <= 1} onClick={() => setPagina(atual - 1)}>
            Anterior
          </Button>
          <span className="tabular-nums">
            Página {atual} de {paginas}
          </span>
          <Button
            variant="outline"
            disabled={atual >= paginas}
            onClick={() => setPagina(atual + 1)}
          >
            Próxima
          </Button>
        </div>
      )}

      {resultado && (
        <VendedoresOmie
          vendedores={dados!.vendedores}
          semVinculo={resultado.vendedoresSemVinculo}
          semVendedor={resultado.semVendedor}
          semPedido={resultado.semPedido}
          vinculos={lanc.data?.vinculos ?? []}
          representantes={ordenados.filter((r) => r.ativo)}
          habilitado={Boolean(lanc.data?.habilitado)}
        />
      )}

      {editar && (
        <LancarNf
          linha={editar}
          porParcela={Boolean(lanc.data?.habilitado && lanc.data.parcelasHabilitadas)}
          fechar={() => setEditar(null)}
        />
      )}
    </section>
  );
}

// ------------------------------------------------------------------ vendedores do Omie

function VendedoresOmie(props: {
  vendedores: { codigo: number; nome: string }[];
  semVinculo: { codigo: number; nome: string; notas: number; produtos: number }[];
  semVendedor: { notas: number; produtos: number };
  semPedido: number;
  vinculos: VinculoVendedorOmie[];
  representantes: Pick<RepresentanteComercial, "id" | "nome">[];
  habilitado: boolean;
}) {
  const qc = useQueryClient();
  const vinculo = new Map(props.vinculos.map((v) => [v.omie_vendedor, v.representante_id]));
  const semVinculo = new Map(props.semVinculo.map((v) => [v.codigo, v]));
  const salvar = useMutation({
    mutationFn: (d: {
      omie_vendedor: number;
      representante_id: string | null;
      nome_omie: string;
    }) => vincularVendedorOmie({ data: d }),
    onSuccess: async () => {
      toast.success("Vínculo salvo.");
      await qc.invalidateQueries({ queryKey: CHAVE_LANC });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <MimoRecolhivel
      titulo={
        <span>
          Vendedores do Omie → representantes
          {props.semVinculo.length > 0 && (
            <MimoSelo tom="atencao" className="ml-2">
              {props.semVinculo.length} com NF sem vínculo
            </MimoSelo>
          )}
        </span>
      }
    >
      <p className="mb-3 text-sm text-muted-foreground">
        A NF entra na tabela quando o vendedor do pedido no Omie está vinculado a um representante.
        Vendedores internos (televendas) ficam sem vínculo.
        {props.semVendedor.notas > 0 &&
          ` ${props.semVendedor.notas} NF do período não têm vendedor no pedido (${centavosParaReais(props.semVendedor.produtos)}).`}
        {props.semPedido > 0 && ` ${props.semPedido} NF sem pedido encontrado no Omie.`}
      </p>
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="p-2 font-medium">Vendedor no Omie</th>
            <th className="p-2 font-medium">NF no período sem vínculo</th>
            <th className="p-2 font-medium">Representante</th>
          </tr>
        </thead>
        <tbody>
          {props.vendedores.map((v) => {
            const s = semVinculo.get(v.codigo);
            return (
              <tr key={v.codigo} className="border-t border-border">
                <td className="p-2">{v.nome}</td>
                <td className="p-2 tabular-nums">
                  {s ? `${s.notas} NF · ${centavosParaReais(s.produtos)}` : "—"}
                </td>
                <td className="p-2">
                  <select
                    aria-label={`Representante do vendedor ${v.nome}`}
                    className={mimoCampo}
                    disabled={!props.habilitado || salvar.isPending}
                    value={vinculo.get(v.codigo) ?? ""}
                    onChange={(e) =>
                      salvar.mutate({
                        omie_vendedor: v.codigo,
                        representante_id: e.target.value || null,
                        nome_omie: v.nome,
                      })
                    }
                  >
                    <option value="">Sem vínculo</option>
                    {props.representantes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.nome}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </MimoRecolhivel>
  );
}

// ------------------------------------------------------------------ lançamento por NF

const reaisParaCentavos = (s: string) => {
  const bruto = s.trim().replace(/^R\$\s*/, "");
  // "1.234,56" (pt-BR) ou "1234.56".
  const t = bruto.includes(",") ? bruto.replace(/\./g, "").replace(",", ".") : bruto;
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  return Math.round(Number(t) * 100);
};
const centavosParaCampo = (c: number | null | undefined) =>
  c === null || c === undefined ? "" : (c / 100).toFixed(2).replace(".", ",");

function LancarNf({
  linha,
  porParcela,
  fechar,
}: {
  linha: LinhaComissaoNf;
  /** O banco já guarda recebimento e pagamento por parcela. */
  porParcela: boolean;
  fechar: () => void;
}) {
  const qc = useQueryClient();
  const l: Partial<LancamentoComissaoNf> = linha.lancamento ?? {};
  const [carregamento, setCarregamento] = useState(l.data_carregamento ?? "");
  const [entrega, setEntrega] = useState(l.data_entrega ?? "");
  const [devolucao, setDevolucao] = useState(centavosParaCampo(l.devolucao_centavos));
  const [recebido, setRecebido] = useState(l.recebimento_confirmado ?? false);
  const [paga, setPaga] = useState(l.comissao_paga_em ?? "");
  const [obs, setObs] = useState(l.observacao ?? "");
  const vencimentos = linha.parcelas.flatMap((p) => (p.vencimento ? [p.vencimento] : []));
  // Tudo o que já foi lançado, inclusive de vencimentos que saíram do Omie. O que estava lançado
  // para a NF inteira vira o valor inicial de cada parcela.
  const [parcelas, setParcelas] = useState<Record<string, LancamentoParcela>>(() => ({
    ...l.parcelas,
    ...Object.fromEntries(
      vencimentos.map((v) => [
        v,
        {
          recebida: Boolean(l.parcelas?.[v]?.recebida || l.recebimento_confirmado),
          paga_em: l.parcelas?.[v]?.paga_em ?? l.comissao_paga_em ?? null,
        },
      ]),
    ),
  }));
  const mudarParcela = (v: string, m: Partial<LancamentoParcela>) =>
    setParcelas((p) => ({ ...p, [v]: { ...p[v], ...m } }));
  // Sem título no Omie não há parcela para lançar: valem os campos da NF inteira.
  const usaParcelas = porParcela && vencimentos.length > 0;
  const devolCent = reaisParaCentavos(devolucao);
  const erro = Number.isNaN(devolCent)
    ? "Valor devolvido inválido."
    : devolCent !== null && devolCent > linha.produtos
      ? "A devolução não pode passar do valor dos produtos."
      : carregamento && entrega && entrega < carregamento
        ? "A entrega não pode ser antes do carregamento."
        : null;
  const salvar = useMutation({
    mutationFn: () =>
      salvarLancamentoComissaoNf({
        data: {
          omie_nf: linha.nf,
          numero_nf: linha.numero,
          versao: l.versao ?? 0,
          data_carregamento: carregamento || null,
          data_entrega: entrega || null,
          devolucao_centavos: devolCent as number | null,
          recebimento_confirmado: usaParcelas ? false : recebido,
          comissao_paga_em: usaParcelas ? null : paga || null,
          ...(porParcela && {
            parcelas: Object.fromEntries(
              Object.entries(parcelas).filter(([, p]) => p.recebida || p.paga_em),
            ),
          }),
          observacao: obs,
        },
      }),
    onSuccess: async () => {
      toast.success(`NF ${linha.numero} atualizada.`);
      await qc.invalidateQueries({ queryKey: CHAVE_LANC });
      fechar();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const recebidoOmie = linha.parcelas.every((p) => p.recebimento === "recebido");
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            NF {linha.numero} · {linha.cliente}
          </DialogTitle>
          <DialogDescription>
            {linha.representante} · {centavosParaReais(linha.produtos)} em produtos · emitida em{" "}
            {br(linha.emissao)}. Lance aqui o que o Omie não informa.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!erro) salvar.mutate();
          }}
        >
          <label className="text-sm">
            Data de carregamento
            <Input
              type="date"
              value={carregamento}
              onChange={(e) => setCarregamento(e.target.value)}
            />
          </label>
          <label className="text-sm">
            Data de entrega ao cliente
            <Input type="date" value={entrega} onChange={(e) => setEntrega(e.target.value)} />
          </label>
          <label className="text-sm">
            Valor devolvido (R$)
            <Input
              inputMode="decimal"
              placeholder={linha.devolucao.omie ? "Devolução registrada no Omie" : "0,00"}
              value={devolucao}
              onChange={(e) => setDevolucao(e.target.value)}
            />
          </label>
          {usaParcelas ? (
            <fieldset className="space-y-2 sm:col-span-2">
              <legend className="text-sm font-medium">Parcelas</legend>
              {linha.parcelas.map((p) => {
                const v = p.vencimento!;
                const omie = p.recebimento === "recebido";
                return (
                  <div key={v} className="rounded-xl border border-border p-3 text-sm">
                    <p className="tabular-nums">
                      {p.numero}/{p.de} · vence {br(v)} · comissão {centavosParaReais(p.comissao)} ·
                      pagar em {br(p.dataPagamento)}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          aria-label={`Parcela de ${br(v)} recebida`}
                          checked={omie || parcelas[v].recebida}
                          disabled={omie}
                          onChange={(e) => mudarParcela(v, { recebida: e.target.checked })}
                        />
                        {omie ? "Recebida (baixada no Omie)" : "Confirmo o recebimento"}
                      </label>
                      <label className="flex items-center gap-2">
                        Comissão paga em
                        <Input
                          type="date"
                          className="w-auto"
                          aria-label={`Comissão da parcela de ${br(v)} paga em`}
                          value={parcelas[v].paga_em ?? ""}
                          onChange={(e) => mudarParcela(v, { paga_em: e.target.value || null })}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </fieldset>
          ) : (
            <>
              <label className="text-sm">
                {vencimentos.length > 1
                  ? "Comissão de todas as parcelas paga em"
                  : "Comissão paga em"}
                <Input type="date" value={paga} onChange={(e) => setPaga(e.target.value)} />
              </label>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  checked={recebido || recebidoOmie}
                  disabled={recebidoOmie}
                  onChange={(e) => setRecebido(e.target.checked)}
                />
                {recebidoOmie
                  ? "Valor total recebido (baixado no Omie)"
                  : "Confirmo que o valor total da NF foi recebido"}
              </label>
            </>
          )}
          {porParcela && linha.pagasSemParcela.length > 0 && (
            <fieldset className="space-y-2 text-sm sm:col-span-2">
              <legend className="font-medium">Pagas com vencimento que saiu do Omie</legend>
              <p className="text-muted-foreground">
                Passe o pagamento para a parcela certa, acima, e apague a data aqui.
              </p>
              {linha.pagasSemParcela.map((v) => (
                <label key={v} className="flex flex-wrap items-center gap-2 tabular-nums">
                  Vencimento {br(v)}, paga em
                  <Input
                    type="date"
                    className="w-auto"
                    value={parcelas[v].paga_em ?? ""}
                    onChange={(e) =>
                      mudarParcela(v, { paga_em: e.target.value || null, recebida: false })
                    }
                  />
                </label>
              ))}
            </fieldset>
          )}
          <label className="text-sm sm:col-span-2">
            Observação
            <Textarea maxLength={500} value={obs} onChange={(e) => setObs(e.target.value)} />
          </label>
          {erro && (
            <MimoAviso tom="erro" role="alert" className="sm:col-span-2">
              {erro}
            </MimoAviso>
          )}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" onClick={fechar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={Boolean(erro) || salvar.isPending}>
              Salvar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
