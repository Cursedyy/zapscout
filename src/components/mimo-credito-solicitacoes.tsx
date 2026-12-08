import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoAviso, MimoSelo, mimoCartao } from "@/components/mimo-ui";
import { centavos } from "@/lib/mimo-pedido";
import { reais } from "@/lib/mimo-inadimplencia";
import {
  atenderSolicitacaoCreditoMimo,
  listarSolicitacoesCreditoMimo,
  solicitarCreditoMimo,
} from "@/lib/mimo-credito-historico.functions";
import {
  aguardaFinanceiro,
  situacaoSolicitacao,
  solicitarCreditoSchema,
  type SolicitacaoCredito,
} from "@/lib/mimo-credito-solicitacoes";

export const CHAVE_SOLICITACOES = ["mimo-credito-solicitacoes"] as const;
const msg = (e: unknown, padrao: string) => (e instanceof Error && e.message ? e.message : padrao);

/** Formulário do vendedor: só nome, contato e valor do pedido. */
export function PedirAnaliseCredito({
  inicial,
}: {
  inicial?: { nome: string; contato: string; valor: string };
}) {
  const client = useQueryClient();
  const enviar = useServerFn(solicitarCreditoMimo);
  const [nome, setNome] = useState(inicial?.nome ?? "");
  const [contato, setContato] = useState(inicial?.contato ?? "");
  const [valor, setValor] = useState(inicial?.valor ?? "");
  // Mesmo id até dar certo: repetir o envio não duplica o pedido.
  const [id, setId] = useState(() => crypto.randomUUID());
  const envio = useMutation({
    mutationFn: async () => {
      const lido = solicitarCreditoSchema.safeParse({
        id,
        clienteNome: nome,
        contato,
        valor: valor.trim() ? centavos(valor) : 0,
      });
      if (!lido.success) throw Error(lido.error.issues[0]?.message ?? "Confira os dados.");
      await enviar({ data: lido.data });
    },
    onSuccess: () => {
      setNome("");
      setContato("");
      setValor("");
      setId(crypto.randomUUID());
      void client.invalidateQueries({ queryKey: CHAVE_SOLICITACOES });
    },
  });
  return (
    <form
      className={cn(mimoCartao, "space-y-4")}
      aria-labelledby="pedir-analise-titulo"
      onSubmit={(e) => {
        e.preventDefault();
        envio.mutate();
      }}
    >
      <h2 id="pedir-analise-titulo" className="text-lg">
        Pedir análise de crédito
      </h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1 text-sm">
          Nome do cliente
          <Input maxLength={160} value={nome} onChange={(e) => setNome(e.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">
          Contato (WhatsApp, telefone ou e-mail)
          <Input maxLength={160} value={contato} onChange={(e) => setContato(e.target.value)} />
        </label>
        <label className="grid gap-1 text-sm">
          Valor do pedido (R$)
          <Input
            inputMode="decimal"
            placeholder="Ex.: 2.500,00"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
          />
        </label>
      </div>
      {envio.isError && (
        <MimoAviso tom="erro" role="alert">
          {msg(envio.error, "Não foi possível enviar o pedido.")}
        </MimoAviso>
      )}
      {envio.isSuccess && <MimoAviso>Pedido enviado ao financeiro.</MimoAviso>}
      <Button disabled={envio.isPending}>
        {envio.isPending ? (
          <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
        ) : (
          <Send aria-hidden="true" />
        )}
        Enviar ao financeiro
      </Button>
    </form>
  );
}

function Linha({
  s,
  financeiro,
  onAnalisar,
}: {
  s: SolicitacaoCredito;
  financeiro: boolean;
  onAnalisar?: (s: SolicitacaoCredito) => void;
}) {
  const client = useQueryClient();
  const atender = useServerFn(atenderSolicitacaoCreditoMimo);
  const [encerrando, setEncerrando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const encerrar = useMutation({
    mutationFn: () => atender({ data: { id: s.id, motivo } }),
    onSettled: () => void client.invalidateQueries({ queryKey: CHAVE_SOLICITACOES }),
  });
  const situacao = situacaoSolicitacao(s);
  const r = s.resultado;
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">
            {s.cliente_nome} · <span className="tabular-nums">{reais(s.valor_centavos)}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {s.contato} · pedido por {s.solicitado_por_nome} em{" "}
            {new Date(s.criado_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
          </p>
          {r && !r.anulada && (r.limite_centavos !== null || r.condicao) && (
            <p className="text-sm">
              {r.limite_centavos !== null && `Limite ${reais(r.limite_centavos)}`}
              {r.limite_centavos !== null && r.condicao && " · "}
              {r.condicao}
            </p>
          )}
          {s.encerrada_motivo && <p className="text-sm">{s.encerrada_motivo}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MimoSelo tom={situacao.tom}>{situacao.rotulo}</MimoSelo>
          {financeiro && aguardaFinanceiro(s) && (
            <>
              <Button size="sm" onClick={() => onAnalisar?.(s)}>
                Analisar
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEncerrando((v) => !v)}>
                Encerrar
              </Button>
            </>
          )}
        </div>
      </div>
      {encerrando && aguardaFinanceiro(s) && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            encerrar.mutate();
          }}
        >
          <label className="grid flex-1 gap-1 text-sm">
            Motivo (o vendedor vê)
            <Input maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </label>
          <Button size="sm" disabled={encerrar.isPending || motivo.trim().length < 5}>
            Encerrar sem análise
          </Button>
        </form>
      )}
      {encerrar.isError && (
        <MimoAviso tom="erro" role="alert">
          {msg(encerrar.error, "Não foi possível encerrar o pedido.")}
        </MimoAviso>
      )}
    </li>
  );
}

/** Pedidos dos vendedores (financeiro) ou "meus pedidos" (vendedor). */
export function SolicitacoesCredito({
  financeiro,
  onAnalisar,
}: {
  financeiro: boolean;
  onAnalisar?: (s: SolicitacaoCredito) => void;
}) {
  const listar = useServerFn(listarSolicitacoesCreditoMimo);
  const q = useQuery({ queryKey: CHAVE_SOLICITACOES, queryFn: () => listar() });
  const d = q.data;
  return (
    <section className={cn(mimoCartao, "space-y-2")} aria-labelledby="solicitacoes-titulo">
      <h2 id="solicitacoes-titulo" className="text-lg">
        {financeiro ? "Pedidos dos vendedores" : "Meus pedidos de análise"}
      </h2>
      {q.isPending ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Carregando…
        </p>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          {msg(q.error, "Não foi possível carregar os pedidos de análise.")}
        </MimoAviso>
      ) : d?.pendente ? (
        <MimoAviso tom="atencao">{d.mensagem}</MimoAviso>
      ) : !d?.solicitacoes.length ? (
        <p className="text-sm text-muted-foreground">Nenhum pedido de análise ainda.</p>
      ) : (
        <ul className="divide-y divide-border">
          {d.solicitacoes.map((s) => (
            <Linha key={s.id} s={s} financeiro={financeiro} onAnalisar={onAnalisar} />
          ))}
        </ul>
      )}
    </section>
  );
}
