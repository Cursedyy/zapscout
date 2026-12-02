import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileCheck2, Loader2, Search } from "lucide-react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  erroEscolhas,
  periodoFaturarOmieSchema,
  periodoFaturarPadrao,
  ROTULO_SITUACAO_FATURAR,
  type LinhaFaturar,
  type SituacaoFaturar,
} from "@/lib/mimo-faturar-omie";
import {
  conferirFaturamentoOmieMimo,
  type RespostaFaturarOmie,
} from "@/lib/mimo-faturar-omie.functions";
import { dinheiro } from "@/lib/mimo-pedido";
import { alterarStatusPedidoMimo } from "@/lib/mimo-pedido.functions";
import { cn } from "@/lib/utils";
import { MimoAviso, MimoSelo, mimoCampo, mimoCartao, type MimoTom } from "@/components/mimo-ui";

const TOM: Record<SituacaoFaturar, MimoTom> = {
  pronto: "ativo",
  escolher: "atencao",
  bloqueado: "erro",
  sem_nota: "neutro",
  sem_documento: "neutro",
};
const dia = (iso: string) => iso.split("-").reverse().join("/");

type Resultado = { numero: number; ok: boolean; mensagem: string };

/**
 * Sugere a NF do Omie de cada pedido confirmado e fatura os escolhidos pelo mesmo caminho do
 * botão "Faturar" (mesmas regras e histórico), com a data de emissão da NF.
 */
export function MimoFaturarOmie() {
  const client = useQueryClient();
  const conferir = useServerFn(conferirFaturamentoOmieMimo);
  const alterarStatus = useServerFn(alterarStatusPedidoMimo);
  const [periodo, setPeriodo] = useState(periodoFaturarPadrao);
  const [erroPeriodo, setErroPeriodo] = useState("");
  const [escolhas, setEscolhas] = useState<Map<string, number>>(new Map());
  const [confirmando, setConfirmando] = useState(false);
  const [resultados, setResultados] = useState<Resultado[]>([]);

  const consulta = useMutation({
    mutationFn: (p: typeof periodo) => conferir({ data: p }),
    onSuccess: (r: RespostaFaturarOmie) => {
      const m = new Map<string, number>();
      if (r.disponivel) for (const l of r.linhas) if (l.sugerida) m.set(l.pedido.id, l.sugerida);
      setEscolhas(m);
    },
  });
  const dados = consulta.data?.disponivel ? consulta.data : null;
  const linhasPorId = new Map((dados?.linhas ?? []).map((l) => [l.pedido.id, l]));
  const erroSelecao = erroEscolhas(escolhas);

  const faturar = useMutation({
    mutationFn: async () => {
      const lista: Resultado[] = [];
      for (const [pedidoId, notaId] of escolhas) {
        const linha = linhasPorId.get(pedidoId);
        const nota = linha?.candidatas.find((c) => c.id === notaId);
        if (!linha || !nota) continue;
        try {
          await alterarStatus({
            data: {
              id: linha.pedido.id,
              versao: linha.pedido.versao,
              status: "faturado",
              motivo: null,
              faturadoEm: nota.emissao,
            },
          });
          lista.push({
            numero: linha.pedido.numero,
            ok: true,
            mensagem: `Faturado com a NF ${nota.numero} de ${dia(nota.emissao)}.`,
          });
        } catch (e) {
          lista.push({
            numero: linha.pedido.numero,
            ok: false,
            mensagem: e instanceof Error ? e.message : "Não foi possível faturar.",
          });
        }
      }
      return lista;
    },
    onSuccess: async (lista) => {
      setResultados(lista);
      setConfirmando(false);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["mimo-painel-pedidos"] }),
        client.invalidateQueries({ queryKey: ["mimo-tira-lista"] }),
      ]);
      consulta.mutate(periodo);
    },
  });

  function buscar() {
    const r = periodoFaturarOmieSchema.safeParse(periodo);
    if (!r.success) return setErroPeriodo(r.error.issues[0]?.message ?? "Confira o período.");
    setErroPeriodo("");
    setResultados([]);
    consulta.mutate(r.data);
  }

  function escolher(pedidoId: string, valor: string) {
    setEscolhas((atual) => {
      const m = new Map(atual);
      if (valor) m.set(pedidoId, Number(valor));
      else m.delete(pedidoId);
      return m;
    });
  }

  const contagem = (s: SituacaoFaturar) =>
    dados?.linhas.filter((l) => l.situacao === s).length ?? 0;

  return (
    <section
      aria-labelledby="mimo-faturar-omie"
      className={cn(mimoCartao, "mt-6 space-y-4 text-sm")}
    >
      <div>
        <h3 id="mimo-faturar-omie" className="text-lg">
          Faturar pelas NFs do Omie
        </h3>
        <p className="mt-1 max-w-3xl text-muted-foreground">
          Procura no Omie as notas fiscais de saída do período e sugere a NF de cada pedido
          confirmado, pelo CNPJ/CPF e pelo valor. Nada é faturado sem você confirmar. A data de
          faturamento é a data de emissão da NF.
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          buscar();
        }}
      >
        <label className="grid gap-1">
          NFs emitidas de
          <Input
            type="date"
            value={periodo.de}
            onChange={(e) => setPeriodo({ ...periodo, de: e.target.value })}
          />
        </label>
        <label className="grid gap-1">
          até
          <Input
            type="date"
            value={periodo.ate}
            onChange={(e) => setPeriodo({ ...periodo, ate: e.target.value })}
          />
        </label>
        <Button type="submit" variant="outline" disabled={consulta.isPending || faturar.isPending}>
          {consulta.isPending ? (
            <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
          ) : (
            <Search aria-hidden="true" />
          )}
          {consulta.isPending ? "Consultando o Omie" : "Buscar NFs no Omie"}
        </Button>
      </form>
      {erroPeriodo && (
        <MimoAviso tom="erro" role="alert">
          {erroPeriodo}
        </MimoAviso>
      )}
      {consulta.error && (
        <MimoAviso tom="erro" role="alert">
          {consulta.error.message}
        </MimoAviso>
      )}
      {consulta.data && !consulta.data.disponivel && (
        <MimoAviso tom="atencao">{consulta.data.mensagem}</MimoAviso>
      )}
      {resultados.length > 0 && (
        <MimoAviso tom={resultados.every((r) => r.ok) ? "ativo" : "atencao"} role="status">
          <ul className="space-y-1">
            {resultados.map((r) => (
              <li key={r.numero}>
                Pedido #{r.numero}: {r.mensagem}
              </li>
            ))}
          </ul>
        </MimoAviso>
      )}
      {dados && (
        <>
          <p role="status" className="text-muted-foreground">
            {dados.notasLidas} NF(s) válidas de {dia(dados.periodo.de)} a {dia(dados.periodo.ate)}.{" "}
            {contagem("pronto")} pedido(s) com NF encontrada, {contagem("escolher")} para escolher,{" "}
            {contagem("sem_nota")} sem NF no período, {contagem("sem_documento")} sem CNPJ/CPF e{" "}
            {contagem("bloqueado")} que ainda não podem ser faturados.
            {dados.notasSemDocumento > 0 &&
              ` ${dados.notasSemDocumento} NF(s) sem CNPJ/CPF do destinatário foram ignoradas.`}
            {dados.pedidosIgnorados > 0 &&
              ` ${dados.pedidosIgnorados} pedido(s) com dados ilegíveis foram ignorados.`}
          </p>
          {dados.linhas.length === 0 ? (
            <p>Nenhum pedido confirmado aguardando faturamento.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <Table aria-label="Pedidos confirmados e NFs do Omie">
                <TableHeader>
                  <TableRow>
                    <TableHead>Pedido</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead>NF</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dados.linhas.map((l) => (
                    <LinhaTabela
                      key={l.pedido.id}
                      linha={l}
                      escolhida={escolhas.get(l.pedido.id) ?? null}
                      onEscolher={(v) => escolher(l.pedido.id, v)}
                      desabilitado={faturar.isPending}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          {erroSelecao && (
            <MimoAviso tom="erro" role="alert">
              {erroSelecao}
            </MimoAviso>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              disabled={!escolhas.size || !!erroSelecao || faturar.isPending || consulta.isPending}
              onClick={() => setConfirmando(true)}
            >
              <FileCheck2 aria-hidden="true" />
              Faturar {escolhas.size} pedido(s)
            </Button>
            <span className="text-muted-foreground">
              Os pedidos com NF encontrada já vêm marcados. Confira antes de faturar.
            </span>
          </div>
        </>
      )}
      <Dialog open={confirmando} onOpenChange={(v) => !faturar.isPending && setConfirmando(v)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Faturar {escolhas.size} pedido(s)?</DialogTitle>
            <DialogDescription>
              Cada pedido passa para Faturado com a data de emissão da NF escolhida. Depois de
              faturados, os valores dos pedidos não podem mais ser alterados.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">
            {[...escolhas].map(([pedidoId, notaId]) => {
              const l = linhasPorId.get(pedidoId);
              const n = l?.candidatas.find((c) => c.id === notaId);
              return l && n ? (
                <li key={pedidoId}>
                  #{l.pedido.numero} · {l.pedido.cliente} · NF {n.numero} de {dia(n.emissao)} ·{" "}
                  {dinheiro(n.valor)}
                </li>
              ) : null;
            })}
          </ul>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={faturar.isPending}
              onClick={() => setConfirmando(false)}
            >
              Cancelar
            </Button>
            <Button disabled={faturar.isPending} onClick={() => faturar.mutate()}>
              {faturar.isPending && (
                <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
              )}
              {faturar.isPending ? "Faturando" : "Faturar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function LinhaTabela({
  linha,
  escolhida,
  onEscolher,
  desabilitado,
}: {
  linha: LinhaFaturar;
  escolhida: number | null;
  onEscolher: (valor: string) => void;
  desabilitado: boolean;
}) {
  const { pedido, candidatas, situacao } = linha;
  const selecionavel = situacao === "pronto" || situacao === "escolher";
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">#{pedido.numero}</TableCell>
      <TableCell className="min-w-48">{pedido.cliente || "—"}</TableCell>
      <TableCell className="whitespace-nowrap text-right">{dinheiro(pedido.total)}</TableCell>
      <TableCell className="min-w-40">
        <MimoSelo tom={TOM[situacao]}>{ROTULO_SITUACAO_FATURAR[situacao]}</MimoSelo>
        {situacao === "bloqueado" && pedido.bloqueio && (
          <p className="mt-1 text-xs text-muted-foreground">{pedido.bloqueio}</p>
        )}
      </TableCell>
      <TableCell className="min-w-72">
        {selecionavel ? (
          <select
            aria-label={`NF do pedido ${pedido.numero}`}
            className={mimoCampo}
            value={escolhida ?? ""}
            disabled={desabilitado}
            onChange={(e) => onEscolher(e.target.value)}
          >
            <option value="">Não faturar agora</option>
            {candidatas.map((c) => (
              <option key={c.id} value={c.id}>
                NF {c.numero} · {dia(c.emissao)} · {dinheiro(c.valor)}
                {c.diferenca === 0
                  ? " · valor igual"
                  : ` · diferença ${c.diferenca > 0 ? "+" : "−"}${dinheiro(Math.abs(c.diferenca))}`}
              </option>
            ))}
          </select>
        ) : candidatas.length ? (
          <span className="text-muted-foreground">
            {candidatas.length} NF(s) do cliente no período
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
    </TableRow>
  );
}
