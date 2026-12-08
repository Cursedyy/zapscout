import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { FilePlus2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MimoAviso } from "@/components/mimo-ui";
import { CartaoAnalise, NovaAnalise } from "@/components/mimo-analise-credito-page";
import { PedirAnaliseCredito } from "@/components/mimo-credito-solicitacoes";
import { decideAnaliseCredito, veAnaliseCredito } from "@/lib/mimo-acesso";
import { historicoCreditoClienteMimo } from "@/lib/mimo-credito-historico.functions";
import { documentoAnaliseSchema } from "@/lib/mimo-credito-historico";

/**
 * Análise de crédito do cliente dentro da Política de crédito do pedido: mostra a última análise
 * anexada para o CNPJ/CPF de faturamento e permite anexar o PDF da consulta pelo mesmo fluxo da
 * página Análise de crédito (histórico 0077, append-only). Não aprova o pedido: a aprovação do
 * Financeiro continua sendo o botão da política.
 */
export function AnaliseCreditoDoPedido({
  papel,
  documento,
  nome,
  contato = "",
  valorCentavos = 0,
}: {
  papel: string;
  documento: string;
  nome: string;
  contato?: string;
  valorCentavos?: number;
}) {
  const [anexando, setAnexando] = useState(false);
  const [pedindo, setPedindo] = useState(false);
  const carregar = useServerFn(historicoCreditoClienteMimo);
  const lido = documentoAnaliseSchema.safeParse(documento);
  const valido = lido.success ? lido.data : null;
  const permitido = decideAnaliseCredito(papel);
  // Mesma chave do histórico da página Análise de crédito: anexar ou decidir atualiza os dois.
  const q = useQuery({
    queryKey: ["mimo-analise-credito", valido],
    queryFn: () => carregar({ data: { documento: valido as string } }),
    enabled: permitido && !!valido,
    staleTime: 30_000,
  });
  const pedir = veAnaliseCredito(papel) && (
    <div className="space-y-2">
      <Button type="button" size="sm" variant="outline" onClick={() => setPedindo((v) => !v)}>
        {pedindo ? "Fechar pedido de análise" : "Pedir análise ao financeiro"}
      </Button>
      {pedindo && (
        <PedirAnaliseCredito
          inicial={{
            nome,
            contato,
            valor: valorCentavos ? (valorCentavos / 100).toFixed(2).replace(".", ",") : "",
          }}
        />
      )}
    </div>
  );
  if (!permitido) return pedir || null;
  const d = q.data;
  return (
    <div className="space-y-3 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Análise de crédito do cliente</h3>
        {valido && !anexando && !d?.pendente && (
          <Button type="button" size="sm" variant="outline" onClick={() => setAnexando(true)}>
            <FilePlus2 aria-hidden="true" />
            Anexar PDF da análise
          </Button>
        )}
      </div>
      {!valido ? (
        <p className="text-xs text-muted-foreground">
          Preencha um CNPJ ou CPF válido nos dados de faturamento para anexar a análise de crédito.
        </p>
      ) : q.isPending ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Carregando
          análises…
        </p>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          {q.error instanceof Error && q.error.message
            ? q.error.message
            : "Não foi possível carregar as análises de crédito."}
        </MimoAviso>
      ) : d?.pendente ? (
        <MimoAviso tom="atencao">{d.mensagem}</MimoAviso>
      ) : d && d.analises[0] ? (
        <>
          <CartaoAnalise
            a={d.analises[0]}
            podeDecidir={d.podeDecidir}
            documento={valido}
            usuarioId={d.usuarioId}
          />
          {d.analises.length > 1 && (
            <Link
              to="/mimo/analise-credito"
              search={{ documento: valido }}
              className="text-sm text-primary underline-offset-4 hover:underline"
            >
              Ver as {d.analises.length} análises deste cliente
            </Link>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Nenhuma análise de crédito anexada para este CNPJ/CPF.
        </p>
      )}
      {anexando && valido && (
        <NovaAnalise
          podeDecidir={decideAnaliseCredito(papel)}
          etapasFluxo={d && !d.pendente ? d.etapasFluxo : null}
          documentoInicial={valido}
          nomeInicial={nome}
          onRegistrada={() => setAnexando(false)}
          onCancelar={() => setAnexando(false)}
        />
      )}
      {pedir}
    </div>
  );
}
