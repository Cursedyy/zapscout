import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Percent } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { reaisParaCentavos } from "@/lib/mimo-campanhas-codigos";
import {
  csvComissaoTime,
  FORMAS_COMISSAO,
  formatarBps,
  ROTULO_FORMA,
  ROTULO_SITUACAO,
  type TaxasComissao,
} from "@/lib/mimo-comissao-time";
import { dinheiro } from "@/lib/mimo-pedido";
import { comissaoParaBps } from "@/lib/mimo-representantes-comerciais";
import {
  salvarMetaComissaoTime,
  salvarTaxasComissaoTime,
  vendasPorVendedorMimo,
} from "@/lib/mimo-vendas-vendedor.functions";
import { cn } from "@/lib/utils";
import { MimoAviso, MimoRecolhivel } from "./mimo-ui";

const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const num = "text-right tabular-nums";
const mesBr = (mes: string) => `${mes.slice(5, 7)}/${mes.slice(0, 4)}`;
const centavosTexto = (c: number | null) =>
  c === null
    ? ""
    : (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type Dados = Awaited<ReturnType<typeof vendasPorVendedorMimo>>;

function baixarCsv(conteudo: string, nome: string) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

/** Sales per seller (including admins/managers who own orders) with the team commission by payment method. */
export function MimoVendasVendedor() {
  const fn = useServerFn(vendasPorVendedorMimo);
  const [inicio, setInicio] = useState(() => `${hoje().slice(0, 8)}01`);
  const [fim, setFim] = useState(hoje);
  const [porForma, setPorForma] = useState(false);
  const valido = !!inicio && !!fim && inicio <= fim;
  const q = useQuery({
    queryKey: ["mimo-vendas-vendedor", inicio, fim],
    queryFn: () => fn({ data: { inicio, fim } }),
    enabled: valido,
    placeholderData: keepPreviousData,
  });
  const d = q.data;
  const linhas = d?.linhas ?? [];
  const soma = linhas.reduce(
    (s, l) => {
      for (const f of FORMAS_COMISSAO) {
        s.faturadoForma[f] += l.faturadoForma[f];
        s.comissaoForma[f] += l.comissaoForma?.[f] ?? 0;
      }
      return {
        ...s,
        pedidos: s.pedidos + l.pedidos,
        valor: s.valor + l.valor,
        faturado: s.faturado + l.faturado,
        comissao: s.comissao + (l.comissao ?? 0),
        cancelados: s.cancelados + l.cancelados,
      };
    },
    {
      pedidos: 0,
      valor: 0,
      faturado: 0,
      comissao: 0,
      cancelados: 0,
      faturadoForma: { pix: 0, cartao: 0, boleto: 0 },
      comissaoForma: { pix: 0, cartao: 0, boleto: 0 },
    },
  );
  // No resumo, só os totais; as colunas por forma de pagamento aparecem no detalhe (e sempre no CSV).
  const formas = porForma ? FORMAS_COMISSAO : [];
  const semForma = linhas.reduce((s, l) => s + l.faturadoSemForma, 0);
  return (
    <section aria-label="Vendas por vendedor" className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <p className="min-w-0 max-w-2xl text-xs text-muted-foreground">
          Pedidos criados no período, por responsável. Valores só de produtos, sem frete nem taxa do
          cartão.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs">
            De
            <Input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs">
            Até
            <Input type="date" value={fim} onChange={(e) => setFim(e.target.value)} />
          </label>
          <Button variant="outline" aria-pressed={porForma} onClick={() => setPorForma((v) => !v)}>
            {porForma ? "Ver resumo" : "Detalhar por forma de pagamento"}
          </Button>
          {d ? <ConfigComissao dados={d} /> : null}
          <Button
            variant="outline"
            disabled={!d || !linhas.length}
            onClick={() =>
              d &&
              baixarCsv(
                csvComissaoTime(linhas, inicio, fim, d.taxas),
                `comissao-time-mimo-${inicio}-a-${fim}.csv`,
              )
            }
          >
            <Download aria-hidden="true" className="size-4" />
            Exportar CSV
          </Button>
        </div>
      </header>
      {d?.migracaoPendente ? (
        <MimoAviso tom="atencao">
          Migração 0078 pendente: a comissão usa as taxas padrão ({taxasTexto(d.taxas)}) e ainda não
          há metas, então ninguém aparece como tendo batido a meta. Depois que a migração for
          aplicada, a gestão poderá editar taxas e metas.
        </MimoAviso>
      ) : null}
      {!valido ? (
        <MimoAviso tom="erro" role="alert">
          Escolha um período válido.
        </MimoAviso>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          Não foi possível carregar as vendas por vendedor.
        </MimoAviso>
      ) : q.isPending ? (
        <p className="text-sm text-muted-foreground" role="status">
          Carregando…
        </p>
      ) : !linhas.length ? (
        <p className="rounded-xl border border-dashed border-border bg-card/60 px-4 py-6 text-center text-sm text-muted-foreground">
          Nenhum pedido no período.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Vendedor</TableHead>
                <TableHead className="text-right">Pedidos</TableHead>
                <TableHead className="text-right">Valor vendido</TableHead>
                {formas.map((f) => (
                  <TableHead key={f} className="text-right">
                    Faturado {ROTULO_FORMA[f]}
                  </TableHead>
                ))}
                <TableHead className="text-right">
                  {porForma ? "Faturado total" : "Faturado"}
                </TableHead>
                <TableHead className="text-right">Meta do mês</TableHead>
                {porForma && (
                  <>
                    <TableHead className="text-right">Vendido no mês</TableHead>
                    <TableHead className="text-right">Falta para a meta</TableHead>
                  </>
                )}
                <TableHead className="text-right">Atingido</TableHead>
                <TableHead>Bateu a meta</TableHead>
                {formas.map((f) => (
                  <TableHead key={f} className="text-right">
                    Comissão {ROTULO_FORMA[f]}
                  </TableHead>
                ))}
                <TableHead className="text-right">
                  {porForma ? "Comissão total" : "Comissão"}
                </TableHead>
                <TableHead className="text-right">Cancelados</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {linhas.map((l) => (
                <TableRow key={l.responsavelId ?? "sem"}>
                  <TableCell className="font-medium">{l.nome}</TableCell>
                  <TableCell className={num}>{l.pedidos}</TableCell>
                  <TableCell className={num}>{dinheiro(l.valor)}</TableCell>
                  {formas.map((f) => (
                    <TableCell key={f} className={num}>
                      {dinheiro(l.faturadoForma[f])}
                    </TableCell>
                  ))}
                  <TableCell className={num}>{dinheiro(l.faturado)}</TableCell>
                  <TableCell className={num}>
                    {l.meta === null ? "sem meta" : dinheiro(l.meta)}
                  </TableCell>
                  {porForma && (
                    <>
                      <TableCell className={num}>{dinheiro(l.realizadoMeta)}</TableCell>
                      <TableCell className={num}>
                        {l.meta === null ? "—" : dinheiro(Math.max(0, l.meta - l.realizadoMeta))}
                      </TableCell>
                    </>
                  )}
                  <TableCell className={num}>
                    {l.atingidoBps === null ? "—" : formatarBps(l.atingidoBps)}
                  </TableCell>
                  <TableCell
                    title={l.meses
                      .map(
                        (m) =>
                          `${mesBr(m.mes)}: ${m.meta === null ? "sem meta" : m.bateu ? "bateu (taxa de meta)" : "não bateu (taxa base)"}`,
                      )
                      .join(" · ")}
                  >
                    {ROTULO_SITUACAO[l.bateu]}
                  </TableCell>
                  {formas.map((f) => (
                    <TableCell key={f} className={num}>
                      {l.comissaoForma ? dinheiro(l.comissaoForma[f]) : "—"}
                    </TableCell>
                  ))}
                  <TableCell className={cn(num, "font-medium")}>
                    {l.comissao === null ? "—" : dinheiro(l.comissao)}
                  </TableCell>
                  <TableCell className={num}>{l.cancelados}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell>Total</TableCell>
                <TableCell className={num}>{soma.pedidos}</TableCell>
                <TableCell className={num}>{dinheiro(soma.valor)}</TableCell>
                {formas.map((f) => (
                  <TableCell key={f} className={num}>
                    {dinheiro(soma.faturadoForma[f])}
                  </TableCell>
                ))}
                <TableCell className={num}>{dinheiro(soma.faturado)}</TableCell>
                <TableCell colSpan={porForma ? 5 : 3} />
                {formas.map((f) => (
                  <TableCell key={f} className={num}>
                    {dinheiro(soma.comissaoForma[f])}
                  </TableCell>
                ))}
                <TableCell className={num}>{dinheiro(soma.comissao)}</TableCell>
                <TableCell className={num}>{soma.cancelados}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
      {semForma > 0 ? (
        <MimoAviso tom="atencao">
          {dinheiro(semForma)} faturado em pedidos sem forma de pagamento reconhecida: entra no
          faturado total, mas não gera comissão. Confira a forma de pagamento desses pedidos.
        </MimoAviso>
      ) : null}
      {d ? (
        <MimoRecolhivel titulo="Como é calculado">
          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            <li>
              Valor de cada pedido: só os produtos, ou seja, os itens vendidos (sem brindes) já com
              os descontos do item e o desconto geral. Não entram o frete cobrado do cliente nem a
              taxa do cartão repassada ao cliente. Vale para "Valor vendido", faturado, meta e
              comissão.
            </li>
            <li>
              Comissão: sobre o faturado (faturado, enviado ou entregue), com a taxa da forma de
              pagamento do pedido: {taxasTexto(d.taxas)}.
            </li>
            <li>
              Meta: mensal, por vendedor, medida sobre o vendido no mês-calendário inteiro (todos os
              pedidos criados no mês, menos rascunhos e cancelados). Se bater, todo o faturado
              daquele mês usa a taxa de meta batida. Sem meta cadastrada, vale a taxa base.
            </li>
            <li>
              Período com mais de um mês: cada mês é apurado separadamente e somado. Se o período
              cortar um mês no meio, a meta ainda olha o mês inteiro; a comissão só conta o faturado
              do período.
            </li>
            <li>Pedidos sem responsável aparecem na tabela, mas não geram comissão.</li>
          </ul>
        </MimoRecolhivel>
      ) : null}
    </section>
  );
}

function taxasTexto(t: TaxasComissao) {
  return `base Pix ${formatarBps(t.pixBps)}, cartão ${formatarBps(t.cartaoBps)}, boleto ${formatarBps(t.boletoBps)}; meta batida Pix ${formatarBps(t.pixMetaBps)}, cartão ${formatarBps(t.cartaoMetaBps)}, boleto ${formatarBps(t.boletoMetaBps)}`;
}
const CAMPOS_TAXA = [
  ["pixBps", "Pix"],
  ["cartaoBps", "Cartão"],
  ["boletoBps", "Boleto"],
  ["pixMetaBps", "Pix"],
  ["cartaoMetaBps", "Cartão"],
  ["boletoMetaBps", "Boleto"],
] as const;
type CampoTaxa = (typeof CAMPOS_TAXA)[number][0];

function ConfigComissao({ dados }: { dados: Dados }) {
  const [aberto, setAberto] = useState(false);
  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Percent aria-hidden="true" className="size-4" />
          Percentuais e metas
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Percentuais de comissão e metas</DialogTitle>
          <DialogDescription>
            Valores de {mesBr(dados.mesFim)} (mês da data "Até"). Ao salvar, passam a valer a partir
            desse mês até a próxima alteração; meses anteriores não mudam.
          </DialogDescription>
        </DialogHeader>
        {dados.migracaoPendente ? (
          <MimoAviso tom="atencao">
            Migração 0078 pendente: por enquanto valem as taxas padrão e ainda não dá para editar.
          </MimoAviso>
        ) : !dados.podeEditar ? (
          <MimoAviso>Só administrador ou gestor altera percentuais e metas.</MimoAviso>
        ) : null}
        {aberto ? <FormularioConfig dados={dados} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function FormularioConfig({ dados }: { dados: Dados }) {
  const qc = useQueryClient();
  const salvarTaxas = useServerFn(salvarTaxasComissaoTime);
  const salvarMeta = useServerFn(salvarMetaComissaoTime);
  const t = dados.taxas;
  const [texto, setTexto] = useState(
    () =>
      Object.fromEntries(
        CAMPOS_TAXA.map(([c]) => [c, formatarBps(t[c]).replace("%", "")]),
      ) as Record<CampoTaxa, string>,
  );
  const [metas, setMetas] = useState<Record<string, string>>(() =>
    Object.fromEntries(dados.metas.map((m) => [m.vendedorId, centavosTexto(m.metaCentavos)])),
  );
  const atualizar = () => qc.invalidateQueries({ queryKey: ["mimo-vendas-vendedor"] });
  const erro = (e: unknown) =>
    toast.error(e instanceof Error ? e.message : "Não foi possível salvar.");
  const taxas = useMutation({
    mutationFn: () => {
      const v = {} as Record<CampoTaxa, number>;
      for (const [c] of CAMPOS_TAXA) {
        const b = comissaoParaBps(texto[c], "percentual");
        if (b === null || b > 5000)
          throw Error("Percentual inválido: use de 0 a 50, com até duas casas.");
        v[c] = b;
      }
      return salvarTaxas({
        data: { vigenteDesde: dados.mesFim, versao: dados.versoes.taxas, ...v },
      });
    },
    onSuccess: () => {
      toast.success("Percentuais salvos.");
      void atualizar();
    },
    onError: erro,
  });
  const meta = useMutation({
    mutationFn: (vendedorId: string) => {
      const bruto = metas[vendedorId]?.trim() ?? "";
      const centavos = bruto ? reaisParaCentavos(bruto) : null;
      if (bruto && (centavos === null || centavos < 1))
        throw Error("Meta inválida: informe um valor em R$.");
      return salvarMeta({
        data: {
          vendedorId,
          vigenteDesde: dados.mesFim,
          versao: dados.versoes.metas[vendedorId] ?? 0,
          metaCentavos: centavos,
        },
      });
    },
    onSuccess: () => {
      toast.success("Meta salva.");
      void atualizar();
    },
    onError: erro,
  });
  const pode = dados.podeEditar;
  return (
    <div className="space-y-5">
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Comissão por forma de pagamento (%)</legend>
        {[
          ["Taxa base", CAMPOS_TAXA.slice(0, 3)],
          ["Meta do mês batida", CAMPOS_TAXA.slice(3)],
        ].map(([titulo, campos]) => (
          <div key={titulo as string} className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{titulo as string}</p>
            <div className="grid grid-cols-3 gap-3">
              {(campos as (typeof CAMPOS_TAXA)[number][]).map(([c, rotulo]) => (
                <label key={c} className="grid gap-1 text-xs">
                  {rotulo}
                  <Input
                    inputMode="decimal"
                    aria-label={`${rotulo} — ${titulo as string} (%)`}
                    value={texto[c]}
                    disabled={!pode}
                    onChange={(e) => setTexto({ ...texto, [c]: e.target.value })}
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
        {pode ? (
          <Button size="sm" disabled={taxas.isPending} onClick={() => taxas.mutate()}>
            Salvar percentuais
          </Button>
        ) : null}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Meta mensal de vendas por vendedor (R$)</legend>
        <p className="text-xs text-muted-foreground">
          Deixe vazio para "sem meta" (vale a taxa base).
        </p>
        {!dados.metas.length ? (
          <p className="text-xs text-muted-foreground">
            Nenhum membro do time comercial encontrado.
          </p>
        ) : (
          <ul className="space-y-2">
            {dados.metas.map((m) => (
              <li key={m.vendedorId} className="flex items-end gap-2">
                <label className="grid flex-1 gap-1 text-xs">
                  {m.nome}
                  <Input
                    inputMode="decimal"
                    placeholder="sem meta"
                    value={metas[m.vendedorId] ?? ""}
                    disabled={!pode}
                    onChange={(e) => setMetas({ ...metas, [m.vendedorId]: e.target.value })}
                  />
                </label>
                {pode ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={meta.isPending}
                    onClick={() => meta.mutate(m.vendedorId)}
                  >
                    Salvar
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </fieldset>
    </div>
  );
}
