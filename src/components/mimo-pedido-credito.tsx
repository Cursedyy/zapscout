import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Check, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { aprovarCreditoPedidoMimo, contextoCreditoPedidoMimo } from "@/lib/mimo-pedido.functions";
import {
  AVISO_DESCONTO_PIX,
  avaliarPoliticaCredito,
  podeAprovarCredito,
  podeAprovarExcecao,
  type AvaliacaoCredito,
  type ContextoCredito,
} from "@/lib/mimo-politica-credito";
import { calcularPedido, type Pedido, type PedidoSalvo } from "@/lib/mimo-pedido";
import type { ContextoTira } from "@/components/mimo-pedido-editor";
import { AnaliseCreditoDoPedido } from "@/components/mimo-pedido-analise-credito";

/** Primeira compra e recebimentos, como o servidor vê; null enquanto carrega ou sem gravação ativa. */
export function useContextoCredito(
  contexto: ContextoTira,
  atual: PedidoSalvo | null,
  pedido: Pedido,
): ContextoCredito | null {
  const buscar = useServerFn(contextoCreditoPedidoMimo);
  const q = useQuery({
    queryKey: ["mimo-credito", atual?.id ?? null, atual?.versao ?? 0, pedido.leadId, pedido.faturamento.cnpj],
    queryFn: () =>
      buscar({ data: { id: atual?.id ?? null, leadId: pedido.leadId, cnpj: pedido.faturamento.cnpj } }),
    enabled: contexto.disponivel && !!pedido.leadId,
    staleTime: 30_000,
  });
  return q.data ?? null;
}

export function avaliarComSeguranca(pedido: Pedido, ctx: ContextoCredito | null, faturar: boolean): AvaliacaoCredito | null {
  if (!ctx) return null;
  try {
    return avaliarPoliticaCredito(pedido, ctx, { faturar });
  } catch {
    return null;
  }
}

function totalOuZero(pedido: Pedido) {
  try {
    return calcularPedido(pedido).total;
  } catch {
    return 0;
  }
}

export function PoliticaCreditoPedido({
  contexto,
  atual,
  pedido,
  credito,
  igual,
  editavel,
  ocupado,
  executar,
  onSaved,
  aplicarDescontoPix,
}: {
  contexto: ContextoTira;
  atual: PedidoSalvo | null;
  pedido: Pedido;
  credito: ContextoCredito | null;
  igual: boolean;
  editavel: boolean;
  ocupado: boolean;
  executar: (fn: () => Promise<void>) => Promise<void>;
  onSaved: () => void;
  aplicarDescontoPix: () => void;
}) {
  const aprovar = useServerFn(aprovarCreditoPedidoMimo);
  const [motivo, setMotivo] = useState("");
  const avaliacao = avaliarComSeguranca(pedido, credito, atual?.status === "confirmado");
  if (!contexto.disponivel || !pedido.leadId) return null;
  if (!avaliacao)
    return (
      <section aria-label="Política de crédito" className="border-t border-border pt-5 text-sm text-muted-foreground">
        Conferindo a política de crédito…
      </section>
    );
  const bloqueadas = new Set(avaliacao.bloqueios.map((b) => b.codigo));
  const podeAgir = !!atual && igual && editavel && !ocupado;
  const exigeExcecao = avaliacao.bloqueios.some((b) => !["aprovacao", "cartao", "recebimento_entrada"].includes(b.codigo));
  const a = avaliacao.aprovacao;
  const registrar = (tipo: "financeiro" | "excecao") =>
    void executar(async () => {
      if (!atual) return;
      await aprovar({ data: { id: atual.id, versao: atual.versao, tipo, motivo } });
      setMotivo("");
      onSaved();
    });

  return (
    <section aria-label="Política de crédito" className="space-y-3 border-t border-border pt-5">
      <h2 className="flex items-center gap-2 text-lg">
        <ShieldCheck aria-hidden="true" className="size-5" />
        Política de crédito
      </h2>
      <p className="text-sm text-muted-foreground">
        {credito?.primeiraCompra
          ? "Primeira compra do cliente: valem as condições de primeira compra."
          : "Cliente com compra anterior faturada no painel."}
      </p>
      <p className="text-xs text-muted-foreground">As regras abaixo são só informativas: não impedem salvar, confirmar nem faturar.</p>
      {avaliacao.regras.length ? (
        <ul className="space-y-1 text-sm">
          {avaliacao.regras.map((r) => (
            <li key={r.codigo} className="flex items-start gap-2">
              {bloqueadas.has(r.codigo) ? (
                <X aria-label="Pendente" className="mt-0.5 size-4 shrink-0 text-destructive" />
              ) : (
                <Check aria-label="Liberado" className="mt-0.5 size-4 shrink-0 text-primary" />
              )}
              <span className={bloqueadas.has(r.codigo) ? "" : "text-muted-foreground line-through"}>{r.mensagem}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">Nenhuma exigência da política para este pedido.</p>
      )}
      {avaliacao.avisos.map((aviso) => (
        <p key={aviso} className="flex items-start gap-2 text-sm text-amber-800 dark:text-amber-200">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {aviso}
          {aviso === AVISO_DESCONTO_PIX && editavel && (
            <Button type="button" size="sm" variant="outline" className="ml-2 h-7" onClick={aplicarDescontoPix}>
              Aplicar 5% do Pix
            </Button>
          )}
        </p>
      ))}
      {a && (
        <p className="text-sm">
          {a.tipo === "excecao" ? "Exceção aprovada pela Diretoria" : "Crédito aprovado pelo Financeiro"} em{" "}
          {new Date(a.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
          {a.motivo ? ` · ${a.motivo}` : ""}
          {!avaliacao.aprovacaoValida && (
            <strong className="block text-destructive">
              O pedido mudou depois da aprovação (valores, pagamento, CNPJ ou endereço): é preciso aprovar de novo.
            </strong>
          )}
        </p>
      )}
      <AnaliseCreditoDoPedido
        papel={contexto.papel}
        documento={pedido.faturamento.cnpj}
        nome={pedido.faturamento.razaoSocial || pedido.cliente}
        contato={pedido.faturamento.telefone || pedido.faturamento.email}
        valorCentavos={totalOuZero(pedido)}
      />
      {(podeAprovarCredito(contexto.papel) || podeAprovarExcecao(contexto.papel)) &&
        (bloqueadas.has("aprovacao") || exigeExcecao) && (
          <div className="space-y-2">
            <label className="grid gap-1 text-xs">
              {exigeExcecao ? "Motivo da exceção (obrigatório para a Diretoria)" : "Observação da análise (opcional)"}
              <Textarea
                aria-label="Motivo ou observação da aprovação"
                value={motivo}
                maxLength={1000}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              {podeAprovarCredito(contexto.papel) && bloqueadas.has("aprovacao") && (
                <Button type="button" variant="outline" disabled={!podeAgir} onClick={() => registrar("financeiro")}>
                  <Check />
                  Aprovar crédito (Financeiro)
                </Button>
              )}
              {podeAprovarExcecao(contexto.papel) && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={!podeAgir || motivo.trim().length < 10}
                  onClick={() => registrar("excecao")}
                >
                  <ShieldCheck />
                  Registrar exceção (Diretoria)
                </Button>
              )}
            </div>
            {!podeAgir && (
              <p className="text-xs text-muted-foreground">
                {!atual ? "Salve o pedido para aprovar." : !igual ? "Salve ou descarte as alterações para aprovar." : ""}
              </p>
            )}
          </div>
        )}
    </section>
  );
}
