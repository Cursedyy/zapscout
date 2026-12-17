import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { relatorioEstoqueOmie } from "@/lib/mimo-relatorios-omie.functions";
import { csvEstoque, rotuloEmbalagem, totaisEstoque, type LinhaEstoque } from "@/lib/mimo-estoque";
import { hojeMimo } from "@/lib/mimo-periodo";
import { MimoDemandaPainel } from "./mimo-demanda-painel";
import { MimoAviso, MimoIndicador, MimoRecolhivel, MimoSelo, mimoCampo } from "./mimo-ui";
import { cn } from "@/lib/utils";

const dinheiro = (c: number | null) =>
  c === null ? "—" : (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const quantidade = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const tabela = "overflow-x-auto rounded-2xl border border-border bg-card";
const vazio =
  "rounded-2xl border border-dashed border-border bg-card/60 p-6 text-center text-sm text-muted-foreground";

type BaseCusto = "omie" | "arvore";
type Grupo = "todos" | "venda" | "outros" | "minimo";

function baixar(conteudo: string, nome: string) {
  const u = URL.createObjectURL(new Blob([conteudo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = u;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
}

/**
 * Estoque e demanda: posição do Omie valorizada a custo e a preço da Venda Direta, e a demanda
 * faturada por produto (lida só por clique, em lotes mensais).
 */
export function MimoEstoqueAba() {
  const consultar = useServerFn(relatorioEstoqueOmie);
  const [data, setData] = useState(() => hojeMimo());
  const [base, setBase] = useState<BaseCusto>("omie");
  const [grupo, setGrupo] = useState<Grupo>("todos");
  const [busca, setBusca] = useState("");
  const dataValida = /^\d{4}-\d{2}-\d{2}$/.test(data) && data <= hojeMimo();
  const q = useQuery({
    queryKey: ["mimo-omie-estoque", data],
    queryFn: async () => {
      const r = await consultar({ data: { data } });
      if (!r.disponivel) throw Error(r.mensagem);
      return r.resultado;
    },
    enabled: dataValida,
    staleTime: 60000,
    retry: false,
  });
  const linhas = useMemo(() => {
    const termo = semAcento(busca.trim());
    return (q.data?.linhas ?? []).filter(
      (l: LinhaEstoque) =>
        (grupo === "todos" || (grupo === "minimo" ? l.abaixoMinimo : l.grupo === grupo)) &&
        (!termo || semAcento(`${l.produto} ${l.codigo}`).includes(termo)),
    );
  }, [q.data, grupo, busca]);
  const filtrado = grupo !== "todos" || busca.trim() !== "";
  const t = totaisEstoque(linhas);
  const valorCusto = base === "omie" ? t.valorCustoOmie : t.valorCustoArvore;
  const semCusto = base === "omie" ? t.semCustoOmie : t.semCustoArvore;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="estoque-data">Posição em</Label>
          <Input
            id="estoque-data"
            type="date"
            max={hojeMimo()}
            value={data}
            onChange={(e) => setData(e.target.value)}
          />
        </div>
        <label className="grid gap-1.5 text-sm">
          Base do custo
          <select
            aria-label="Base do custo"
            className={cn(mimoCampo, "h-10")}
            value={base}
            onChange={(e) => setBase(e.target.value as BaseCusto)}
          >
            <option value="omie">Custo médio do Omie</option>
            <option value="arvore">Custo da Árvore Comercial</option>
          </select>
        </label>
        <label className="grid gap-1.5 text-sm">
          Mostrar
          <select
            aria-label="Mostrar"
            className={cn(mimoCampo, "h-10")}
            value={grupo}
            onChange={(e) => setGrupo(e.target.value as Grupo)}
          >
            <option value="todos">Tudo</option>
            <option value="venda">Produtos de venda</option>
            <option value="outros">Insumos e outros</option>
            <option value="minimo">Abaixo do mínimo</option>
          </select>
        </label>
        <div className="grid min-w-48 flex-1 gap-1.5">
          <Label htmlFor="estoque-busca">Buscar</Label>
          <Input
            id="estoque-busca"
            placeholder="Produto ou código"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <Button
          variant="outline"
          disabled={!q.data}
          onClick={() => baixar(csvEstoque(linhas), `mimo-estoque-${data}.csv`)}
        >
          <Download />
          CSV do estoque
        </Button>
      </div>
      {!dataValida && (
        <MimoAviso tom="erro" role="alert">
          Escolha uma data até hoje.
        </MimoAviso>
      )}
      {q.isLoading && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          Consultando o estoque no Omie…
        </p>
      )}
      {q.isError && (
        <MimoAviso tom="erro" role="alert">
          {q.error instanceof Error && q.error.message
            ? q.error.message
            : "Não foi possível consultar o Omie. Tente novamente em instantes."}
        </MimoAviso>
      )}
      <MimoDemandaPainel estoque={q.data?.linhas ?? null} base={base} grupo={grupo} busca={busca} />
      {q.data && (
        <>
          <h2 className="text-base font-semibold">Posição de estoque</h2>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MimoIndicador rotulo="Itens com saldo" valor={`${t.comSaldo} de ${t.itens}`} />
            <MimoIndicador
              rotulo={
                base === "omie"
                  ? "Estoque a preço de custo (Omie)"
                  : "Estoque a preço de custo (Árvore)"
              }
              valor={dinheiro(valorCusto)}
            />
            <MimoIndicador
              rotulo="Estoque a preço de venda (Venda Direta)"
              valor={dinheiro(t.valorVenda)}
            />
            <MimoIndicador rotulo="Abaixo do mínimo" valor={t.abaixoMinimo} />
          </dl>
          {(semCusto > 0 || t.semPrecoVenda > 0 || q.data.tabela === 0) && (
            <MimoAviso role="status">
              {q.data.tabela === 0
                ? "A Árvore Comercial ainda não tem a tabela Venda Direta: o valor a preço de venda não pôde ser calculado. "
                : ""}
              {semCusto > 0 &&
                `${semCusto} item(ns) com saldo ficaram fora do valor a custo por não terem custo nesta base. `}
              {t.semPrecoVenda > 0 &&
                `${t.semPrecoVenda} produto(s) de venda com saldo ficaram fora do valor a preço de venda. `}
              O motivo aparece em cada linha.
            </MimoAviso>
          )}
          {linhas.length ? (
            <div className={tabela}>
              <Table aria-label="Posição de estoque">
                <TableHeader>
                  <TableRow>
                    {[
                      "Produto",
                      "Saldo",
                      "Mínimo",
                      "Custo unit.",
                      "Valor a custo",
                      "Preço de venda",
                      "Valor a preço de venda",
                    ].map((h) => (
                      <TableHead key={h} className="whitespace-nowrap">
                        {h}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {linhas.map((l) => (
                    <TableRow key={l.id} className="align-top">
                      <TableCell>
                        <p className="font-medium">{l.produto}</p>
                        <p className="text-xs text-muted-foreground">
                          {[
                            l.codigo,
                            rotuloEmbalagem(l),
                            l.grupo === "outros" ? "Insumo/outros" : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        {l.avisos.length > 0 && (
                          <p className="text-xs text-muted-foreground">{l.avisos.join("; ")}</p>
                        )}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {quantidade(l.saldo)}
                        {l.reservado > 0 && (
                          <p className="text-xs text-muted-foreground">
                            {quantidade(l.reservado)} reservado
                          </p>
                        )}
                        {l.pendente > 0 && (
                          <p className="text-xs text-muted-foreground">
                            {quantidade(l.pendente)} em pedidos
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {l.minimo > 0 ? quantidade(l.minimo) : "—"}
                        {l.abaixoMinimo && <MimoSelo className="ml-2">Abaixo</MimoSelo>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {dinheiro(base === "omie" ? l.custoOmie : l.custoArvore)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {dinheiro(base === "omie" ? l.valorCustoOmie : l.valorCustoArvore)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {dinheiro(l.precoVenda)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-medium tabular-nums">
                        {dinheiro(l.valorVenda)}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/50 font-semibold tabular-nums">
                    <TableCell colSpan={4}>
                      {filtrado ? `Totais do filtro (${linhas.length} itens)` : "Totais"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{dinheiro(valorCusto)}</TableCell>
                    <TableCell />
                    <TableCell className="whitespace-nowrap">{dinheiro(t.valorVenda)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className={vazio}>
              {q.data.linhas.length
                ? "Nenhum item neste filtro."
                : q.data.omie.situacao === "sem_registros"
                  ? `O Omie respondeu que não há registros de estoque nessa data: ${q.data.omie.mensagem}`
                  : `O Omie retornou uma lista de estoque vazia (${q.data.omie.totalRegistros} registros em ${q.data.omie.totalPaginas} página(s)).`}
            </p>
          )}
          {q.data.omie.totalRegistros !== null && (
            <p className="text-xs text-muted-foreground">
              O Omie informou {q.data.omie.totalRegistros.toLocaleString("pt-BR")} registro(s) em{" "}
              {q.data.omie.totalPaginas?.toLocaleString("pt-BR")} página(s); o painel leu{" "}
              {q.data.lidos.toLocaleString("pt-BR")}.
            </p>
          )}
          <MimoRecolhivel titulo="Como os valores são calculados">
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                Quantidade, estoque mínimo e custo médio vêm da posição de estoque do Omie na data
                escolhida, para o local de estoque configurado (código {q.data.localEstoque}). O
                painel só consulta: entradas, saídas e ajustes continuam sendo feitos no Omie.
              </li>
              <li>
                Preço de venda = tabela Venda Direta da Árvore Comercial, por unidade, multiplicada
                pelas unidades da embalagem do item (unidade, display com 15 ou caixa, conforme a
                descrição no Omie).
              </li>
              <li>
                Insumos e embalagens não têm preço de venda. Saldo negativo aparece na lista, mas
                não entra nos valores.
              </li>
              <li>Item sem custo, sem preço ou com embalagem não identificada fica em branco.</li>
            </ul>
          </MimoRecolhivel>
          {q.data.invalidos > 0 && (
            <p className="text-xs text-muted-foreground">
              {q.data.invalidos} registro(s) do Omie sem os campos necessários foram ignorados.
            </p>
          )}
        </>
      )}
    </div>
  );
}
