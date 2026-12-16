import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { baixarCsv } from "@/lib/mimo-carteira-exportacao";
import { pilotoABMimo } from "@/lib/mimo-piloto-ab.functions";
import type { ResultadoPilotoAB } from "@/lib/mimo-piloto-ab";
import { gerarCsv } from "@/lib/mimo-relatorio";
import { MimoAviso } from "./mimo-ui";

type Lado = { A: ResultadoPilotoAB; B: ResultadoPilotoAB };

const brl = (c: number | null) => (c === null ? "—" : (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const pct = (v: number | null) => (v === null ? "—" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const num = (v: number | null) => (v === null ? "—" : v.toLocaleString("pt-BR"));

const LINHAS: { rotulo: string; como: string; valor: (r: ResultadoPilotoAB) => string; destaque?: boolean }[] = [
  { rotulo: "Leads recebidos", como: "Clientes únicos que entraram no funil", valor: (r) => num(r.leads) },
  { rotulo: "Clientes que pediram o catálogo", como: "Aceitaram ou pediram", valor: (r) => num(r.pediramCatalogo), destaque: true },
  { rotulo: "Catálogos enviados", como: "Receberam o PDF do agente", valor: (r) => num(r.catalogos) },
  { rotulo: "Clientes abordados pelo Matheus", como: "Mensagem de uma pessoa da equipe", valor: (r) => num(r.abordados) },
  { rotulo: "Clientes que responderam ao Matheus", como: "Escreveram depois da abordagem", valor: (r) => num(r.responderam) },
  { rotulo: "Clientes que solicitaram proposta", como: "Lead em negociação ou com pedido", valor: (r) => num(r.pediramProposta), destaque: true },
  { rotulo: "Propostas apresentadas", como: "Pedido criado no Tira-pedido", valor: (r) => num(r.propostas) },
  { rotulo: "Clientes que fecharam pedido", como: "Pedido confirmado ou além, sem amostra", valor: (r) => num(r.compradores), destaque: true },
  { rotulo: "Conversão comercial", como: "Compradores ÷ leads", valor: (r) => pct(r.conversao) },
  { rotulo: "Faturamento", como: "Pedidos fechados, sem frete do cliente", valor: (r) => brl(r.faturamento) },
  { rotulo: "Ticket médio", como: "Faturamento ÷ pedidos", valor: (r) => brl(r.ticket) },
  { rotulo: "Aceite do catálogo", como: "Pediram catálogo ÷ leads", valor: (r) => pct(r.taxaCatalogo) },
  { rotulo: "Proposta por catálogo", como: "Solicitaram proposta ÷ catálogos enviados", valor: (r) => pct(r.taxaProposta) },
  { rotulo: "Fechamento", como: "Compradores ÷ clientes com proposta", valor: (r) => pct(r.taxaFechamento) },
  { rotulo: "Abordagem em até 5 min (só B)", como: "Passagens em horário comercial (seg–sex, 8h–18h)", valor: (r) => (r.passagensNoHorario ? `${pct(r.dentroDe5min)} de ${r.passagensNoHorario}` : "—") },
];

const diaBr = (d: string) => d.slice(5).split("-").reverse().join("/");

/** Piloto A×B da jornada comercial (16 a 18/12/2026): A = fluxo atual, B = catálogo e consultor na hora. */
export function MimoPilotoAB() {
  const consultar = useServerFn(pilotoABMimo);
  const q = useQuery({ queryKey: ["mimo-piloto-ab"], queryFn: () => consultar(), staleTime: 60_000,
    // Uma leitura que falha de passagem não deve virar erro na tela: tenta mais 2 vezes antes de avisar.
    retry: 2, retryDelay: (n) => 1500 * (n + 1) });
  const [dia, setDia] = useState<string>("total");
  if (q.isPending) return q.failureCount > 0
    ? <p className="text-sm text-muted-foreground">A leitura falhou; tentando de novo…</p>
    : <p className="text-sm text-muted-foreground">Carregando o piloto…</p>;
  if (q.isError) return <MimoAviso tom="erro" role="alert">Não foi possível ler o piloto: {q.error.message}</MimoAviso>;
  const r = q.data;
  if (!r.permitido) return <MimoAviso>Só a gestão vê o piloto.</MimoAviso>;
  if (!r.comecou) return <MimoAviso>O piloto começa em 16/12 às 00:00. Até lá, todos os leads seguem o fluxo atual.</MimoAviso>;
  const lado: Lado = dia === "total" ? r.total : (r.dias.find((d) => d.dia === dia) ?? r.total);
  const exportar = () =>
    baixarCsv(gerarCsv(["Recorte", "Indicador", "Como medir", "Atual (A)", "Proposta (B)"],
      [{ dia: "total", ...r.total }, ...r.dias].flatMap((d) =>
        LINHAS.map((l) => [d.dia === "total" ? "Total" : diaBr(d.dia), l.rotulo, l.como, l.valor(d.A), l.valor(d.B)]))),
    "piloto-ab-televendas.csv");
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Conversas novas de 16 a 18/12, divididas pelo telefone (metade em cada grupo). A = fluxo atual. B = abertura humanizada,
        perfil, estado e ramo, catálogo e o Matheus assume em até 5 min. Cada cliente conta uma vez por etapa, no dia em que entrou.
      </p>
      <p className="text-sm text-muted-foreground">
        {r.bDesde
          ? `O B conta a partir de ${new Date(r.bDesde).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}, quando passou a fazer as três perguntas. O A conta desde 16/12.`
          : "O B passou a fazer três perguntas antes do catálogo e começa a contar no primeiro lead que chegar a elas. O A conta desde 16/12."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {["total", ...r.dias.map((d) => d.dia)].map((d) => (
          <Button key={d} size="sm" variant={dia === d ? "default" : "outline"} onClick={() => setDia(d)}>
            {d === "total" ? "Três dias" : diaBr(d)}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={exportar}>Exportar CSV</Button>
        <Button size="sm" variant="ghost" onClick={() => q.refetch()} disabled={q.isFetching}>Atualizar</Button>
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left">
            <tr>
              <th className="px-3 py-2">Indicador</th>
              <th className="px-3 py-2">Como medir</th>
              <th className="px-3 py-2 text-right">Atual (A)</th>
              <th className="px-3 py-2 text-right">Proposta (B)</th>
            </tr>
          </thead>
          <tbody>
            {LINHAS.map((l) => (
              <tr key={l.rotulo} className={l.destaque ? "border-t bg-primary/5" : "border-t"}>
                <td className="px-3 py-2 font-medium">{l.rotulo}</td>
                <td className="px-3 py-2 text-muted-foreground">{l.como}</td>
                <td className="px-3 py-2 text-right tabular-nums">{l.valor(lado.A)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{l.valor(lado.B)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        "Solicitaram proposta" conta o lead marcado como Em negociação ou com pedido criado: ao receber o pedido de proposta,
        mude a etapa do lead.
      </p>
    </div>
  );
}
