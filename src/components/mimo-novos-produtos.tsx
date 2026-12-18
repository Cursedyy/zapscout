import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoIndicador, mimoCartao } from "@/components/mimo-ui";
import { cn } from "@/lib/utils";
import { MimoEstudoMercado } from "@/components/mimo-estudo-mercado";
import { buscarNovoProdutoMimo, estudarNovoProdutoMimo } from "@/lib/mimo-mercado.functions";
import { resumirOfertas } from "@/lib/mimo-novos-produtos";

const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function MimoNovosProdutos() {
  const buscar = useServerFn(buscarNovoProdutoMimo);
  const [produto, setProduto] = useState("");
  const busca = useMutation({ mutationFn: (nome: string) => buscar({ data: { produto: nome } }) });
  const estudar = useServerFn(estudarNovoProdutoMimo);
  const estudo = useMutation({
    mutationFn: (nome: string) => estudar({ data: { produto: nome } }),
  });
  const pesquisando = busca.isPending || estudo.isPending;
  const ofertas = busca.data ?? [];
  const resumo = resumirOfertas(ofertas);

  return (
    <div className={cn(mimoCartao, "space-y-4")}>
      <div>
        <h2 className="text-lg">Estudar novos produtos</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Pesquise um produto que a MiMo ainda não tem. Você recebe um estudo com dados públicos da
          Scanntech e da NielsenIQ e os preços de vitrine do Google Shopping.
        </p>
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (pesquisando) return;
          busca.mutate(produto.trim());
          estudo.mutate(produto.trim());
        }}
      >
        <Input
          className="h-9 w-full sm:w-80"
          aria-label="Produto para pesquisar"
          placeholder="Ex.: pasta de amendoim"
          value={produto}
          maxLength={80}
          onChange={(e) => setProduto(e.target.value)}
        />
        <Button type="submit" size="sm" disabled={pesquisando || produto.trim().length < 2}>
          <Search aria-hidden="true" className="size-4" />
          {pesquisando ? "Pesquisando…" : "Pesquisar"}
        </Button>
      </form>
      {estudo.isPending && (
        <p role="status" className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2
            aria-hidden="true"
            className="size-6 shrink-0 text-primary motion-safe:animate-spin"
          />
          Montando o estudo de mercado. Pode levar até um minuto e meio…
        </p>
      )}
      {estudo.isError && (
        <p role="alert" className="text-sm text-destructive">
          Estudo: {estudo.error.message}
        </p>
      )}
      {estudo.data && <MimoEstudoMercado produto={estudo.variables} estudo={estudo.data} />}
      {busca.isError && (
        <p role="alert" className="text-sm text-destructive">
          Preços: {busca.error.message}
        </p>
      )}
      {busca.isSuccess && !resumo && (
        <p role="status" className="text-sm text-muted-foreground">
          Nenhuma oferta encontrada para “{busca.variables}”. Tente um nome mais simples.
        </p>
      )}
      {resumo && (
        <>
          <p role="status" className="text-sm">
            {ofertas.length} ofertas para <strong>{busca.variables}</strong>. Lojas que mais
            aparecem: {resumo.lojas.map((l) => `${l.nome} (${l.quantidade})`).join(", ")}.
          </p>
          <dl className="grid gap-3 sm:grid-cols-3">
            <MimoIndicador rotulo="Menor preço" valor={reais.format(resumo.menor)} />
            <MimoIndicador rotulo="Preço do meio" valor={reais.format(resumo.mediano)} />
            <MimoIndicador rotulo="Maior preço" valor={reais.format(resumo.maior)} />
          </dl>
          <p className="text-xs text-muted-foreground">
            Os tamanhos variam: confira o peso no nome antes de comparar preços.
          </p>
          <ul className="max-h-[32rem] divide-y divide-border overflow-y-auto">
            {ofertas.map((o, i) => (
              <li key={i} className="flex items-center gap-3 py-2 text-sm">
                {o.foto ? (
                  <img
                    src={o.foto}
                    alt=""
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="size-12 shrink-0 rounded-md bg-white object-contain"
                  />
                ) : (
                  <div aria-hidden="true" className="size-12 shrink-0 rounded-md bg-muted" />
                )}
                <div className="min-w-0 flex-1">
                  {o.link ? (
                    <a
                      href={o.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium underline-offset-2 hover:underline"
                    >
                      {o.nome}
                    </a>
                  ) : (
                    <span className="font-medium">{o.nome}</span>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {o.loja}
                    {o.nota !== null && ` · nota ${o.nota.toLocaleString("pt-BR")}`}
                    {o.avaliacoes !== null &&
                      ` · ${o.avaliacoes.toLocaleString("pt-BR")} avaliações`}
                  </p>
                </div>
                <span className="shrink-0 font-medium tabular-nums">{reais.format(o.preco)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
