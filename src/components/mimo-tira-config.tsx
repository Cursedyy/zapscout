import { CadastrosTira } from "@/components/mimo-tira-cadastros";
import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Copy, Save, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Escolha } from "@/components/mimo-lead-editor";
import { MimoSelo, mimoCartao } from "@/components/mimo-ui";
import { cn } from "@/lib/utils";
import { CampoNumero } from "@/components/mimo-pedido-logistica";
import { configurarTiraMimo } from "@/lib/mimo-pedido.functions";
import { ehGestao, podeCadastrarCaixa } from "@/lib/mimo-tira-regras";
import { codigoVendaMimo, codigosPorEmbalagemMimo } from "@/lib/mimo-codigos-produto";
import {
  dinheiro,
  carregarModelo,
  calcularPedido,
  modeloAmostra,
  novoPedido,
  PARCELAS_SEM_JUROS,
  produtoSchema,
  CAIXAS,
  type Produto,
  type Modelo,
} from "@/lib/mimo-pedido";
import type { ContextoTira } from "@/components/mimo-pedido-editor";

function CodigosCatalogo({ codigo }: { codigo: string }) {
  const embalagens = codigosPorEmbalagemMimo(codigo);
  if (!embalagens) return null;
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      Caixa ({embalagens.unidadesCaixa} un.) {embalagens.caixa}
      {embalagens.display && ` · Display ${embalagens.display}`}
      {` · Unidade ${embalagens.unidade}`}
    </p>
  );
}

const PRODUTO_NOVO = (ativo = false): Produto => ({
  codigo: "",
  nome: "",
  categoria: "",
  descricao: "",
  unidade: "",
  tipo: "outro",
  pesoG: null,
  preco: null,
  ativo,
});
export function ConfigTira({
  contexto,
  area,
  refresh,
  cadastroDireto = false,
}: {
  contexto: ContextoTira;
  area: "catalogo" | "modelos" | "comercial" | "logistica" | "brindes";
  refresh: () => void;
  cadastroDireto?: boolean;
}) {
  const [catalogo, setCatalogo] = useState(() => structuredClone(contexto.catalogo));
  const [modelos, setModelos] = useState(() => structuredClone(contexto.modelos));
  const [taxas, setTaxas] = useState([...contexto.taxas]);
  const [brindes, setBrindes] = useState(() => structuredClone(contexto.brindes));
  const [caixas, setCaixas] = useState(() => structuredClone(contexto.caixas));
  const [edit, setEdit] = useState<Produto | null>(() =>
    cadastroDireto && ehGestao(contexto.papel) ? PRODUTO_NOVO(true) : null,
  );
  const [mod, setMod] = useState<Modelo | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  // The editor sits above the list: a click far down the list opened it out of view (owner 21/12/2026:
  // "não dá pra editar nenhum dos produtos"). Scroll to it and focus the first field.
  const abrirEdicao = (p: Produto) => {
    setEdit(p);
    requestAnimationFrame(() => {
      editor.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      editor.current?.querySelector("input")?.focus({ preventScroll: true });
    });
  };
  const [erro, setErro] = useState("");
  const [busy, setBusy] = useState(false);
  const gravar = useServerFn(configurarTiraMimo);
  // O servidor repete a regra (configurarTiraMimo): do Administrativo só aceita as caixas.
  const permitido =
    area === "logistica" ? podeCadastrarCaixa(contexto.papel) : ehGestao(contexto.papel);
  async function salvar(cat = catalogo, mensagem?: string) {
    setBusy(true);
    setErro("");
    try {
      await gravar({
        data: { versao: contexto.configVersao, catalogo: cat, modelos, taxas, brindes, caixas },
      });
      refresh();
      setErro(
        mensagem ?? (cadastroDireto ? "Produto salvo no catálogo MiMo." : "Configurações salvas."),
      );
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }
  const precoModelo = (m: Modelo) => {
    try {
      return dinheiro(
        calcularPedido({ ...novoPedido(), itens: carregarModelo(m, catalogo) }).total,
      );
    } catch {
      return "Itens indisponíveis";
    }
  };
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap justify-between gap-3">
        <h2 className="text-xl">
          {
            {
              catalogo: "Catálogo MiMo",
              modelos: "Modelos de PDV",
              comercial: "Configurações comerciais",
              logistica: "Configurações logísticas",
              brindes: "Bonificações",
            }[area]
          }
        </h2>
        {permitido && (
          <Button disabled={!contexto.disponivel || busy} onClick={() => void salvar()}>
            <Save />
            Salvar configurações
          </Button>
        )}
      </header>
      {!contexto.disponivel && (
        <p className="text-sm text-muted-foreground">
          Alterações em edição não serão gravadas enquanto as novas estruturas estiverem pendentes.
        </p>
      )}
      {area === "catalogo" && (
        <>
          <div className="flex justify-end">
            {permitido && (
              <Button variant="outline" onClick={() => abrirEdicao(PRODUTO_NOVO(cadastroDireto))}>
                <Plus />
                Cadastrar produto
              </Button>
            )}
          </div>
          {edit && (
            <div ref={editor} className={cn(mimoCartao, "scroll-mt-4 space-y-4")}>
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-base">Produto em edição</h3>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Fechar edição de produto"
                  onClick={() => setEdit(null)}
                >
                  <X />
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(["codigo", "nome", "categoria", "unidade", "descricao"] as const).map((k) => (
                  <label key={k} className="grid gap-1 text-xs">
                    {
                      {
                        codigo: "Código do cadastro",
                        nome: "Produto",
                        categoria: "Categoria",
                        unidade: "Unidade comercial",
                        descricao: "Descrição",
                      }[k]
                    }
                    <Input
                      aria-label={`Produto ${k}`}
                      value={edit[k]}
                      onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}
                    />
                  </label>
                ))}
                <Escolha
                  label="Tipo logístico"
                  value={edit.tipo}
                  opcoes={{ display: "Display", misturinha: "Misturinha", outro: "Outro" }}
                  onChange={(v) => setEdit({ ...edit, tipo: v as Produto["tipo"] })}
                />
                <CampoNumero
                  label="Preço comercial (R$)"
                  moeda
                  valor={edit.preco}
                  onChange={(v) => setEdit({ ...edit, preco: v })}
                />
                <CampoNumero
                  label="Preço Distribuidor Regional (R$)"
                  moeda
                  valor={edit.precoDistribuidor ?? null}
                  onChange={(v) => setEdit({ ...edit, precoDistribuidor: v })}
                />
                <CampoNumero
                  label="Peso unitário (g)"
                  valor={edit.pesoG}
                  onChange={(v) => setEdit({ ...edit, pesoG: v })}
                />
                <CampoNumero
                  label="Embalagens por caixa P"
                  valor={edit.caixaP ?? null}
                  onChange={(v) => setEdit({ ...edit, caixaP: v })}
                />
                <CampoNumero
                  label="Embalagens por caixa G"
                  valor={edit.caixaG ?? null}
                  onChange={(v) => setEdit({ ...edit, caixaG: v })}
                />
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={edit.ativo}
                    onChange={(e) => setEdit({ ...edit, ativo: e.target.checked })}
                  />
                  Ativo para venda
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={!!edit.semEstoque}
                    onChange={(e) => setEdit({ ...edit, semEstoque: e.target.checked })}
                  />
                  Sem estoque (não pode ser escolhido em pedidos novos)
                </label>
              </div>
              <Button
                onClick={() => {
                  const r = produtoSchema.safeParse(edit);
                  if (!r.success) {
                    setErro(r.error.issues[0]?.message ?? "Confira o produto.");
                    return;
                  }
                  const novo = catalogo.some((p) => p.codigo === r.data.codigo)
                    ? catalogo.map((p) => (p.codigo === r.data.codigo ? r.data : p))
                    : [...catalogo, r.data];
                  setCatalogo(novo);
                  setEdit(null);
                  if (cadastroDireto) void salvar(novo);
                }}
                disabled={busy || (cadastroDireto && !contexto.disponivel)}
              >
                {cadastroDireto ? "Salvar produto" : "Aplicar edição"}
              </Button>
            </div>
          )}
          <div className="overflow-x-auto rounded-2xl border border-border bg-card px-4 shadow-[var(--shadow-card)]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="py-3">Código / Produto</th>
                  <th>Unidade</th>
                  <th>Peso</th>
                  <th>Preço</th>
                  <th>Distribuidor</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody className="[&_tr:last-child]:border-0">
                {catalogo.map((p) => (
                  <tr key={p.codigo} className="border-b border-border">
                    <td className="py-3 pr-4">
                      <small className="text-muted-foreground">
                        {codigoVendaMimo(p) ?? p.codigo} · {p.categoria}
                      </small>
                      <p>{p.nome}</p>
                      <CodigosCatalogo codigo={p.codigo} />
                    </td>
                    <td className="pr-3">{p.unidade || "Não confirmado"}</td>
                    <td className="whitespace-nowrap pr-3">
                      {p.pesoG === null ? "—" : `${p.pesoG} g`}
                    </td>
                    <td className="whitespace-nowrap pr-3">
                      {p.preco === null ? "A confirmar" : dinheiro(p.preco)}
                    </td>
                    <td className="whitespace-nowrap pr-3">
                      {p.precoDistribuidor == null ? "—" : dinheiro(p.precoDistribuidor)}
                    </td>
                    <td className="pr-3">
                      <div className="flex flex-col items-start gap-1">
                        <MimoSelo tom={p.ativo ? "ativo" : "neutro"}>
                          {p.ativo ? "Comercial" : "Inativo"}
                        </MimoSelo>
                        {p.semEstoque && <MimoSelo tom="erro">Sem estoque</MimoSelo>}
                        {permitido && p.ativo && (
                          <label className="flex items-center gap-1.5 whitespace-nowrap text-xs">
                            <input
                              type="checkbox"
                              checked={!!p.semEstoque}
                              disabled={busy || !contexto.disponivel}
                              onChange={(e) => {
                                const marcado = e.target.checked;
                                const novo = catalogo.map((x) =>
                                  x.codigo === p.codigo ? { ...x, semEstoque: marcado } : x,
                                );
                                setCatalogo(novo);
                                // Grava na hora: estoque muda no dia a dia, sem passar pelo "Salvar configurações".
                                void salvar(
                                  novo,
                                  marcado
                                    ? `${p.nome} marcado como sem estoque: não pode mais ser escolhido no Tira-pedido.`
                                    : `${p.nome} voltou a ter estoque e pode ser escolhido no Tira-pedido.`,
                                );
                              }}
                            />
                            Sem estoque
                          </label>
                        )}
                      </div>
                    </td>
                    <td>
                      {permitido && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Editar ${p.codigo}`}
                          onClick={() => abrirEdicao({ ...p })}
                        >
                          <Pencil />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {area === "modelos" && (
        <>
          {permitido && (
            <Button
              variant="outline"
              onClick={() => setMod({ id: crypto.randomUUID(), nome: "Novo modelo", itens: [] })}
            >
              <Plus />
              Criar modelo
            </Button>
          )}
          {mod && (
            <div className={cn(mimoCartao, "space-y-3")}>
              <Input
                aria-label="Nome do modelo"
                value={mod.nome}
                onChange={(e) => setMod({ ...mod, nome: e.target.value })}
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={modeloAmostra(mod)}
                  onChange={(e) => setMod({ ...mod, amostra: e.target.checked })}
                />
                Modelo de amostra: pedidos montados com ele não somam nas vendas
              </label>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {catalogo
                  .filter((p) => p.ativo)
                  .map((p) => (
                    <CampoNumero
                      key={p.codigo}
                      label={`${p.codigo} · ${p.nome}`}
                      valor={mod.itens.find((i) => i.codigo === p.codigo)?.quantidade ?? 0}
                      onChange={(q) =>
                        setMod({
                          ...mod,
                          itens: [
                            ...mod.itens.filter((i) => i.codigo !== p.codigo),
                            ...(q ? [{ codigo: p.codigo, quantidade: q }] : []),
                          ],
                        })
                      }
                    />
                  ))}
              </div>
              <Button
                onClick={() => {
                  if (!mod.itens.length) {
                    setErro("Adicione ao menos um produto.");
                    return;
                  }
                  setModelos((m) =>
                    m.some((x) => x.id === mod.id)
                      ? m.map((x) => (x.id === mod.id ? mod : x))
                      : [...m, mod],
                  );
                  setMod(null);
                }}
              >
                Aplicar composição
              </Button>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-3">
            {modelos.map((m) => (
              <article key={m.id} className={mimoCartao}>
                <h3>{m.nome}</h3>
                {modeloAmostra(m) && (
                  <MimoSelo className="mt-1">Amostra · fora das vendas</MimoSelo>
                )}
                <strong className="mt-2 block text-2xl text-primary">{precoModelo(m)}</strong>
                <ul className="my-4 space-y-2 text-xs">
                  {m.itens.map((i) => (
                    <li key={i.codigo} className="flex gap-2">
                      <span className="flex-1">
                        {catalogo.find((p) => p.codigo === i.codigo)?.nome ?? i.codigo}
                      </span>
                      <strong>× {i.quantidade}</strong>
                    </li>
                  ))}
                </ul>
                {permitido && (
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setMod(structuredClone(m))}>
                      <Pencil />
                      Editar
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setModelos([
                          ...modelos,
                          {
                            ...structuredClone(m),
                            id: crypto.randomUUID(),
                            nome: `${m.nome} (cópia)`,
                          },
                        ])
                      }
                    >
                      <Copy />
                      Duplicar
                    </Button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </>
      )}
      {area === "comercial" && (
        <>
          <h3 className="text-sm">Taxas da maquininha · cartão</h3>
          <p className="text-xs text-muted-foreground">
            1x a {PARCELAS_SEM_JUROS}x sem juros: a MiMo absorve a taxa. {PARCELAS_SEM_JUROS + 1}x+
            com juros: a taxa é repassada ao cliente.
          </p>
          <fieldset disabled={!permitido} className="grid gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {taxas.map((taxa, i) => (
              <CampoNumero
                key={i}
                label={`${i + 1}x (%)`}
                moeda
                valor={taxa}
                onChange={(v) => setTaxas((t) => t.map((x, j) => (j === i ? (v ?? 0) : x)))}
              />
            ))}
          </fieldset>
          <div className="border-t border-border pt-5 text-sm">
            <p>PIX: antecipado, com 5% de desconto automático e recebimento manual registrado.</p>
            <p className="mt-2">
              Boleto: de 1 a 6 vencimentos, cada um de 1 a 180 dias desde o faturamento; atalhos de
              14, 21, 28, 35 e 42 dias.
            </p>
            <p className="mt-2">
              Sem pedido mínimo total. Bonificações não exigem aprovação comercial.
            </p>
          </div>
        </>
      )}
      {(area === "logistica" || area === "brindes") && (
        <CadastrosTira
          area={area}
          papel={contexto.papel}
          brindes={brindes}
          caixas={caixas}
          onBrindes={setBrindes}
          onCaixas={setCaixas}
        />
      )}
      {erro && (
        <p role="alert" className="text-sm text-destructive">
          {erro}
        </p>
      )}
    </div>
  );
}
