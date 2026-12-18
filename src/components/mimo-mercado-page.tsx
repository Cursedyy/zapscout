import { useDeferredValue, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Globe2, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoNovosProdutos } from "@/components/mimo-novos-produtos";
import {
  MimoCabecalho,
  MimoIndicador,
  MimoSelo,
  mimoCampo,
  mimoCartao,
  type MimoTom,
} from "@/components/mimo-ui";
import { consultarMercadoMimo, produtosMercadoMimo } from "@/lib/mimo-mercado.functions";
import {
  CATEGORIAS_MERCADO,
  CATEGORIAS_OPCIONAIS,
  LIMITE_LINHAS,
  REGIOES,
  UFS,
  type CategoriaMercado,
  type FiltroMercado,
  type ProdutoMercado,
} from "@/lib/mimo-mercado";

const NIVEIS = [
  ["regiao", "Região"],
  ["uf", "UF"],
  ["cidade", "Cidade"],
] as const;
const ROTULO_CONFIANCA = {
  alta: "Confiança alta",
  media: "Confiança média",
  baixa: "Confiança baixa",
};
const TOM_CONFIANCA: Record<keyof typeof ROTULO_CONFIANCA, MimoTom> = {
  alta: "ativo",
  media: "neutro",
  baixa: "atencao",
};
const SIGLAS_UF = Object.values(UFS).sort();
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const toneladas = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const reais = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});
const porcento = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const PRECO_MAXIMO_KG = 100_000;
const seletor = cn(mimoCampo, "w-auto");
const foco = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function MimoMercadoPage() {
  const consultar = useServerFn(consultarMercadoMimo);
  const [categorias, setCategorias] = useState<CategoriaMercado[]>(
    // Aproximações amplas (biscoito doce, massas, salgadinhos) dominariam o total; ficam opcionais.
    CATEGORIAS_MERCADO.filter((c) => !CATEGORIAS_OPCIONAIS.includes(c.id)).map((c) => c.id),
  );
  const [nivel, setNivel] = useState<FiltroMercado["nivel"]>("uf");
  const [regiao, setRegiao] = useState<FiltroMercado["regiao"]>(null);
  const [uf, setUf] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [preco, setPreco] = useState("");
  const precoDigitado = useDeferredValue(preco).trim();
  const precoKg = Number(precoDigitado.replace(/\./g, "").replace(",", "."));
  const precoValido = Number.isFinite(precoKg) && precoKg > 0 && precoKg <= PRECO_MAXIMO_KG;
  const filtro: FiltroMercado = {
    categorias,
    nivel,
    regiao,
    uf,
    busca: useDeferredValue(busca),
    precoKg: precoDigitado && precoValido ? precoKg : null,
  };
  const consulta = useQuery({
    queryKey: ["mimo", "mercado", filtro],
    queryFn: () => consultar({ data: filtro }),
    enabled: categorias.length > 0,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });
  const listarProdutos = useServerFn(produtosMercadoMimo);
  const produtos = useQuery({
    queryKey: ["mimo", "mercado", "produtos"],
    queryFn: () => listarProdutos(),
    staleTime: 60_000,
  });
  const [produtoAtivo, setProdutoAtivo] = useState<string | null>(null);
  const verProduto = (p: ProdutoMercado) => {
    if (!p.categoria) return;
    setProdutoAtivo(p.codigo);
    setCategorias([p.categoria]);
    setPreco(p.precoKg === null ? "" : p.precoKg.toFixed(2).replace(".", ","));
  };
  const semMercado = (produtos.data ?? []).filter((p) => !p.categoria);
  const alternar = (id: CategoriaMercado) =>
    setCategorias((atual) => (atual.includes(id) ? atual.filter((c) => c !== id) : [...atual, id]));
  const dados = consulta.data;
  const temValor = filtro.precoKg !== null;

  return (
    <section
      className="mx-auto max-w-6xl space-y-6 p-4 pb-24 md:p-8 md:pb-24"
      aria-labelledby="mimo-mercado-titulo"
    >
      <MimoCabecalho
        id="mimo-mercado-titulo"
        faixa="Gestão"
        titulo="Inteligência de mercado"
        icon={Globe2}
        descricao="Tamanho estimado do mercado das categorias MiMo por Região, UF e Cidade."
      />

      <div className="flex gap-3 rounded-xl border border-accent-foreground/20 bg-accent/60 px-4 py-3 text-sm">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--warning)]" />
        <p>
          <strong>Estimativa, não venda auditada.</strong> Consumo domiciliar por pessoa da POF/IBGE
          {dados ? ` ${dados.anoPof - 1}-${dados.anoPof}` : ""} (por UF) × população estimada IBGE
          {dados ? ` ${dados.anoPopulacao}` : ""}. Cidades da mesma UF usam o mesmo consumo por
          pessoa. Não inclui consumo fora de casa nem mostra concorrentes. Para venda real por
          marca, só auditoria contratada (Scanntech, NielsenIQ).
        </p>
      </div>

      <div className={cn(mimoCartao, "space-y-3")}>
        <div>
          <h2 className="text-lg">Produtos MiMo</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Todo produto ativo do cadastro aparece aqui sozinho. Escolha um para ver o mercado da
            categoria dele com o preço de tabela por kg.
          </p>
        </div>
        {produtos.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Carregando produtos…
          </p>
        ) : produtos.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {produtos.error.message}
          </p>
        ) : (
          <>
            {CATEGORIAS_MERCADO.map((c) => {
              const itens = produtos.data.filter((p) => p.categoria === c.id);
              if (itens.length === 0) return null;
              return (
                <div key={c.id} className="space-y-1.5">
                  <p className="text-xs text-muted-foreground">{c.nome}</p>
                  <div className="flex flex-wrap gap-2">
                    {itens.map((p) => (
                      <button
                        key={p.codigo}
                        type="button"
                        aria-pressed={produtoAtivo === p.codigo}
                        onClick={() => verProduto(p)}
                        className={cn(
                          "rounded-lg border px-3 py-1.5 text-left text-sm transition-colors",
                          foco,
                          produtoAtivo === p.codigo
                            ? "border-primary bg-primary/15 font-medium"
                            : "border-border bg-card hover:bg-muted",
                        )}
                      >
                        {p.nome}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {semMercado.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">
                  Sem categoria de mercado no IBGE — o nome ou a linha do cadastro não indicam
                  nenhuma das categorias abaixo
                </p>
                <ul className="flex flex-wrap gap-2">
                  {semMercado.map((p) => (
                    <li
                      key={p.codigo}
                      className="rounded-lg border border-dashed border-border px-3 py-1.5 text-sm text-muted-foreground"
                    >
                      {p.nome}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {produtos.data.length === 0 && (
              <p className="text-sm text-muted-foreground">Nenhum produto ativo no cadastro.</p>
            )}
          </>
        )}
      </div>

      <MimoNovosProdutos />

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Categorias</legend>
        <div className="flex flex-wrap gap-2">
          {CATEGORIAS_MERCADO.map((c) => {
            const ativa = categorias.includes(c.id);
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={ativa}
                onClick={() => {
                  setProdutoAtivo(null);
                  alternar(c.id);
                }}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-sm transition-colors",
                  foco,
                  ativa
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card hover:bg-muted",
                )}
              >
                {c.nome}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className={cn(mimoCartao, "flex flex-wrap items-end gap-3")}>
        <div
          role="group"
          aria-label="Agrupar por"
          className="inline-flex rounded-md border border-input bg-background p-0.5"
        >
          {NIVEIS.map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              aria-pressed={nivel === valor}
              onClick={() => setNivel(valor)}
              className={cn(
                "rounded px-3 py-1.5 text-sm transition-colors",
                foco,
                nivel === valor
                  ? "bg-accent font-medium text-accent-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Região
          <select
            className={seletor}
            value={regiao ?? ""}
            onChange={(e) => {
              setRegiao((e.target.value || null) as FiltroMercado["regiao"]);
              setUf(null);
            }}
          >
            <option value="">Todas</option>
            {Object.entries(REGIOES).map(([codigo, nome]) => (
              <option key={codigo} value={codigo}>
                {nome}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          UF
          <select
            className={seletor}
            value={uf ?? ""}
            onChange={(e) => setUf(e.target.value || null)}
          >
            <option value="">Todas</option>
            {SIGLAS_UF.filter((sigla) => {
              if (!regiao) return true;
              const codigo = Object.keys(UFS).find((k) => UFS[k] === sigla);
              return codigo?.startsWith(regiao);
            }).map((sigla) => (
              <option key={sigla} value={sigla}>
                {sigla}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Cidade
          <Input
            className="h-9 w-48"
            value={busca}
            maxLength={60}
            placeholder="Buscar cidade"
            onChange={(e) => setBusca(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Preço médio por kg (opcional)
          <Input
            className="h-9 w-40"
            inputMode="decimal"
            value={preco}
            placeholder="R$ por kg"
            onChange={(e) => {
              setProdutoAtivo(null);
              setPreco(e.target.value);
            }}
            aria-invalid={precoDigitado !== "" && !precoValido}
            aria-describedby="mimo-mercado-preco-erro"
          />
          <span id="mimo-mercado-preco-erro" role="status" className="text-destructive">
            {precoDigitado !== "" && !precoValido ? "Use um valor como 12,50" : ""}
          </span>
        </label>
      </div>

      {categorias.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center text-sm text-muted-foreground">
          Escolha pelo menos uma categoria.
        </p>
      )}
      {categorias.length > 0 && consulta.isPending && <MimoCarregando />}
      {consulta.isError && (
        <div className={cn(mimoCartao, "flex flex-wrap items-center gap-3")}>
          <p role="alert" className="text-sm text-destructive">
            {consulta.error.message}
          </p>
          <Button onClick={() => void consulta.refetch()} variant="outline" size="sm">
            Tentar novamente
          </Button>
        </div>
      )}

      {dados && categorias.length > 0 && (
        <div
          aria-busy={consulta.isFetching}
          className={cn(
            "space-y-6 motion-safe:transition-opacity",
            consulta.isFetching && "opacity-60",
          )}
        >
          <dl className="grid gap-3 sm:grid-cols-3">
            <MimoIndicador
              rotulo="População coberta"
              valor={numero.format(dados.total.populacao)}
            />
            <MimoIndicador
              rotulo="Volume estimado por ano"
              valor={`${toneladas.format(dados.total.toneladas)} t`}
            />
            <MimoIndicador
              rotulo="Valor estimado por ano"
              valor={
                dados.total.valor === null ? (
                  <span className="font-sans text-base text-muted-foreground">
                    Informe o preço por kg
                  </span>
                ) : (
                  reais.format(dados.total.valor)
                )
              }
            />
          </dl>

          <div className={mimoCartao}>
            <h2 className="text-lg">Por categoria</h2>
            <ul className="mt-3 space-y-3">
              {dados.porCategoria.map((c) => {
                const parte = dados.total.toneladas > 0 ? c.toneladas / dados.total.toneladas : 0;
                return (
                  <li key={c.id}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="font-medium">{c.nome}</span>
                      <span className="tabular-nums">
                        {toneladas.format(c.toneladas)} t
                        {c.valor !== null && ` · ${reais.format(c.valor)}`}
                      </span>
                    </div>
                    <div
                      className="mt-1 h-2 overflow-hidden rounded-full bg-muted"
                      aria-hidden="true"
                    >
                      <div
                        className="h-full origin-left rounded-full bg-primary motion-safe:transition-transform motion-safe:duration-300"
                        style={{ transform: `scaleX(${parte})` }}
                      />
                    </div>
                    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <MimoSelo tom={TOM_CONFIANCA[c.confianca]}>
                        {ROTULO_CONFIANCA[c.confianca]}
                      </MimoSelo>
                      IBGE: {c.referenciaPof}
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>

          {dados.linhas.length === 0 ? (
            <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
              <div className="max-w-md">
                <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
                  <Globe2 aria-hidden="true" className="size-6" />
                </div>
                <p className="font-medium">Nenhum local encontrado.</p>
                <p className="mt-1 text-sm text-muted-foreground">Mude a busca ou os filtros.</p>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]">
              <table className="w-full text-sm">
                <caption className="sr-only">
                  Mercado estimado por {NIVEIS.find(([v]) => v === nivel)?.[1]}
                </caption>
                <thead className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-medium">
                      #
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium">
                      {NIVEIS.find(([v]) => v === nivel)?.[1]}
                    </th>
                    {nivel !== "regiao" && (
                      <th scope="col" className="px-4 py-2 font-medium">
                        Região
                      </th>
                    )}
                    <th scope="col" className="px-4 py-2 text-right font-medium">
                      População
                    </th>
                    <th scope="col" className="px-4 py-2 text-right font-medium">
                      Toneladas/ano
                    </th>
                    {temValor && (
                      <th scope="col" className="px-4 py-2 text-right font-medium">
                        R$/ano
                      </th>
                    )}
                    <th scope="col" className="px-4 py-2 text-right font-medium">
                      % do total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dados.linhas.map((linha, i) => (
                    <tr
                      key={linha.chave}
                      className="border-b border-border last:border-0 hover:bg-muted/50"
                    >
                      <td className="px-4 py-2 tabular-nums text-muted-foreground">{i + 1}</td>
                      <td className="px-4 py-2 font-medium">{linha.nome}</td>
                      {nivel !== "regiao" && (
                        <td className="px-4 py-2 text-muted-foreground">{linha.regiao}</td>
                      )}
                      <td className="px-4 py-2 text-right tabular-nums">
                        {numero.format(linha.populacao)}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">
                        {toneladas.format(linha.toneladas)}
                      </td>
                      {temValor && (
                        <td className="px-4 py-2 text-right tabular-nums">
                          {linha.valor === null ? "—" : reais.format(linha.valor)}
                        </td>
                      )}
                      <td className="px-4 py-2 text-right tabular-nums">
                        {porcento.format(
                          dados.total.toneladas > 0 ? linha.toneladas / dados.total.toneladas : 0,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {dados.total.linhas > LIMITE_LINHAS && (
                <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
                  Mostrando os {LIMITE_LINHAS} maiores de {numero.format(dados.total.linhas)}. Use
                  os filtros para ver outros.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
