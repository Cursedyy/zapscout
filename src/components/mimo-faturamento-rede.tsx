import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, FileText } from "lucide-react";
import { listarUnidadesRedeMimo } from "@/lib/mimo-carteira.functions";
import { faturamentoCnpjMesOmie } from "@/lib/mimo-relatorios-omie.functions";
import {
  arquivoRede,
  csvFaturamentoRede,
  gerarPdfFaturamentoRede,
  montarFaturamentoRedes,
  periodoRede,
  type FaturamentoMes,
  type RedeFaturamento,
} from "@/lib/mimo-faturamento-rede";
import { baixarArquivo, baixarCsv } from "@/lib/mimo-carteira-exportacao";
import { mascararDocumento } from "@/lib/mimo-credito";
import { mesesDemanda, rotuloMes } from "@/lib/mimo-demanda";
import { dinheiro } from "@/lib/mimo-pedido";
import { hojeMimo } from "@/lib/mimo-periodo";
import { cn } from "@/lib/utils";
import { MimoAviso, MimoIndicador, mimoCampo, mimoCartao } from "./mimo-ui";
import { Button } from "./ui/button";

/** Respiro entre os meses: o Omie limita consultas em sequência. */
const PAUSA_MS = 2000;
const DEZ_MINUTOS = 10 * 60_000;

export function MimoFaturamentoRede({ pausaMs = PAUSA_MS }: { pausaMs?: number }) {
  const qc = useQueryClient();
  const lerUnidades = useServerFn(listarUnidadesRedeMimo);
  const lerMes = useServerFn(faturamentoCnpjMesOmie);
  const hoje = hojeMimo();
  // Do mais antigo para o mais novo; o último é o mês vigente.
  const meses = useMemo(() => mesesDemanda(hoje).reverse(), [hoje]);
  const [de, setDe] = useState(meses[meses.length - 3]);
  const [ate, setAte] = useState(meses[meses.length - 1]);
  const [lendo, setLendo] = useState("");
  const [escolhida, setEscolhida] = useState("");
  const parar = useRef(false);
  useEffect(() => {
    parar.current = false;
    return () => {
      parar.current = true;
    };
  }, []);

  const gerar = useMutation({
    mutationFn: async () => {
      const unidades = await lerUnidades();
      const lidos: FaturamentoMes[] = [];
      let consultou = false;
      for (const mes of meses.filter((m) => m >= de && m <= ate)) {
        if (parar.current) throw Error("Leitura interrompida.");
        setLendo(rotuloMes(mes));
        const vigente = mes === hoje.slice(0, 7);
        lidos.push(
          await qc.fetchQuery({
            queryKey: ["mimo-faturamento-cnpj-mes", mes, vigente ? hoje : "fechado"],
            queryFn: async () => {
              if (consultou) await new Promise<void>((ok) => setTimeout(ok, pausaMs));
              consultou = true;
              const r = await lerMes({ data: { mes } });
              if (!r.disponivel) throw Error(r.mensagem);
              return r.resultado;
            },
            staleTime: vigente ? DEZ_MINUTOS : Infinity,
            gcTime: 24 * 3600_000,
            retry: false,
          }),
        );
      }
      return {
        redes: montarFaturamentoRedes(unidades, lidos),
        invalidas: lidos.reduce((s, m) => s + m.invalidas, 0),
        em: new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
      };
    },
    onSettled: () => setLendo(""),
  });
  const pdf = useMutation({
    mutationFn: async ({ rede, em }: { rede: RedeFaturamento; em: string }) =>
      baixarArquivo(await gerarPdfFaturamentoRede(rede, em), arquivoRede(rede, "pdf")),
  });
  const dados = gerar.data;
  const rede = dados?.redes.find((r) => r.rede === escolhida) ?? dados?.redes[0];
  const invertido = de > ate;

  return (
    <div className="space-y-5">
      <div className={cn(mimoCartao, "space-y-4")}>
        <p className="text-sm text-muted-foreground">
          Notas de venda do Omie das lojas de cada rede, pelo CNPJ da Carteira. Valores sem frete e
          já descontadas as devoluções.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          {(
            [
              ["De", de, setDe],
              ["Até", ate, setAte],
            ] as const
          ).map(([rotulo, valor, mudar]) => (
            <label key={rotulo} className="grid gap-1.5 text-xs text-muted-foreground">
              {rotulo}
              <select
                className={cn(mimoCampo, "w-36 text-foreground")}
                value={valor}
                disabled={gerar.isPending}
                onChange={(e) => {
                  mudar(e.target.value);
                  // O resultado na tela é sempre o do período escolhido.
                  gerar.reset();
                }}
              >
                {meses.map((m) => (
                  <option key={m} value={m}>
                    {rotuloMes(m)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <Button disabled={gerar.isPending || invertido} onClick={() => gerar.mutate()}>
            {gerar.isPending ? "Gerando…" : "Gerar relatório"}
          </Button>
        </div>
        {invertido && (
          <MimoAviso tom="erro" role="alert">
            O mês inicial precisa vir antes do final.
          </MimoAviso>
        )}
        {gerar.isPending && (
          <p role="status" className="text-sm text-muted-foreground">
            {lendo ? `Lendo ${lendo} no Omie…` : "Lendo a Carteira…"}
          </p>
        )}
        {gerar.isError && (
          <MimoAviso tom="erro" role="alert">
            {gerar.error.message} Os meses já lidos ficam guardados: tente de novo para continuar.
          </MimoAviso>
        )}
      </div>
      {dados && !rede && (
        <MimoAviso tom="atencao">Nenhuma unidade da Carteira tem a rede preenchida.</MimoAviso>
      )}
      {dados && rede && (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Rede">
            {dados.redes.map((r) => (
              <Button
                key={r.rede}
                size="sm"
                variant={r === rede ? "default" : "outline"}
                aria-pressed={r === rede}
                onClick={() => setEscolhida(r.rede)}
              >
                {r.rede} · {dinheiro(r.centavos)}
              </Button>
            ))}
          </div>
          <section className={cn(mimoCartao, "space-y-5")} aria-label={`Rede ${rede.rede}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl">{rede.rede}</h2>
                <p className="text-sm text-muted-foreground">{periodoRede(rede)}</p>
              </div>
              <div className="flex gap-2">
                <Button disabled={pdf.isPending} onClick={() => pdf.mutate({ rede, em: dados.em })}>
                  <FileText aria-hidden="true" />
                  {pdf.isPending ? "Gerando…" : "PDF para o gestor"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => baixarCsv(csvFaturamentoRede(rede), arquivoRede(rede, "csv"))}
                >
                  <Download aria-hidden="true" />
                  CSV
                </Button>
              </div>
            </div>
            {pdf.isError && (
              <MimoAviso tom="erro" role="alert">
                Não foi possível gerar o PDF. Tente novamente.
              </MimoAviso>
            )}
            <dl className="grid gap-3 sm:grid-cols-3">
              <MimoIndicador rotulo="Faturamento" valor={dinheiro(rede.centavos)} />
              <MimoIndicador
                rotulo="Lojas que compraram"
                valor={`${rede.compraram.length} de ${rede.lojas}`}
              />
              <MimoIndicador rotulo="Notas emitidas" valor={rede.notas} />
            </dl>
            {(rede.conferir.length > 0 ||
              rede.semCnpj > 0 ||
              rede.parciaisSemValor > 0 ||
              dados.invalidas > 0) && (
              <details className="rounded-xl border border-accent-foreground/20 bg-accent/60 px-4 py-3 text-sm">
                <summary className="cursor-pointer font-medium">
                  Conferir antes de enviar (não sai no PDF)
                </summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {rede.semCnpj > 0 && (
                    <li>{rede.semCnpj} loja(s) sem CNPJ na Carteira: as compras não aparecem.</li>
                  )}
                  {rede.parciaisSemValor > 0 && (
                    <li>
                      {rede.parciaisSemValor} nota(s) com devolução parcial sem valor no Omie
                      ficaram de fora.
                    </li>
                  )}
                  {dados.invalidas > 0 && (
                    <li>
                      {dados.invalidas} nota(s) do período, de qualquer cliente, vieram incompletas
                      do Omie e ficaram de fora.
                    </li>
                  )}
                  {rede.conferir.map((c) => (
                    <li key={c.cnpj}>
                      {c.cliente} ({mascararDocumento(c.cnpj)}), {dinheiro(c.centavos)}: parece da
                      rede, mas não está nela na Carteira e não foi somado.
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <Tabela
              titulo="Por mês"
              colunas={["Mês", "Notas", "Faturamento"]}
              linhas={rede.porMes.map((m) => [rotuloMes(m.mes), m.notas, dinheiro(m.centavos)])}
            />
            <Tabela
              titulo="Por loja"
              colunas={["Loja", "CNPJ", "Cidade / UF", "Notas", "Faturamento"]}
              linhas={rede.compraram.map((l) => [
                l.nome,
                mascararDocumento(l.cnpj),
                `${l.cidade || "—"} / ${l.uf || "—"}`,
                l.notas,
                dinheiro(l.centavos),
              ])}
            />
          </section>
        </>
      )}
    </div>
  );
}

function Tabela({
  titulo,
  colunas,
  linhas,
}: {
  titulo: string;
  colunas: string[];
  linhas: (string | number)[][];
}) {
  // As duas últimas colunas são sempre números.
  const lado = (i: number) => (i >= colunas.length - 2 ? "text-right tabular-nums" : "text-left");
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="pb-2 text-left font-medium">{titulo}</caption>
        <thead className="bg-muted/60 text-xs text-muted-foreground">
          <tr>
            {colunas.map((c, i) => (
              <th key={c} scope="col" className={cn("whitespace-nowrap p-3", lado(i))}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, n) => (
            <tr key={n} className="border-t">
              {l.map((v, i) => (
                <td key={i} className={cn("p-3", lado(i))}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
          {!linhas.length && (
            <tr>
              <td colSpan={colunas.length} className="p-3 text-muted-foreground">
                Nenhuma compra no período.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
