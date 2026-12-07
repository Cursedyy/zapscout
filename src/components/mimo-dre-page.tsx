import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Calculator, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { consultarDreMimo, salvarDreMimo } from "@/lib/mimo-dre.functions";
import { lerPlanilhaDre, LINHAS_DRE, MESES_DRE, type ChaveDre, type Dre } from "@/lib/mimo-dre";
import { cn } from "@/lib/utils";
import { MimoCarregando } from "./mimo-carregando";
import { MimoAviso, MimoCabecalho, MimoIndicador, mimoCampo, mimoCartao } from "./mimo-ui";

type Valor = number | null | undefined;
const VAZIO = "—";
const brl = (v: Valor) =>
  v == null ? VAZIO : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (v: Valor) =>
  v == null
    ? VAZIO
    : v.toLocaleString("pt-BR", {
        style: "percent",
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      });
const num = (v: Valor) => (v == null ? VAZIO : v.toLocaleString("pt-BR"));
const pp = (v: number) =>
  `${(v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} p.p.`;
const formato = { valor: brl, total: brl, pct, num };
const razao = (a: Valor, b: Valor) => (a == null || b == null || b === 0 ? null : a / b);

const CARTOES: [string, ChaveDre, ChaveDre | null][] = [
  ["Faturamento", "receita_bruta", null],
  ["Lucro bruto", "lucro_bruto", "margem_bruta"],
  ["Margem de contribuição", "margem_contribuicao", "margem_contribuicao_pct"],
  ["EBITDA gerencial ajustado", "ebitda", "margem_ebitda"],
  ["Resultado líquido", "resultado_liquido", "margem_liquida"],
];

export function MimoDrePage() {
  const qc = useQueryClient();
  const consultar = useServerFn(consultarDreMimo);
  const salvar = useServerFn(salvarDreMimo);
  const q = useQuery({ queryKey: ["mimo-dre"], queryFn: () => consultar() });
  const arquivo = useRef<HTMLInputElement>(null);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const importar = useMutation({
    mutationFn: async (file: File) => {
      const dre: Dre = await lerPlanilhaDre(file);
      await salvar({ data: dre });
    },
    onSuccess: () => {
      setEscolhido(null);
      return qc.invalidateQueries({ queryKey: ["mimo-dre"] });
    },
  });

  const opcoes = (q.data?.anos ?? []).flatMap((a) =>
    Object.keys(a.meses)
      .map(Number)
      .sort((x, y) => y - x)
      .map((m) => ({
        id: `${a.ano}-${m}`,
        rotulo: `${MESES_DRE[m - 1]}/${a.ano}`,
        ano: a,
        mes: a.meses[String(m)],
      })),
  );
  // Abre no mês mais recente com realizado; sem nenhum, no mais recente orçado.
  const atual =
    opcoes.find((o) => o.id === escolhido) ??
    opcoes.find((o) => o.mes.realizado.receita_bruta != null) ??
    opcoes[0];

  return (
    <section className="mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-8 md:py-8">
      <MimoCabecalho
        faixa="Dashboard"
        titulo="DRE"
        icon={Calculator}
        descricao={
          atual
            ? `DRE gerencial do Tele-venda, orçado e realizado. Planilha importada em ${new Date(atual.ano.atualizadoEm).toLocaleString("pt-BR")}.`
            : "DRE gerencial do Tele-venda, orçado e realizado."
        }
      >
        {opcoes.length > 0 && (
          <select
            aria-label="Mês da DRE"
            className={cn(mimoCampo, "w-auto")}
            value={atual?.id}
            onChange={(e) => setEscolhido(e.target.value)}
          >
            {opcoes.map((o) => (
              <option key={o.id} value={o.id}>
                {o.rotulo}
              </option>
            ))}
          </select>
        )}
        <input
          ref={arquivo}
          type="file"
          accept=".xlsx"
          aria-label="Planilha da DRE"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) importar.mutate(file);
          }}
        />
        <Button
          variant="outline"
          disabled={importar.isPending || !q.data || q.data.migracaoPendente}
          onClick={() => arquivo.current?.click()}
        >
          <Upload aria-hidden="true" /> {importar.isPending ? "Importando…" : "Importar planilha"}
        </Button>
      </MimoCabecalho>

      {q.isLoading && <MimoCarregando />}
      {q.isError && (
        <MimoAviso tom="erro" role="alert">
          {q.error.message}
        </MimoAviso>
      )}
      {importar.isError && (
        <MimoAviso tom="erro" role="alert">
          {importar.error.message}
        </MimoAviso>
      )}
      {importar.isSuccess && <MimoAviso tom="ativo">DRE atualizada com a planilha.</MimoAviso>}
      {q.data?.migracaoPendente && (
        <MimoAviso tom="atencao">
          Falta aplicar a migração 0084 para guardar a DRE no painel.
        </MimoAviso>
      )}
      {q.data && !q.data.migracaoPendente && !atual && (
        <MimoAviso>
          Nenhuma DRE importada. Use “Importar planilha” com o modelo de DRE do Tele-venda.
        </MimoAviso>
      )}

      {atual && <Demonstrativo {...atual.mes} />}
    </section>
  );
}

function Demonstrativo({ orcado, realizado, pendentes }: Dre["meses"][string]) {
  return (
    <>
      {!!pendentes && realizado.receita_bruta != null && (
        <MimoAviso tom="atencao">
          Resultado provisório: {pendentes}{" "}
          {pendentes === 1 ? "tributo pendente" : "tributos pendentes"} de preenchimento na planilha.
        </MimoAviso>
      )}
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CARTOES.map(([rotulo, chave, margem]) => (
          <MimoIndicador
            key={chave}
            rotulo={rotulo}
            valor={
              <>
                {brl(realizado[chave])}
                <span className="mt-1 block font-sans text-xs font-normal text-muted-foreground">
                  Meta {brl(orcado[chave])} · {pct(razao(realizado[chave], orcado[chave]))} da meta
                  {margem && <> · margem {pct(realizado[margem])}</>}
                </span>
              </>
            }
          />
        ))}
        <MimoIndicador
          rotulo="Clientes únicos faturados"
          valor={
            <>
              {num(realizado.clientes)}
              <span className="mt-1 block font-sans text-xs font-normal text-muted-foreground">
                Meta {num(orcado.clientes)}
              </span>
            </>
          }
        />
      </dl>
      <div className={cn(mimoCartao, "overflow-x-auto p-0")}>
        <Table aria-label="Demonstrativo de resultado">
          <TableHeader>
            <TableRow>
              <TableHead>Demonstrativo</TableHead>
              {[
                "Orçado",
                "% fat. orçado",
                "Realizado",
                "% fat. realizado",
                "Desvio",
                "Cobertura",
              ].map((h) => (
                <TableHead key={h} className="text-right">
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {LINHAS_DRE.map(([chave, rotulo, tipo]) => {
              const o = orcado[chave];
              const r = realizado[chave];
              const f = formato[tipo];
              const reais = tipo === "valor" || tipo === "total";
              const desvio = o == null || r == null ? null : r - o;
              return (
                <TableRow
                  key={chave}
                  className={cn(
                    tipo === "total" && "bg-muted/50 font-semibold",
                    tipo === "pct" && "text-muted-foreground",
                  )}
                >
                  <TableCell>{rotulo}</TableCell>
                  {[
                    f(o),
                    reais ? pct(razao(o, orcado.receita_bruta)) : "",
                    f(r),
                    reais ? pct(razao(r, realizado.receita_bruta)) : "",
                    desvio === null ? VAZIO : tipo === "pct" ? pp(desvio) : f(desvio),
                    pct(razao(r, o)),
                  ].map((v, i) => (
                    <TableCell key={i} className="whitespace-nowrap text-right tabular-nums">
                      {v}
                    </TableCell>
                  ))}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Percentuais sobre o faturamento bruto. Cobertura = realizado ÷ orçado; em custos e tributos,
        acima de 100% significa gasto maior que o previsto. Travessão = não preenchido na planilha.
      </p>
    </>
  );
}
