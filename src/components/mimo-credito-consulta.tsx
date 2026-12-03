import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { History, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoAviso, MimoIndicador, MimoSelo, mimoCartao, type MimoTom } from "@/components/mimo-ui";
import { consultarCreditoMimo } from "@/lib/mimo-credito.functions";
import {
  ROTULO_SITUACAO_CREDITO,
  documentoCreditoSchema,
  type ResultadoCredito,
  type SituacaoCredito,
} from "@/lib/mimo-credito";
import { dataBrIso, reais } from "@/lib/mimo-inadimplencia";

const TOM_SITUACAO: Record<SituacaoCredito, MimoTom> = {
  bloqueado: "erro",
  inativo: "erro",
  em_atraso: "atencao",
  limite_excedido: "atencao",
  liberado: "ativo",
};

function Resultado({ r }: { r: ResultadoCredito }) {
  return (
    <div className="space-y-4" aria-live="polite">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{r.nome}</p>
          <p className="text-xs text-muted-foreground">{r.documento}</p>
        </div>
        <MimoSelo tom={TOM_SITUACAO[r.situacao]}>{ROTULO_SITUACAO_CREDITO[r.situacao]}</MimoSelo>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MimoIndicador
          rotulo="Limite de crédito"
          valor={r.limite === null ? "Sem limite cadastrado" : reais(r.limite)}
        />
        <MimoIndicador rotulo="Em aberto" valor={reais(r.emAberto)} />
        <MimoIndicador rotulo="Vencido" valor={reais(r.vencido)} />
        <MimoIndicador
          rotulo="Crédito disponível"
          valor={r.disponivel === null ? "—" : reais(r.disponivel)}
        />
      </dl>
      <p className="text-sm text-muted-foreground">
        {r.titulosEmAberto === 0
          ? "Nenhum título em aberto no Omie."
          : `${r.titulosEmAberto} título(s) em aberto, ${r.titulosVencidos} vencido(s)${
              r.maiorAtrasoDias ? ` — maior atraso: ${r.maiorAtrasoDias} dia(s)` : ""
            }.`}
        {r.limite === null &&
          " O Omie só controla limite quando há um valor no cadastro do cliente."}
      </p>
      {r.ignorados > 0 && (
        <MimoAviso tom="atencao">
          {r.ignorados} título(s) com dados incompletos ou status não reconhecido ficaram fora dos
          valores. Confira-os no Omie.
        </MimoAviso>
      )}
      {r.titulos.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full text-sm">
            <caption className="sr-only">Títulos em aberto do cliente</caption>
            <thead className="bg-muted/50 text-xs text-muted-foreground [&_th]:font-medium">
              <tr>
                <th scope="col" className="px-4 py-2 text-left">
                  Documento
                </th>
                <th scope="col" className="px-4 py-2 text-left">
                  Vencimento
                </th>
                <th scope="col" className="px-4 py-2 text-right">
                  Atraso
                </th>
                <th scope="col" className="px-4 py-2 text-right">
                  Valor
                </th>
              </tr>
            </thead>
            <tbody>
              {r.titulos.map((t, i) => (
                <tr key={`${t.documento}-${t.vencimento}-${i}`} className="border-t border-border">
                  <td className="px-4 py-2">{t.documento || "—"}</td>
                  <td className="px-4 py-2">{dataBrIso(t.vencimento)}</td>
                  <td
                    className={cn(
                      "px-4 py-2 text-right tabular-nums",
                      t.diasAtraso > 0 && "text-destructive",
                    )}
                  >
                    {t.diasAtraso > 0 ? `${t.diasAtraso} dia(s)` : "Em dia"}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{reais(t.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.titulosOmitidos > 0 && (
            <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
              Mais {r.titulosOmitidos} título(s) em aberto não listados; os totais consideram todos.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Consulta de crédito de um cliente pelo CNPJ/CPF, com os dados do próprio Omie. */
export function MimoCreditoConsulta() {
  const consultar = useServerFn(consultarCreditoMimo);
  const [documento, setDocumento] = useState("");
  const [erro, setErro] = useState("");
  const consulta = useMutation({
    mutationFn: (d: string) => consultar({ data: { documento: d } }),
  });
  const d = consulta.data;
  return (
    <section className={cn(mimoCartao, "space-y-4")} aria-labelledby="credito-titulo">
      <div>
        <h2 id="credito-titulo" className="text-lg">
          Consulta de crédito
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Limite, bloqueio de faturamento e títulos em aberto do cliente no Omie. Não consulta
          restrições em birôs de crédito (essa consulta só existe dentro do Omie).
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const r = documentoCreditoSchema.safeParse({ documento });
          if (!r.success) {
            setErro(r.error.issues[0]?.message ?? "Documento inválido.");
            return;
          }
          setErro("");
          consulta.mutate(r.data.documento);
        }}
      >
        <label className="grid gap-1 text-sm">
          CNPJ ou CPF do cliente
          <Input
            inputMode="numeric"
            autoComplete="off"
            placeholder="00.000.000/0000-00"
            value={documento}
            onChange={(e) => setDocumento(e.target.value)}
            className="w-64"
          />
        </label>
        <Button disabled={consulta.isPending}>
          <Search aria-hidden="true" /> Consultar crédito
        </Button>
      </form>
      {erro && (
        <MimoAviso tom="erro" role="alert">
          {erro}
        </MimoAviso>
      )}
      {consulta.isPending ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" /> Consultando o
          cliente no Omie…
        </p>
      ) : consulta.isError ? (
        <MimoAviso tom="erro" role="alert">
          {consulta.error instanceof Error && consulta.error.message
            ? consulta.error.message
            : "Não foi possível consultar o Omie."}
        </MimoAviso>
      ) : d && !d.disponivel ? (
        <MimoAviso tom="atencao">{d.mensagem}</MimoAviso>
      ) : d && !d.encontrado ? (
        <MimoAviso tom="atencao">
          Este CNPJ/CPF não tem cadastro de cliente no Omie da MiMo, então não há limite nem títulos
          para mostrar. A consulta só vale para quem já é cliente no Omie.
        </MimoAviso>
      ) : d ? (
        <Resultado r={d.resultado} />
      ) : null}
      {consulta.isSuccess && consulta.variables && (
        <p className="text-sm">
          <Link
            to="/mimo/analise-credito"
            search={{ documento: consulta.variables }}
            className="inline-flex items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline"
          >
            <History aria-hidden="true" className="size-4" />
            Ver histórico de análises de crédito deste CNPJ/CPF
          </Link>
        </p>
      )}
    </section>
  );
}
