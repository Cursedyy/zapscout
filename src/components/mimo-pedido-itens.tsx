import { Fragment, useRef, useState } from "react";
import { Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Escolha } from "@/components/mimo-lead-editor";
import { CampoNumero } from "@/components/mimo-pedido-logistica";
import { codigoVendaMimo, codigosPorEmbalagemMimo } from "@/lib/mimo-codigos-produto";
import {
  descontar,
  dinheiro,
  ehEnvioSeparado,
  produtoSemEstoque,
  type ItemPedido,
  type Produto,
} from "@/lib/mimo-pedido";
import {
  caixasDisponiveis,
  capacidadeCaixa,
  comCaixas,
  maximoCaixas,
  semEmbalagem,
  textoCaixas,
  textoConversao,
  trocarModo,
  type Embalagem,
  type ModoLancamento,
} from "@/lib/mimo-pedido-embalagem";

type Linha = { chave: string; produto?: Produto; item?: ItemPedido };

function linhasDoPedido(catalogo: Produto[], itens: ItemPedido[], editavel: boolean): Linha[] {
  const primeirasPorCodigo = new Map<string, ItemPedido>();
  for (const item of itens) {
    if (!item.brinde && !primeirasPorCodigo.has(item.codigo))
      primeirasPorCodigo.set(item.codigo, item);
  }
  const doCatalogo = editavel
    ? catalogo
        .filter((produto) => produto.ativo)
        .map((produto) => ({
          chave: `catalogo:${produto.codigo}`,
          produto,
          item: primeirasPorCodigo.get(produto.codigo),
        }))
    : [];
  const incluidos = new Set(doCatalogo.map(({ item }) => item?.id));
  return [
    ...doCatalogo,
    ...itens.filter(({ id }) => !incluidos.has(id)).map((item) => ({ chave: item.id, item })),
  ];
}

function totalDaLinha(item?: ItemPedido): string {
  if (!item) return "—";
  if (item.brinde) return dinheiro(0);
  try {
    return dinheiro(descontar(item.precoNegociado * item.quantidade, item.desconto));
  } catch {
    return "—";
  }
}

function precoPorUnidade(preco: number | null | undefined, unidade?: string): string {
  if (preco == null) return "—";
  const embalagem = unidade?.trim().toLowerCase();
  if (embalagem === "unidade") return dinheiro(preco);
  const unidades = Number(embalagem?.match(/^display de ([1-9]\d{0,3})$/)?.[1]);
  return unidades ? dinheiro(Math.round(preco / unidades)) : "—";
}

function QuantidadeNaTabela({
  nome,
  atual,
  embalagem,
  unidade,
  capacidades,
  desabilitada,
  alterar,
  trocarModo: aoTrocarModo,
}: {
  nome: string;
  atual?: number;
  embalagem?: Embalagem;
  unidade: string;
  capacidades?: Pick<Produto, "caixaP" | "caixaG">;
  desabilitada: boolean;
  alterar: (valor: number, embalagem?: Embalagem) => void;
  trocarModo: (modo: ModoLancamento) => void;
}) {
  const [texto, setTexto] = useState<string | null>(null);
  const [modoLocal, setModoLocal] = useState<ModoLancamento>("U");
  const opcoes = caixasDisponiveis(capacidades);
  // Item no pedido: o modo vem do que foi gravado; linha ainda vazia: o modo escolhido na tela.
  const modoBruto: ModoLancamento = atual === undefined ? modoLocal : (embalagem?.tipo ?? "U");
  const modo: ModoLancamento = modoBruto !== "U" && opcoes.includes(modoBruto) ? modoBruto : "U";
  const capacidade = modo === "U" ? 0 : capacidadeCaixa(capacidades, modo);
  const maximo = modo === "U" ? 1000 : maximoCaixas(capacidades, modo);
  const atualNoModo = atual === undefined ? undefined : modo === "U" ? atual : embalagem?.caixas;
  const valor = texto ?? (atualNoModo === undefined ? "" : String(atualNoModo));
  const numero = Number(valor);
  const conversao =
    modo !== "U" && numero > 0 && numero <= maximo
      ? textoConversao({ unidade }, { tipo: modo, caixas: numero }, numero * capacidade)
      : null;
  return (
    <div className="flex flex-col items-center gap-0.5">
      <div className="flex items-center justify-center gap-1">
        <Input
          aria-label={`Quantidade de ${nome}${modo === "U" ? "" : ` em caixas ${modo}`}`}
          aria-keyshortcuts="Enter ArrowDown ArrowUp"
          aria-invalid={numero > maximo}
          data-quantidade-produto
          className="h-8 min-w-0 max-w-14 border-amber-200 bg-white px-1 text-center text-xs font-medium tabular-nums text-slate-950 sm:h-7 sm:text-sm"
          disabled={desabilitada}
          inputMode="numeric"
          maxLength={4}
          placeholder="—"
          title={
            modo === "U"
              ? "Até 1000 por linha. Digite 0 para remover. Use Enter, ↑ ou ↓ para navegar."
              : `Número de caixas ${modo} (até ${maximo}). Digite 0 para remover. Use Enter, ↑ ou ↓ para navegar.`
          }
          value={valor}
          onChange={(e) => {
            const entrada = e.target.value;
            if (!/^\d{0,4}$/.test(entrada)) return;
            setTexto(entrada);
            const n = Number(entrada);
            if (n <= 0 || n > maximo) return;
            if (modo === "U") {
              if (n !== atual || embalagem) alterar(n);
            } else if (n !== embalagem?.caixas || atual === undefined) {
              alterar(n * capacidade, { tipo: modo, caixas: n });
            }
          }}
          onBlur={() => {
            if (texto !== null && /^0+$/.test(texto) && atual !== undefined) alterar(0);
            setTexto(null);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)
              return;
            if (e.key !== "Enter" && e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
            e.preventDefault();
            const campo = e.currentTarget;
            const tabela = campo.closest("tbody");
            if (!tabela) return;
            const campos = Array.from(
              tabela.querySelectorAll<HTMLInputElement>(
                "input[data-quantidade-produto]:not([disabled])",
              ),
            );
            const passo = e.key === "ArrowUp" ? -1 : 1;
            const destino = campos[campos.indexOf(campo) + passo];
            if (destino) {
              destino.focus();
              destino.select();
            } else if (e.key === "Enter") {
              campo.blur();
            }
          }}
        />
        {opcoes.length > 0 && (
          <select
            aria-label={`Lançar ${nome} em`}
            title="Lançar em unidades ou em caixas"
            className="h-7 shrink-0 rounded border border-amber-200 bg-white px-0.5 text-[10px] text-slate-800 disabled:opacity-50 sm:text-xs"
            disabled={desabilitada}
            value={modo}
            onChange={(e) => {
              const novo = e.target.value as ModoLancamento;
              setTexto(null);
              setModoLocal(novo);
              if (atual !== undefined) aoTrocarModo(novo);
            }}
          >
            <option value="U">Un.</option>
            {opcoes.map((t) => (
              <option key={t} value={t}>
                Cx {t}
              </option>
            ))}
          </select>
        )}
      </div>
      {conversao && (
        <span className="text-[10px] leading-tight text-slate-600" aria-live="polite">
          {conversao}
        </span>
      )}
    </div>
  );
}

export function TabelaProdutosPedido({
  catalogo,
  itens,
  totalProdutos,
  editavel,
  podeVerCustoBrinde,
  onAlterarItens,
  onAdicionarProduto,
}: {
  catalogo: Produto[];
  itens: ItemPedido[];
  totalProdutos: number | null;
  editavel: boolean;
  podeVerCustoBrinde: boolean;
  onAlterarItens: (itens: ItemPedido[]) => void;
  onAdicionarProduto: (codigo: string, quantidade: number, embalagem?: Embalagem) => void;
}) {
  const [busca, setBusca] = useState("");
  const [soNoPedido, setSoNoPedido] = useState(false);
  const [ajusteId, setAjusteId] = useState<string | null>(null);
  const botaoAjustes = useRef<HTMLButtonElement | null>(null);
  const normalizar = (valor: string) =>
    valor
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const buscaNormalizada = normalizar(busca.trim());
  const catalogoPorCodigo = new Map(catalogo.map((produto) => [produto.codigo, produto]));
  const categoriaDaLinha = ({ produto, item }: Linha) =>
    item?.brinde
      ? "Brindes"
      : (produto ?? catalogoPorCodigo.get(item?.codigo ?? ""))?.categoria?.trim() || "Outros";
  const filtradas = linhasDoPedido(catalogo, itens, editavel).filter(({ produto, item }) => {
    const produtoDaLinha = item ?? produto;
    if (!produtoDaLinha) return false;
    if (soNoPedido && !item) return false;
    const embalagens = codigosPorEmbalagemMimo(produtoDaLinha.codigo);
    return [
      produtoDaLinha.nome,
      produtoDaLinha.codigo,
      embalagens?.caixa,
      embalagens?.display,
      embalagens?.unidade,
    ].some((valor) => valor && normalizar(valor).includes(buscaNormalizada));
  });
  // Mantém a ordem do catálogo dentro de cada categoria; categorias na ordem em que aparecem.
  const ordemCategorias = [...new Set(filtradas.map(categoriaDaLinha))];
  const linhas = filtradas
    .map((linha, i) => ({ linha, i, categoria: categoriaDaLinha(linha) }))
    .sort(
      (a, b) =>
        ordemCategorias.indexOf(a.categoria) - ordemCategorias.indexOf(b.categoria) || a.i - b.i,
    )
    .map(({ linha, categoria }) => ({ ...linha, categoria }));
  const mostrarCategorias = ordemCategorias.length > 1;
  const quantidadeTotal = itens.reduce((soma, item) => soma + item.quantidade, 0);
  const ajuste = itens.find((item) => item.id === ajusteId);
  const embalagensDoAjuste = ajuste && codigosPorEmbalagemMimo(ajuste.codigo);
  const alterarItem = (id: string, valores: Partial<ItemPedido>) =>
    onAlterarItens(itens.map((item) => (item.id === id ? { ...item, ...valores } : item)));
  const substituirItem = (id: string, novo: ItemPedido) =>
    onAlterarItens(itens.map((item) => (item.id === id ? novo : item)));
  const remover = (id: string) => onAlterarItens(itens.filter((item) => item.id !== id));

  return (
    <section
      className="overflow-clip rounded-lg border border-slate-200 bg-white text-slate-950 shadow-sm"
      aria-label="Produtos do pedido"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 px-3 py-3 text-white sm:px-4">
        <h2 className="text-sm font-semibold !text-white sm:text-base">Produtos do pedido</h2>
        {(editavel || itens.length > 0) && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div
              role="group"
              aria-label="Produtos exibidos"
              className="flex rounded-md bg-slate-800 p-0.5 text-xs"
            >
              {(
                [
                  [false, "Todos"],
                  [true, `Só no pedido (${itens.length})`],
                ] as const
              ).map(([valor, rotulo]) => (
                <button
                  key={rotulo}
                  type="button"
                  aria-pressed={soNoPedido === valor}
                  onClick={() => setSoNoPedido(valor)}
                  className={
                    soNoPedido === valor
                      ? "rounded bg-white px-2.5 py-1.5 font-semibold text-slate-950"
                      : "rounded px-2.5 py-1.5 text-slate-200 hover:text-white"
                  }
                >
                  {rotulo}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-60">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-slate-500"
              />
              <Input
                aria-label="Buscar produto por código ou nome"
                className="h-9 border-slate-300 bg-white pl-8 text-sm text-slate-950 placeholder:text-slate-500"
                placeholder="Buscar por código ou nome"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </div>
          </div>
        )}
      </header>
      <div className="overflow-x-clip">
        <table
          aria-label="Itens do pedido"
          className="w-full table-fixed border-separate border-spacing-0 text-left text-xs sm:text-sm"
        >
          <thead className="sticky top-0 z-10 bg-slate-100 text-slate-800">
            <tr>
              <th
                scope="col"
                className="hidden w-16 border-b border-slate-300 px-2 py-2 sm:table-cell"
              >
                Código
              </th>
              <th
                scope="col"
                className="hidden w-24 border-b border-slate-300 px-2 py-2 text-right lg:table-cell"
              >
                Valor unit.
              </th>
              <th scope="col" className="border-b border-slate-300 px-2 py-2 sm:px-3">
                Produto
              </th>
              <th
                scope="col"
                className="hidden w-12 border-b border-slate-300 px-1 py-2 text-center lg:table-cell"
                title="Embalagens por caixa P"
              >
                Cx P
              </th>
              <th
                scope="col"
                className="hidden w-12 border-b border-slate-300 px-1 py-2 text-center lg:table-cell"
                title="Embalagens por caixa G"
              >
                Cx G
              </th>
              <th
                scope="col"
                className="w-[4.1rem] border-b border-slate-300 px-1 py-2 text-right sm:w-20 sm:px-2"
              >
                Preço
              </th>
              <th
                scope="col"
                className="w-[4.5rem] border-b border-slate-300 px-1 py-2 text-right leading-tight sm:w-24 sm:px-2"
                title="Preço da embalagem com mark-up de 50%"
              >
                Preço sugerido
              </th>
              <th
                scope="col"
                className="w-14 border-b border-slate-300 bg-amber-100 px-1 py-2 text-center sm:w-[7.5rem]"
              >
                Qtd.<span className="sr-only sm:not-sr-only"> pedido</span>
              </th>
              <th
                scope="col"
                className="w-[4.4rem] border-b border-slate-300 px-2 py-2 text-right leading-tight sm:w-24 sm:px-2"
              >
                Total fábrica
              </th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ chave, produto, item, categoria }, indice) => {
              const codigo = item?.codigo ?? produto?.codigo ?? "";
              const nome = item?.nome ?? produto?.nome ?? "";
              const unidade = item?.unidade ?? produto?.unidade;
              const codigoVenda = codigoVendaMimo({ codigo, unidade: unidade ?? "" });
              const preco = item ? (item.brinde ? 0 : item.precoNegociado) : produto?.preco;
              const precoSugerido = preco == null || item?.brinde ? null : Math.round(preco * 1.5);
              const cadastro = produto ?? catalogoPorCodigo.get(codigo);
              const valorUnitario = precoPorUnidade(preco, unidade);
              const caixaP = cadastro?.caixaP ?? "—";
              const caixaG = cadastro?.caixaG ?? "—";
              // Sem estoque: não entra como item novo; um item já gravado no pedido continua editável.
              const esgotado = !!cadastro && produtoSemEstoque(cadastro);
              const podeEditarLinha =
                editavel &&
                (!!item ||
                  (!esgotado &&
                    produto?.preco != null &&
                    produto.pesoG != null &&
                    !!produto.unidade));
              const novaCategoria =
                mostrarCategorias && categoria !== linhas[indice - 1]?.categoria;
              return (
                <Fragment key={chave}>
                  {novaCategoria && (
                    <tr>
                      <th
                        scope="colgroup"
                        colSpan={9}
                        className="border-b border-slate-200 bg-slate-50 px-2 pb-1 pt-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-600 sm:px-3"
                      >
                        {categoria}
                      </th>
                    </tr>
                  )}
                  <tr
                    className={`group hover:bg-slate-50 ${esgotado && !item ? "opacity-60" : ""}`}
                  >
                    <td className="hidden border-b border-slate-100 px-2 py-0.5 font-medium tabular-nums text-slate-600 sm:table-cell">
                      {codigoVenda || "—"}
                    </td>
                    <td className="hidden border-b border-slate-100 px-2 py-0.5 text-right tabular-nums text-emerald-800 lg:table-cell">
                      {valorUnitario}
                    </td>
                    <th
                      scope="row"
                      className="border-b border-slate-100 px-2 py-0.5 font-medium sm:px-3"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="min-w-0 break-words leading-tight">
                          {nome}
                          {esgotado && !item?.brinde && (
                            <span className="ml-1.5 inline-block rounded-full bg-red-100 px-1.5 py-px align-middle text-[10px] font-semibold uppercase tracking-wide text-red-800">
                              Sem estoque
                            </span>
                          )}
                          <span className="block text-[10px] font-normal text-slate-600 sm:text-xs">
                            <span className="sm:hidden">{codigoVenda && `${codigoVenda} · `}</span>
                            {item?.brinde
                              ? `Brinde${ehEnvioSeparado(item) ? " · Envio separado" : ""}`
                              : unidade || ""}
                            <span className="tabular-nums lg:hidden">
                              {" · "}Un. {valorUnitario} · Cx P{caixaP} G{caixaG}
                            </span>
                          </span>
                        </div>
                        {item && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 shrink-0 text-slate-600 hover:text-slate-950"
                            aria-label={`${editavel ? "Ajustar" : "Ver detalhes de"} ${nome}`}
                            title={editavel ? "Ajustar item" : "Ver detalhes"}
                            onClick={(e) => {
                              botaoAjustes.current = e.currentTarget;
                              setAjusteId(item.id);
                            }}
                          >
                            <SlidersHorizontal />
                          </Button>
                        )}
                      </div>
                    </th>
                    <td className="hidden border-b border-slate-100 px-1 py-0.5 text-center tabular-nums lg:table-cell">
                      {caixaP}
                    </td>
                    <td className="hidden border-b border-slate-100 px-1 py-0.5 text-center tabular-nums lg:table-cell">
                      {caixaG}
                    </td>
                    <td className="border-b border-slate-100 px-1 py-0.5 text-right tabular-nums text-emerald-800 [overflow-wrap:anywhere] sm:px-2">
                      {preco == null ? "—" : dinheiro(preco)}
                    </td>
                    <td className="border-b border-slate-100 px-1 py-0.5 text-right tabular-nums text-slate-700 [overflow-wrap:anywhere] sm:px-2">
                      {precoSugerido == null ? "—" : dinheiro(precoSugerido)}
                    </td>
                    <td className="border-b border-amber-100 bg-amber-50 px-1 py-0.5 text-center tabular-nums">
                      {editavel && esgotado && !item ? (
                        <span
                          className="text-[10px] font-medium text-red-800 sm:text-xs"
                          title="Produto marcado como sem estoque nas configurações do Tira-pedido."
                        >
                          Indisponível
                        </span>
                      ) : editavel ? (
                        <QuantidadeNaTabela
                          nome={codigoVenda ? `${codigoVenda} — ${nome}` : nome}
                          atual={item?.quantidade}
                          embalagem={item?.embalagem}
                          unidade={unidade ?? ""}
                          capacidades={item?.brinde ? undefined : cadastro}
                          desabilitada={!podeEditarLinha}
                          alterar={(quantidade, embalagem) => {
                            if (item && quantidade === 0) remover(item.id);
                            else if (item)
                              substituirItem(
                                item.id,
                                embalagem
                                  ? comCaixas(item, cadastro, embalagem.tipo, embalagem.caixas)
                                  : semEmbalagem({ ...item, quantidade }),
                              );
                            else if (produto && quantidade > 0)
                              onAdicionarProduto(produto.codigo, quantidade, embalagem);
                          }}
                          trocarModo={(modo) => {
                            if (item) substituirItem(item.id, trocarModo(item, cadastro, modo));
                          }}
                        />
                      ) : (
                        <>
                          {item?.quantidade}
                          {item?.embalagem && (
                            <span className="block text-[10px] leading-tight text-slate-600">
                              {textoCaixas(item.embalagem)}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    <td className="border-b border-slate-100 px-1 py-0.5 text-right font-medium tabular-nums [overflow-wrap:anywhere] sm:px-2">
                      {totalDaLinha(item)}
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {!linhas.length && (
          <p className="px-4 py-5 text-sm text-slate-600">
            {buscaNormalizada
              ? "Nenhum produto encontrado."
              : soNoPedido && editavel
                ? "Nenhum produto no pedido ainda. Escolha em Todos."
                : "Nenhum produto no pedido."}
          </p>
        )}
      </div>
      <div
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-300 bg-slate-100 px-3 py-3 text-slate-950 sm:px-4"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="text-xs tabular-nums sm:text-sm">
          Qtd. total <strong>{quantidadeTotal}</strong>
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2 text-xs font-medium sm:text-sm">
          Total fábrica{" "}
          <strong className="text-lg tabular-nums">
            {totalProdutos === null ? "Valor inválido" : dinheiro(totalProdutos)}
          </strong>
        </span>
      </div>
      <Dialog
        open={!!ajuste}
        onOpenChange={(aberto) => {
          if (!aberto) setAjusteId(null);
        }}
      >
        {ajuste && (
          <DialogContent
            className="max-h-[90dvh] overflow-y-auto sm:max-w-md"
            onCloseAutoFocus={(e) => {
              if (!botaoAjustes.current?.isConnected) return;
              e.preventDefault();
              botaoAjustes.current.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>{editavel ? "Ajustar item" : "Detalhes do item"}</DialogTitle>
              <DialogDescription>
                {ajuste.nome} · {ajuste.unidade}
              </DialogDescription>
            </DialogHeader>
            <p className="text-xs text-muted-foreground">
              Preço original {dinheiro(ajuste.precoOriginal)}
              {ajuste.embalagem &&
                ` · Lançado em ${textoConversao(ajuste, ajuste.embalagem, ajuste.quantidade)}`}
            </p>
            {embalagensDoAjuste && (
              <dl className="grid gap-1 rounded-md border p-3 text-xs">
                <div className="flex justify-between gap-2">
                  <dt>Caixa de embarque ({embalagensDoAjuste.unidadesCaixa} un.)</dt>
                  <dd className="font-medium">{embalagensDoAjuste.caixa}</dd>
                </div>
                {embalagensDoAjuste.display && (
                  <div className="flex justify-between gap-2">
                    <dt>Display</dt>
                    <dd className="font-medium">{embalagensDoAjuste.display}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt>Unidade</dt>
                  <dd className="font-medium">{embalagensDoAjuste.unidade}</dd>
                </div>
              </dl>
            )}
            <fieldset disabled={!editavel}>
              {ajuste.brinde ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {podeVerCustoBrinde && (
                    <CampoNumero
                      imediato
                      label="Custo interno do brinde (R$)"
                      moeda
                      valor={ajuste.custoInterno}
                      onChange={(valor) => alterarItem(ajuste.id, { custoInterno: valor })}
                    />
                  )}
                  {ajuste.codigo.startsWith("BR:") && (
                    <label className="flex items-start gap-2 text-sm sm:col-span-2">
                      <input
                        type="checkbox"
                        className="mt-1 accent-primary"
                        checked={ajuste.envioSeparado === true}
                        onChange={(e) =>
                          alterarItem(ajuste.id, { envioSeparado: e.target.checked })
                        }
                      />
                      <span>
                        Envio separado (fora das caixas, pesos e frete da remessa principal)
                      </span>
                    </label>
                  )}
                  {ehEnvioSeparado(ajuste) ? (
                    <p className="text-sm text-muted-foreground sm:col-span-2">
                      Envio separado: este brinde não entra em caixas, pesos ou no frete da remessa
                      principal.
                    </p>
                  ) : (
                    <CampoNumero
                      imediato
                      label="Peso unitário do brinde (g)"
                      valor={ajuste.pesoG}
                      onChange={(valor) => alterarItem(ajuste.id, { pesoG: valor })}
                    />
                  )}
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <CampoNumero
                      imediato
                      label="Preço negociado (R$)"
                      moeda
                      valor={ajuste.precoNegociado}
                      onChange={(valor) => alterarItem(ajuste.id, { precoNegociado: valor ?? 0 })}
                    />
                  </div>
                  <Escolha
                    label="Tipo de desconto"
                    value={ajuste.desconto.modo}
                    opcoes={{ percentual: "Percentual", fixo: "Valor fixo" }}
                    onChange={(modo) =>
                      alterarItem(ajuste.id, {
                        desconto: { modo: modo === "fixo" ? "fixo" : "percentual", valor: 0 },
                      })
                    }
                  />
                  <CampoNumero
                    imediato
                    label={`Desconto (${ajuste.desconto.modo === "fixo" ? "R$" : "%"})`}
                    moeda
                    valor={ajuste.desconto.valor}
                    onChange={(valor) =>
                      alterarItem(ajuste.id, {
                        desconto: { ...ajuste.desconto, valor: valor ?? 0 },
                      })
                    }
                  />
                </div>
              )}
            </fieldset>
            <div className="flex flex-wrap justify-end gap-2">
              {editavel && (
                <Button
                  type="button"
                  variant="ghost"
                  className="mr-auto text-destructive"
                  onClick={() => {
                    remover(ajuste.id);
                    setAjusteId(null);
                  }}
                >
                  <Trash2 />
                  Remover item
                </Button>
              )}
              <Button type="button" onClick={() => setAjusteId(null)}>
                {editavel ? "Concluir ajustes" : "Fechar"}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
