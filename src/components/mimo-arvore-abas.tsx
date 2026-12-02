import { useMemo, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  CANAIS_ARVORE,
  PERCENTUAIS_CANAL,
  calcularLinha,
  comparativoDiretoIndireto,
  compararCanais,
  matrizPrecos,
  precoConsumidor,
  resumoPorCanal,
  totalVariaveis,
  type Arvore,
  type CampoPercentual,
  type CanalArvore,
  type CenarioCanal,
  type Etapa,
  type Formacao,
  type LinhaArvore,
} from "@/lib/mimo-arvore";
import { MimoAviso, MimoIndicador, MimoSelo, mimoCampo } from "./mimo-ui";
import { CampoNumero, comSinal, moeda, percentual, pontos } from "./mimo-arvore-campos";

const caixaTabela = "overflow-x-auto rounded-2xl border border-border bg-card";
const num = "text-right tabular-nums whitespace-nowrap";
const UFS =
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

function Margem({ v }: { v: string | null }) {
  if (v === null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className={cn(Number(v) < 0 && "font-medium text-destructive")}>{percentual(v)}</span>
  );
}

function Rotulo({ texto, children }: { texto: string; children: ReactNode }) {
  return (
    <label className="grid content-start gap-1.5 text-sm">
      <span className="text-muted-foreground">{texto}</span>
      {children}
    </label>
  );
}

function SeletorCanal({
  valor,
  aoMudar,
  rotulo,
}: {
  valor: CanalArvore;
  aoMudar: (c: CanalArvore) => void;
  rotulo: string;
}) {
  return (
    <Rotulo texto={rotulo}>
      <select
        className={mimoCampo}
        value={valor}
        onChange={(e) => aoMudar(e.target.value as CanalArvore)}
      >
        {CANAIS_ARVORE.map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
    </Rotulo>
  );
}

/* ───────────── Árvore (preço, variáveis e margem por produto) ───────────── */

export function AbaArvore({
  a,
  editavel,
  aoMudarLinha,
}: {
  a: Arvore;
  editavel: boolean;
  aoMudarLinha: (l: LinhaArvore, mudanca: Partial<LinhaArvore>) => void;
}) {
  const [canal, setCanal] = useState<CanalArvore>("Venda Direta");
  const [busca, setBusca] = useState("");
  const parametros = a.canais.find((p) => p.canal === canal)!;
  const resumo = resumoPorCanal(a);
  const termo = busca.trim().toLowerCase();
  const linhas = a.linhas.filter(
    (l) =>
      l.canal === canal &&
      (!termo || l.codigo.toLowerCase().includes(termo) || l.produto.toLowerCase().includes(termo)),
  );
  const consumidorEditavel = canal !== "Venda Direta" && canal !== "Distribuidor";
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Canal" className="flex flex-wrap gap-2">
        {resumo.map((r) => (
          <button
            key={r.canal}
            type="button"
            role="tab"
            aria-selected={r.canal === canal}
            onClick={() => setCanal(r.canal)}
            className={cn(
              "rounded-xl border px-4 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              r.canal === canal
                ? "border-primary bg-primary/10"
                : "border-border bg-card hover:bg-muted/60",
            )}
          >
            <span className="block font-medium">{r.canal}</span>
            <span className="block text-xs text-muted-foreground">
              Margem média <Margem v={r.margemPct} />
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Custos variáveis de {canal}: <strong>{percentual(totalVariaveis(parametros), 2)}</strong>{" "}
          do preço MiMo (altere na aba Parâmetros por canal).
        </p>
        <div className="relative w-full max-w-xs">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar produto ou código"
            aria-label="Buscar produto"
            className="pl-9"
          />
        </div>
      </div>

      <div className={caixaTabela}>
        <Table aria-label={`Árvore comercial — ${canal}`}>
          <TableHeader>
            <TableRow>
              <TableHead>Produto</TableHead>
              <TableHead className="text-right">Custo fábrica</TableHead>
              <TableHead className="text-right">Preço MiMo</TableHead>
              <TableHead className="text-right">Custos variáveis</TableHead>
              <TableHead className="text-right">Margem MiMo</TableHead>
              <TableHead className="text-right">Margem %</TableHead>
              <TableHead className="text-right">Preço ao consumidor</TableHead>
              <TableHead>Observação</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((l) => {
              const r = calcularLinha(l, parametros);
              const consumidor = precoConsumidor(a, l, l.preco);
              return (
                <TableRow key={l.codigo}>
                  <TableCell className="min-w-56">
                    <span className="block font-mono text-xs text-muted-foreground">
                      {l.codigo}
                    </span>
                    {l.produto}
                    {r.pendente && (
                      <MimoSelo tom="atencao" className="ml-2">
                        {r.pendente}
                      </MimoSelo>
                    )}
                  </TableCell>
                  <TableCell className={num}>
                    {editavel ? (
                      <CampoNumero
                        className="w-28"
                        tipo="moeda"
                        rotulo={`Custo ${l.codigo}`}
                        valor={l.custo}
                        aoMudar={(v) => aoMudarLinha(l, { custo: v })}
                      />
                    ) : (
                      moeda(l.custo)
                    )}
                  </TableCell>
                  <TableCell className={num}>
                    {editavel ? (
                      <CampoNumero
                        className="w-28"
                        tipo="moeda"
                        rotulo={`Preço MiMo ${l.codigo}`}
                        valor={l.preco}
                        aoMudar={(v) => aoMudarLinha(l, { preco: v })}
                      />
                    ) : (
                      moeda(l.preco)
                    )}
                  </TableCell>
                  <TableCell className={num}>{moeda(r.variaveis)}</TableCell>
                  <TableCell className={num}>{moeda(r.margem)}</TableCell>
                  <TableCell className={num}>
                    <Margem v={r.margemPct} />
                  </TableCell>
                  <TableCell className={num}>
                    {consumidorEditavel && editavel ? (
                      <CampoNumero
                        className="w-28"
                        tipo="moeda"
                        rotulo={`Preço ao consumidor ${l.codigo}`}
                        valor={l.sugerido}
                        aoMudar={(v) => aoMudarLinha(l, { sugerido: v })}
                      />
                    ) : (
                      moeda(consumidor)
                    )}
                  </TableCell>
                  <TableCell className="min-w-40">
                    {editavel ? (
                      <input
                        aria-label={`Observação ${l.codigo}`}
                        defaultValue={l.observacao}
                        maxLength={500}
                        onBlur={(e) =>
                          e.target.value !== l.observacao &&
                          aoMudarLinha(l, { observacao: e.target.value })
                        }
                        className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    ) : (
                      l.observacao || "—"
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {!linhas.length && (
              <TableRow>
                <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                  Nenhum produto encontrado.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Margem MiMo = preço MiMo − custo fábrica − custos variáveis do canal.{" "}
        {consumidorEditavel
          ? "Neste canal o preço ao consumidor é informado na própria linha."
          : "O preço ao consumidor vem da formação da aba Direto × Indireto."}
      </p>
    </div>
  );
}

/* ───────────── Parâmetros por canal ───────────── */

export function AbaParametros({
  a,
  editavel,
  aoMudar,
}: {
  a: Arvore;
  editavel: boolean;
  aoMudar: (canal: CanalArvore, campo: CampoPercentual, valor: string) => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Percentuais sobre o preço MiMo. Mudou aqui, a árvore e os comparativos recalculam na hora.
      </p>
      <div className={caixaTabela}>
        <Table aria-label="Parâmetros comerciais por canal">
          <TableHeader>
            <TableRow>
              <TableHead>Canal</TableHead>
              {PERCENTUAIS_CANAL.map((p) => (
                <TableHead key={p.campo} className="text-right">
                  {p.rotulo}
                </TableHead>
              ))}
              <TableHead className="text-right">Total variáveis</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {a.canais.map((p) => (
              <TableRow key={p.canal}>
                <TableCell className="font-medium">{p.canal}</TableCell>
                {PERCENTUAIS_CANAL.map(({ campo, rotulo }) => (
                  <TableCell key={campo} className={num}>
                    {editavel ? (
                      <CampoNumero
                        className="w-24"
                        tipo="pct"
                        permiteVazio={false}
                        rotulo={`${rotulo} ${p.canal}`}
                        valor={p[campo]}
                        aoMudar={(v) => aoMudar(p.canal, campo, v ?? "0")}
                      />
                    ) : (
                      percentual(p[campo], 2)
                    )}
                  </TableCell>
                ))}
                <TableCell className={cn(num, "font-medium")}>
                  {percentual(totalVariaveis(p), 2)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/* ───────────── Direto × Indireto (formação até o consumidor) ───────────── */

function CampoEtapa({
  titulo,
  valor,
  editavel,
  aoMudar,
}: {
  titulo: string;
  valor: Etapa | null;
  editavel: boolean;
  aoMudar: (e: Etapa | null) => void;
}) {
  const modo = valor?.modo ?? "markup";
  return (
    <fieldset className="grid gap-2 rounded-xl border border-border p-3">
      <legend className="px-1 text-sm font-medium">{titulo}</legend>
      <div className="flex items-center gap-2">
        <select
          aria-label={`${titulo}: margem ou markup`}
          className={cn(mimoCampo, "w-28")}
          value={modo}
          disabled={!editavel}
          onChange={(e) =>
            aoMudar({ modo: e.target.value as Etapa["modo"], taxa: valor?.taxa ?? "0" })
          }
        >
          <option value="markup">Markup</option>
          <option value="margem">Margem</option>
        </select>
        <CampoNumero
          className="w-28"
          tipo="pct"
          rotulo={`${titulo}: percentual`}
          disabled={!editavel}
          valor={valor?.taxa ?? null}
          aoMudar={(v) => aoMudar(v === null ? null : { modo, taxa: v })}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {modo === "markup" ? "Preço × (1 + %)" : "Preço ÷ (1 − %)"}
      </p>
    </fieldset>
  );
}

const ganhador = (v: string | null) =>
  v === null ? (
    "—"
  ) : (
    <MimoSelo tom={v === "igual" ? "neutro" : v === "direto" ? "ativo" : "atencao"}>
      {v === "igual" ? "Igual" : v === "direto" ? "Direto" : "Indireto"}
    </MimoSelo>
  );

export function AbaDiretoIndireto({
  a,
  editavel,
  aoMudarFormacao,
}: {
  a: Arvore;
  editavel: boolean;
  aoMudarFormacao: (f: Partial<Formacao>) => void;
}) {
  const c = comparativoDiretoIndireto(a);
  const f = a.formacao;
  return (
    <div className="space-y-5">
      <section aria-label="Formação do preço ao consumidor" className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Como o preço da MiMo chega ao consumidor. <strong>Direto</strong>: MiMo → varejo →
          consumidor. <strong>Indireto</strong>: MiMo → distribuidor → varejo → consumidor.
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          <CampoEtapa
            titulo="Varejo (venda direta)"
            valor={f.varejoDireto}
            editavel={editavel}
            aoMudar={(e) => aoMudarFormacao({ varejoDireto: e })}
          />
          <CampoEtapa
            titulo="Distribuidor"
            valor={f.distribuidor}
            editavel={editavel}
            aoMudar={(e) => aoMudarFormacao({ distribuidor: e })}
          />
          <CampoEtapa
            titulo="Varejo (venda indireta)"
            valor={f.varejoIndireto}
            editavel={editavel}
            aoMudar={(e) => aoMudarFormacao({ varejoIndireto: e })}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          <Rotulo texto="UF">
            <select
              className={mimoCampo}
              value={f.uf}
              disabled={!editavel}
              onChange={(e) => aoMudarFormacao({ uf: e.target.value })}
            >
              <option value="">Todas</option>
              {UFS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </Rotulo>
          <Rotulo texto="Cliente (referência do estudo)">
            <Input
              defaultValue={f.cliente}
              disabled={!editavel}
              maxLength={200}
              placeholder="Opcional"
              onBlur={(e) =>
                e.target.value !== f.cliente && aoMudarFormacao({ cliente: e.target.value })
              }
            />
          </Rotulo>
        </div>
      </section>

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MimoIndicador rotulo="Maior margem MiMo no direto" valor={c.resumo.margemDireto} />
        <MimoIndicador rotulo="Maior margem MiMo no indireto" valor={c.resumo.margemIndireto} />
        <MimoIndicador rotulo="Consumidor paga menos no direto" valor={c.resumo.consumidorDireto} />
        <MimoIndicador
          rotulo="Consumidor paga menos no indireto"
          valor={c.resumo.consumidorIndireto}
        />
      </dl>

      <div className={caixaTabela}>
        <Table aria-label="Comparativo direto e indireto">
          <TableHeader>
            <TableRow>
              <TableHead rowSpan={2}>Produto</TableHead>
              <TableHead colSpan={3} className="border-l text-center">
                Venda direta
              </TableHead>
              <TableHead colSpan={4} className="border-l text-center">
                Indireto (distribuidor)
              </TableHead>
              <TableHead colSpan={4} className="border-l text-center">
                Comparação
              </TableHead>
            </TableRow>
            <TableRow>
              <TableHead className="border-l text-right">Preço MiMo</TableHead>
              <TableHead className="text-right">Margem</TableHead>
              <TableHead className="text-right">Consumidor</TableHead>
              <TableHead className="border-l text-right">Preço MiMo</TableHead>
              <TableHead className="text-right">Margem</TableHead>
              <TableHead className="text-right">Dist. → varejo</TableHead>
              <TableHead className="text-right">Consumidor</TableHead>
              <TableHead className="border-l text-right">Dif. margem</TableHead>
              <TableHead className="text-right">Dif. consumidor</TableHead>
              <TableHead>Melhor margem</TableHead>
              <TableHead>Menor preço</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {c.linhas.map((l) => (
              <TableRow key={l.codigo}>
                <TableCell className="min-w-56">
                  <span className="block font-mono text-xs text-muted-foreground">{l.codigo}</span>
                  {l.produto}
                </TableCell>
                <TableCell className={cn(num, "border-l")}>{moeda(l.direto.preco)}</TableCell>
                <TableCell className={num}>
                  <Margem v={l.direto.margemPct} />
                </TableCell>
                <TableCell className={num}>{moeda(l.direto.consumidor)}</TableCell>
                <TableCell className={cn(num, "border-l")}>{moeda(l.indireto.preco)}</TableCell>
                <TableCell className={num}>
                  <Margem v={l.indireto.margemPct} />
                </TableCell>
                <TableCell className={num}>{moeda(l.indireto.distVarejo)}</TableCell>
                <TableCell className={num}>{moeda(l.indireto.consumidor)}</TableCell>
                <TableCell className={cn(num, "border-l")}>{pontos(l.difMargem)}</TableCell>
                <TableCell className={num}>
                  {comSinal(l.difConsumidor, "moeda")}
                  <span className="block text-xs text-muted-foreground">
                    {comSinal(l.difConsumidorPct, "pct")}
                  </span>
                </TableCell>
                <TableCell>{ganhador(l.melhorMargem)}</TableCell>
                <TableCell>{ganhador(l.menorConsumidor)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Dif. margem = direto − indireto. Dif. consumidor = indireto − direto (positivo: o consumidor
        paga mais no indireto).
      </p>
    </div>
  );
}

/* ───────────── Comparar canais ───────────── */

function Cenario({
  titulo,
  c,
  aoMudar,
}: {
  titulo: string;
  c: CenarioCanal;
  aoMudar: (c: CenarioCanal) => void;
}) {
  return (
    <fieldset className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-3">
      <legend className="px-1 text-sm font-medium">{titulo}</legend>
      <SeletorCanal rotulo="Canal" valor={c.canal} aoMudar={(canal) => aoMudar({ ...c, canal })} />
      <Rotulo texto="Ajuste no preço MiMo">
        <CampoNumero
          tipo="ajuste"
          permiteVazio={false}
          rotulo={`${titulo}: ajuste no preço MiMo`}
          valor={c.ajustePreco}
          aoMudar={(v) => aoMudar({ ...c, ajustePreco: v ?? "0" })}
        />
      </Rotulo>
      <Rotulo texto="Ajuste no preço ao consumidor">
        <CampoNumero
          tipo="ajuste"
          permiteVazio={false}
          rotulo={`${titulo}: ajuste no preço ao consumidor`}
          valor={c.ajusteConsumidor}
          aoMudar={(v) => aoMudar({ ...c, ajusteConsumidor: v ?? "0" })}
        />
      </Rotulo>
    </fieldset>
  );
}

export function AbaCanais({ a }: { a: Arvore }) {
  const [x, setX] = useState<CenarioCanal>({
    canal: "Televendas",
    ajustePreco: "0",
    ajusteConsumidor: "0",
  });
  const [y, setY] = useState<CenarioCanal>({
    canal: "Distribuidor",
    ajustePreco: "0",
    ajusteConsumidor: "0",
  });
  const r = useMemo(() => compararCanais(a, x, y), [a, x, y]);
  const nome = (v: string | null) =>
    v === null ? "—" : v === "igual" ? "Igual" : v === "a" ? x.canal : y.canal;
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Simulação: os ajustes valem só nesta tela e não alteram a árvore.
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        <Cenario titulo="Cenário A" c={x} aoMudar={setX} />
        <Cenario titulo="Cenário B" c={y} aoMudar={setY} />
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        <MimoIndicador
          rotulo={`Preço MiMo médio · A × B`}
          valor={`${moeda(r.resumo.a.preco)} × ${moeda(r.resumo.b.preco)}`}
        />
        <MimoIndicador
          rotulo="Margem MiMo média · A × B"
          valor={`${percentual(r.resumo.a.margemPct)} × ${percentual(r.resumo.b.margemPct)}`}
        />
        <MimoIndicador
          rotulo="Preço ao consumidor médio · A × B"
          valor={`${moeda(r.resumo.a.consumidor)} × ${moeda(r.resumo.b.consumidor)}`}
        />
      </dl>
      {(r.resumo.a.consumidor === null || r.resumo.b.consumidor === null) && (
        <MimoAviso tom="atencao">
          Algum dos canais não tem preço ao consumidor. Em Televendas, E-commerce, Marketplace e
          TikTok Shop ele é informado na aba Árvore, coluna Preço ao consumidor.
        </MimoAviso>
      )}
      <div className={caixaTabela}>
        <Table aria-label="Comparativo entre canais">
          <TableHeader>
            <TableRow>
              <TableHead rowSpan={2}>Produto</TableHead>
              <TableHead colSpan={3} className="border-l text-center">
                A · {x.canal}
              </TableHead>
              <TableHead colSpan={3} className="border-l text-center">
                B · {y.canal}
              </TableHead>
              <TableHead colSpan={4} className="border-l text-center">
                B em relação a A
              </TableHead>
            </TableRow>
            <TableRow>
              <TableHead className="border-l text-right">Preço MiMo</TableHead>
              <TableHead className="text-right">Margem</TableHead>
              <TableHead className="text-right">Consumidor</TableHead>
              <TableHead className="border-l text-right">Preço MiMo</TableHead>
              <TableHead className="text-right">Margem</TableHead>
              <TableHead className="text-right">Consumidor</TableHead>
              <TableHead className="border-l text-right">Preço MiMo</TableHead>
              <TableHead className="text-right">Margem</TableHead>
              <TableHead>Menor preço</TableHead>
              <TableHead>Maior margem</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.linhas.map((l) => (
              <TableRow key={l.codigo}>
                <TableCell className="min-w-56">
                  <span className="block font-mono text-xs text-muted-foreground">{l.codigo}</span>
                  {l.produto}
                </TableCell>
                <TableCell className={cn(num, "border-l")}>{moeda(l.a.preco)}</TableCell>
                <TableCell className={num}>
                  <Margem v={l.a.margemPct} />
                </TableCell>
                <TableCell className={num}>{moeda(l.a.consumidor)}</TableCell>
                <TableCell className={cn(num, "border-l")}>{moeda(l.b.preco)}</TableCell>
                <TableCell className={num}>
                  <Margem v={l.b.margemPct} />
                </TableCell>
                <TableCell className={num}>{moeda(l.b.consumidor)}</TableCell>
                <TableCell className={cn(num, "border-l")}>
                  {comSinal(l.difPrecoPct, "pct")}
                </TableCell>
                <TableCell className={num}>{pontos(l.difMargemPct)}</TableCell>
                <TableCell>{nome(l.menorConsumidor)}</TableCell>
                <TableCell>{nome(l.maiorMargem)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/* ───────────── Matriz de preços ───────────── */

export function AbaMatriz({ a }: { a: Arvore }) {
  const [base, setBase] = useState<CanalArvore>("Venda Direta");
  const [comparado, setComparado] = useState<CanalArvore>("Distribuidor");
  const m = matrizPrecos(a, base, comparado);
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
        <SeletorCanal rotulo="Canal base" valor={base} aoMudar={setBase} />
        <SeletorCanal rotulo="Comparar com" valor={comparado} aoMudar={setComparado} />
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MimoIndicador rotulo={`Preço médio · ${base}`} valor={moeda(m.resumo.base)} />
        <MimoIndicador rotulo={`Preço médio · ${comparado}`} valor={moeda(m.resumo.comparado)} />
        <MimoIndicador rotulo="Diferença média" valor={comSinal(m.resumo.dif, "moeda")} />
        <MimoIndicador rotulo="Diferença média %" valor={comSinal(m.resumo.difPct, "pct")} />
      </dl>
      <div className={caixaTabela}>
        <Table aria-label="Matriz de preços MiMo por canal">
          <TableHeader>
            <TableRow>
              <TableHead>Produto</TableHead>
              {CANAIS_ARVORE.map((c) => (
                <TableHead
                  key={c}
                  className={cn(
                    "text-right",
                    (c === base || c === comparado) && "bg-primary/10 text-foreground",
                  )}
                >
                  {c}
                </TableHead>
              ))}
              <TableHead className="border-l text-right">Dif. R$</TableHead>
              <TableHead className="text-right">Dif. %</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {m.linhas.map((l) => (
              <TableRow key={l.codigo}>
                <TableCell className="min-w-56">
                  <span className="block font-mono text-xs text-muted-foreground">{l.codigo}</span>
                  {l.produto}
                </TableCell>
                {CANAIS_ARVORE.map((c) => (
                  <TableCell
                    key={c}
                    className={cn(num, (c === base || c === comparado) && "bg-primary/5")}
                  >
                    {moeda(l.precos[c])}
                  </TableCell>
                ))}
                <TableCell className={cn(num, "border-l")}>{comSinal(l.dif, "moeda")}</TableCell>
                <TableCell className={num}>{comSinal(l.difPct, "pct")}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Diferença = {comparado} − {base}. Médias consideram só os produtos com preço nos dois
        canais.
      </p>
    </div>
  );
}

/* ───────────── Histórico ───────────── */

export function AbaHistorico({
  historico,
}: {
  historico: { versao: number; origem: string | null; em: string; autor: string }[];
}) {
  if (!historico.length)
    return <p className="text-sm text-muted-foreground">Nenhuma versão registrada.</p>;
  return (
    <ol className="space-y-2" aria-label="Versões da Árvore Comercial">
      {historico.map((h) => (
        <li
          key={h.versao}
          className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm"
        >
          <span>
            <strong>Versão {h.versao}</strong> · {h.origem ?? "Edição"}
          </span>
          <span className="text-muted-foreground">
            {new Date(h.em).toLocaleString("pt-BR")} · {h.autor}
          </span>
        </li>
      ))}
    </ol>
  );
}
