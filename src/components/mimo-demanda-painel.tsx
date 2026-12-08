import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  categoriasDemandaOmie,
  referenciaDemandaOmie,
  relatorioDemandaMesOmie,
} from "@/lib/mimo-relatorios-omie.functions";
import {
  avisosForaDoTotal,
  csvDemanda,
  JANELAS_DEMANDA,
  mesesDemanda,
  montarDemanda,
  ordenarDemanda,
  rotuloMes,
  totaisDemanda,
  type DemandaMes,
  type MedidaDemanda,
  type Medidas,
  type OrdemDemanda,
  type TotalDemanda,
} from "@/lib/mimo-demanda";
import type { LinhaEstoque } from "@/lib/mimo-estoque";
import { hojeMimo } from "@/lib/mimo-periodo";
import { MimoAviso, MimoRecolhivel, MimoSelo, mimoCampo, mimoCartao } from "./mimo-ui";
import { cn } from "@/lib/utils";

/** Pausa entre um mês e outro: o Omie bloqueia consultas em rajada. */
export const PAUSA_ENTRE_MESES_MS = 2000;
/** O mês vigente só é relido depois disso: repetir a mesma consulta em seguida é bloqueado pelo Omie. */
export const VALIDADE_MES_VIGENTE_MS = 10 * 60_000;
const GUARDAR_MS = 24 * 3600_000;

const dinheiro = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const quantidade = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const dataCurta = (iso: string) => iso.slice(5).split("-").reverse().join("/");

type Execucao =
  | { estado: "parado" | "interrompido" | "concluido" }
  | { estado: "lendo"; atual: number }
  | { estado: "erro"; mensagem: string };

const ROTULO_MEDIDA: Record<MedidaDemanda, string> = {
  unidades: "Unidades",
  custo: "R$ a preço de custo",
  venda: "R$ a preço de venda (Venda Direta)",
};
const MEDIDAS = Object.keys(ROTULO_MEDIDA) as MedidaDemanda[];
/** Valor do filtro para as linhas sem categoria no catálogo. */
const SEM_CATEGORIA = "(sem categoria)";

function celula(m: Medidas | null, medida: MedidaDemanda) {
  if (m === null) return "—";
  if (medida === "unidades") return quantidade(m.unidades);
  const valor = m[medida];
  return valor === null ? (medida === "custo" ? "sem custo" : "sem preço") : dinheiro(valor);
}
function celulaTotal(t: TotalDemanda | null, medida: MedidaDemanda) {
  if (t === null) return "—";
  return medida === "unidades" ? quantidade(t.unidades) : dinheiro(t[medida]);
}

function baixar(conteudo: string, nome: string) {
  const u = URL.createObjectURL(new Blob([conteudo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = u;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
}

/**
 * Estoque e demanda no modelo da planilha da gestão: Código, Categoria, Produto, Estoque e a
 * demanda faturada (M0, M-1, L3, L6, L12), uma linha por item do Omie. O Omie só é lido por
 * clique, um mês por requisição; as medidas (uma para o estoque, outra para a demanda),
 * agrupamento, ordem e filtros são calculados aqui.
 */
export function MimoDemandaPainel({
  estoque,
  base,
  grupo,
  busca,
  pausaMs = PAUSA_ENTRE_MESES_MS,
}: {
  /** Linhas da posição de estoque já carregada pela aba (sem filtro); nulo se indisponível. */
  estoque: LinhaEstoque[] | null;
  base: "omie" | "arvore";
  grupo: "todos" | "venda" | "outros" | "minimo";
  busca: string;
  pausaMs?: number;
}) {
  const qc = useQueryClient();
  const lerMes = useServerFn(relatorioDemandaMesOmie);
  const lerReferencia = useServerFn(referenciaDemandaOmie);
  const lerCategorias = useServerFn(categoriasDemandaOmie);
  const hoje = hojeMimo();
  const meses = useMemo(() => mesesDemanda(hoje), [hoje]);
  const [medidaEstoque, setMedidaEstoque] = useState<MedidaDemanda>("unidades");
  const [medidaDemanda, setMedidaDemanda] = useState<MedidaDemanda>("unidades");
  const [agrupar, setAgrupar] = useState<"produto" | "item">("item");
  const [ordem, setOrdem] = useState<OrdemDemanda>("codigo");
  const [categoria, setCategoria] = useState("");
  const [execucao, setExecucao] = useState<Execucao>({ estado: "parado" });
  const [recado, setRecado] = useState("");
  const parar = useRef(false);
  useEffect(() => {
    parar.current = false;
    return () => {
      parar.current = true;
    };
  }, []);

  const opcoesMes = (mes: string, indice: number) => ({
    // O mês vigente guarda o dia na chave: depois da virada ele é relido como mês fechado.
    queryKey: ["mimo-omie-demanda-mes", mes, indice === 0 ? hoje : "fechado"],
    queryFn: async (): Promise<DemandaMes> => {
      const r = await lerMes({ data: { mes } });
      if (!r.disponivel) throw Error(r.mensagem);
      if (indice > 0 && !r.resultado.fechado)
        throw Error("O servidor ainda trata este mês como vigente. Tente novamente em instantes.");
      return r.resultado;
    },
    staleTime: indice === 0 ? VALIDADE_MES_VIGENTE_MS : Infinity,
    gcTime: GUARDAR_MS,
    retry: false as const,
  });
  const opcoesReferencia = {
    queryKey: ["mimo-omie-demanda-referencia"],
    queryFn: () => lerReferencia(),
    staleTime: 5 * 60_000,
    gcTime: GUARDAR_MS,
    retry: false as const,
  };
  // Catálogo do Tira-pedido (código e categoria): leitura do Supabase, nunca do Omie.
  const opcoesCategorias = {
    queryKey: ["mimo-omie-demanda-categorias"],
    queryFn: () => lerCategorias(),
    staleTime: 5 * 60_000,
    gcTime: GUARDAR_MS,
    retry: false as const,
  };
  // Só observam o cache: nada é lido ao abrir a aba.
  const consultas = useQueries({
    queries: meses.map((m, i) => ({ ...opcoesMes(m, i), enabled: false })),
  });
  const referencia = useQuery({ ...opcoesReferencia, enabled: false });
  const categorias = useQuery({ ...opcoesCategorias, enabled: false });
  const versao = consultas.map((c) => c.dataUpdatedAt).join(",");
  const lidos = useMemo(
    () => Object.fromEntries(meses.map((m, i) => [m, consultas[i].data])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meses, versao],
  );
  const quantosLidos = consultas.filter((c) => c.data).length;

  const fresco = (chave: readonly unknown[], validade: number) => {
    const s = qc.getQueryState(chave);
    return (
      s?.data !== undefined && !s.isInvalidated && Date.now() - s.dataUpdatedAt < validade
    );
  };
  async function calcular() {
    if (execucao.estado === "lendo") return;
    parar.current = false;
    setRecado("");
    let leu = false;
    try {
      setExecucao({ estado: "lendo", atual: 0 });
      // Sem as categorias a tabela segue: a coluna fica em branco e a tela avisa.
      await Promise.all([
        qc.fetchQuery(opcoesReferencia),
        qc.fetchQuery(opcoesCategorias).catch(() => null),
      ]);
      for (let i = 0; i < meses.length; i++) {
        if (parar.current) return setExecucao({ estado: "interrompido" });
        const o = opcoesMes(meses[i], i);
        if (fresco(o.queryKey, o.staleTime)) continue;
        setExecucao({ estado: "lendo", atual: i });
        if (leu) await new Promise<void>((ok) => setTimeout(ok, pausaMs));
        if (parar.current) return setExecucao({ estado: "interrompido" });
        await qc.fetchQuery(o);
        leu = true;
      }
      setExecucao({ estado: "concluido" });
      if (!leu) {
        const lidoEm = qc.getQueryState(opcoesMes(meses[0], 0).queryKey)?.dataUpdatedAt ?? 0;
        const hora = new Date(lidoEm + VALIDADE_MES_VIGENTE_MS).toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        });
        setRecado(
          `Tudo já está lido. O mês vigente pode ser relido a partir de ${hora}: o Omie bloqueia a mesma consulta repetida em seguida.`,
        );
      }
    } catch (erro) {
      if (parar.current) return;
      setExecucao({
        estado: "erro",
        mensagem:
          erro instanceof Error && erro.message
            ? erro.message
            : "Não foi possível consultar o Omie. Tente novamente em instantes.",
      });
    }
  }

  const resultado = useMemo(
    () =>
      quantosLidos > 0
        ? montarDemanda({
            hoje,
            meses: lidos,
            estoque,
            referencia: referencia.data ?? [],
            base,
            agrupar,
            categorias: categorias.data,
          })
        : null,
    [quantosLidos, hoje, lidos, estoque, referencia.data, base, agrupar, categorias.data],
  );
  // Categorias das linhas, na ordem do modelo; "sem categoria" só quando convive com alguma.
  const opcoesCategoria = useMemo(() => {
    const nomes = [...new Set((resultado?.linhas ?? []).flatMap((l) => l.categoria ?? []))];
    return nomes.length && resultado?.linhas.some((l) => l.categoria === null)
      ? [...nomes, SEM_CATEGORIA]
      : nomes;
  }, [resultado]);
  const categoriaAtiva = opcoesCategoria.includes(categoria) ? categoria : "";
  const linhas = useMemo(() => {
    if (!resultado) return [];
    const termo = semAcento(busca.trim());
    const filtradas = resultado.linhas.filter(
      (l) =>
        (grupo === "todos" || (grupo === "minimo" ? l.abaixoMinimo : l.grupo === grupo)) &&
        (!categoriaAtiva || (l.categoria ?? SEM_CATEGORIA) === categoriaAtiva) &&
        (!termo ||
          semAcento(`${l.produto} ${l.codigo} ${l.categoria ?? ""} ${l.detalhe}`).includes(termo)),
    );
    return ordenarDemanda(filtradas, ordem, medidaDemanda);
  }, [resultado, grupo, busca, categoriaAtiva, ordem, medidaDemanda]);
  const totais = useMemo(() => totaisDemanda(linhas), [linhas]);
  const filtrado = grupo !== "todos" || busca.trim() !== "" || categoriaAtiva !== "";
  const lendo = execucao.estado === "lendo";
  const faltam = meses.length - quantosLidos;
  const rotuloBase = base === "omie" ? "Omie" : "Árvore";
  const foraDoTotal = avisosForaDoTotal(
    totais,
    { estoque: medidaEstoque, demanda: medidaDemanda },
    rotuloBase,
  );
  const subtitulo = (j: (typeof JANELAS_DEMANDA)[number]) => {
    const info = resultado?.janelas[j.id];
    if (!info) return "";
    if (info.lidos < info.total)
      return info.total === 1 ? "mês não lido" : `${info.lidos} de ${info.total} meses lidos`;
    if (j.id === "m0") return `${rotuloMes(info.meses[0])}, até ${dataCurta(lidos[meses[0]]?.fim ?? hoje)}`;
    if (j.id === "m1") return rotuloMes(info.meses[0]);
    return `média ${rotuloMes(info.meses[info.meses.length - 1])} a ${rotuloMes(info.meses[0])}`;
  };

  return (
    <section aria-label="Demanda" className="space-y-4">
      <div className={cn(mimoCartao, "space-y-3 p-5")}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl space-y-1">
            <h2 className="text-base font-semibold">Demanda (M0, M-1, L3, L6 e L12)</h2>
            <p className="text-sm text-muted-foreground">
              Quantidade faturada nas NF-e do Omie, mês a mês: o mês vigente e os 12 meses
              fechados. A leitura leva cerca de 2 minutos na primeira vez; os meses fechados ficam
              guardados enquanto o painel estiver aberto.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {lendo ? (
              <Button
                variant="outline"
                onClick={() => {
                  parar.current = true;
                }}
              >
                Parar
              </Button>
            ) : (
              <Button onClick={calcular}>
                {quantosLidos === 0
                  ? "Calcular demanda"
                  : faltam > 0
                    ? "Continuar de onde parou"
                    : "Atualizar mês vigente"}
              </Button>
            )}
            <Button
              variant="outline"
              disabled={!resultado}
              onClick={() => baixar(csvDemanda(linhas, rotuloBase), `mimo-demanda-${hoje}.csv`)}
            >
              <Download />
              CSV da demanda
            </Button>
          </div>
        </div>
        {lendo && (
          <div className="space-y-2">
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              Lendo {Math.min(quantosLidos + 1, meses.length)} de {meses.length} meses (
              {rotuloMes(meses[execucao.atual])})…
            </p>
            <progress
              aria-label="Meses lidos"
              className="h-2 w-full"
              max={meses.length}
              value={quantosLidos}
            />
          </div>
        )}
        {execucao.estado === "erro" && (
          <MimoAviso tom="erro" role="alert">
            {execucao.mensagem} {quantosLidos} de {meses.length} meses lidos; o que já foi lido
            continua valendo. Use "{quantosLidos ? "Continuar de onde parou" : "Calcular demanda"}"
            para retomar.
          </MimoAviso>
        )}
        {execucao.estado === "interrompido" && (
          <MimoAviso role="status">
            Leitura interrompida: {quantosLidos} de {meses.length} meses lidos.
          </MimoAviso>
        )}
        {recado && <MimoAviso role="status">{recado}</MimoAviso>}
      </div>

      {resultado && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            {(
              [
                ["Estoque em", medidaEstoque, setMedidaEstoque],
                ["Demanda em", medidaDemanda, setMedidaDemanda],
              ] as const
            ).map(([rotulo, valor, definir]) => (
              <label key={rotulo} className="grid gap-1.5 text-sm">
                {rotulo}
                <select
                  aria-label={rotulo}
                  className={cn(mimoCampo, "h-10")}
                  value={valor}
                  onChange={(e) => definir(e.target.value as MedidaDemanda)}
                >
                  {MEDIDAS.map((m) => (
                    <option key={m} value={m}>
                      {ROTULO_MEDIDA[m]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {opcoesCategoria.length > 0 && (
              <label className="grid gap-1.5 text-sm">
                Categoria
                <select
                  aria-label="Categoria"
                  className={cn(mimoCampo, "h-10")}
                  value={categoriaAtiva}
                  onChange={(e) => setCategoria(e.target.value)}
                >
                  <option value="">Todas</option>
                  {opcoesCategoria.map((c) => (
                    <option key={c} value={c}>
                      {c === SEM_CATEGORIA ? "Sem categoria" : c}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="grid gap-1.5 text-sm">
              Agrupar
              <select
                aria-label="Agrupar"
                className={cn(mimoCampo, "h-10")}
                value={agrupar}
                onChange={(e) => setAgrupar(e.target.value as "produto" | "item")}
              >
                <option value="item">Por item do Omie (caixa, display e unidade)</option>
                <option value="produto">Por produto (embalagens somadas)</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              Ordenar por
              <select
                aria-label="Ordenar por"
                className={cn(mimoCampo, "h-10")}
                value={ordem}
                onChange={(e) => setOrdem(e.target.value as OrdemDemanda)}
              >
                <option value="codigo">Código (modelo da planilha)</option>
                <option value="produto">Produto (A a Z)</option>
                {JANELAS_DEMANDA.map((j) => (
                  <option key={j.id} value={j.id}>
                    Maior demanda {j.rotulo}
                  </option>
                ))}
                <option value="cobertura">Menor cobertura</option>
              </select>
            </label>
          </div>
          <p className="text-xs text-muted-foreground">
            Estoque e demanda podem ser vistos em medidas diferentes. A cobertura é sempre estoque
            ÷ L3 em unidades, qualquer que seja a medida escolhida.
          </p>
          {categorias.isError && (
            <MimoAviso role="status">
              Não foi possível ler as categorias no catálogo do Tira-pedido: a coluna Categoria
              fica em branco. Clique no botão da demanda acima para tentar de novo.
            </MimoAviso>
          )}
          {faltam > 0 && !lendo && (
            <MimoAviso tom="atencao" role="status">
              Histórico incompleto: {quantosLidos} de {meses.length} meses lidos. As janelas que
              dependem dos meses que faltam aparecem em branco, nunca com média parcial.
            </MimoAviso>
          )}
          {estoque === null && (
            <MimoAviso role="status">
              A posição de estoque não está disponível: a demanda aparece sem estoque e sem
              cobertura.
            </MimoAviso>
          )}
          {medidaDemanda === "custo" && base === "omie" && !estoque?.length && (
            <MimoAviso role="status">
              O custo médio do Omie vem da posição de estoque, que está vazia. Escolha "Custo da
              Árvore Comercial" em Base do custo para valorizar a demanda.
            </MimoAviso>
          )}
          {resultado.mesesSemNotas.length > 0 && (
            <MimoAviso role="status">
              Sem nenhuma NF-e no Omie em {resultado.mesesSemNotas.map(rotuloMes).join(", ")}:{" "}
              {resultado.mesesSemNotas.length === 1 ? "esse mês conta" : "esses meses contam"} como
              zero nas médias. Se a empresa ainda não faturava pelo Omie nesse período, a média
              fica menor que a demanda real.
            </MimoAviso>
          )}
          {linhas.length ? (
            <div className="overflow-x-auto rounded-2xl border border-border bg-card">
              <Table aria-label="Estoque e demanda">
                <TableHeader>
                  <TableRow>
                    <TableHead>Código</TableHead>
                    <TableHead>Categoria</TableHead>
                    <TableHead>Produto</TableHead>
                    <TableHead className="whitespace-nowrap">Estoque</TableHead>
                    {JANELAS_DEMANDA.map((j) => (
                      <TableHead key={j.id} className="whitespace-nowrap">
                        Demanda ({j.rotulo})
                        <span className="block text-xs font-normal text-muted-foreground">
                          {subtitulo(j)}
                        </span>
                      </TableHead>
                    ))}
                    <TableHead className="whitespace-nowrap">
                      Cobertura
                      <span className="block text-xs font-normal text-muted-foreground">
                        estoque ÷ L3, em unidades
                      </span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {linhas.map((l) => (
                    <TableRow key={l.chave} className="align-top">
                      <TableCell className="whitespace-nowrap font-medium">{l.codigo}</TableCell>
                      <TableCell>{l.categoria ?? "—"}</TableCell>
                      <TableCell>
                        <p className="font-medium">{l.produto}</p>
                        <p className="text-xs text-muted-foreground">
                          {[l.detalhe, l.grupo === "outros" ? "Insumo/outros" : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        {(l.avisos.length > 0 || !l.emUnidades) && (
                          <p className="text-xs text-muted-foreground">
                            {[
                              ...l.avisos,
                              l.emUnidades ? "" : "Quantidade na unidade do item no Omie",
                            ]
                              .filter(Boolean)
                              .join("; ")}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {celula(l.estoque, medidaEstoque)}
                        {l.abaixoMinimo && <MimoSelo className="ml-2">Abaixo</MimoSelo>}
                      </TableCell>
                      {JANELAS_DEMANDA.map((j) => (
                        <TableCell key={j.id} className="whitespace-nowrap tabular-nums">
                          {celula(l.demanda[j.id], medidaDemanda)}
                        </TableCell>
                      ))}
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {l.coberturaMeses !== null
                          ? `${quantidade(l.coberturaMeses)} ${l.coberturaMeses === 1 ? "mês" : "meses"}`
                          : l.semDemandaL3
                            ? "sem demanda"
                            : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/50 font-semibold tabular-nums">
                    <TableCell colSpan={3}>
                      {filtrado ? `Totais do filtro (${linhas.length} linhas)` : "Totais"}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {medidaEstoque === medidaDemanda
                          ? ROTULO_MEDIDA[medidaEstoque]
                          : `Estoque: ${ROTULO_MEDIDA[medidaEstoque]} · Demanda: ${ROTULO_MEDIDA[medidaDemanda]}`}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {celulaTotal(totais.estoque, medidaEstoque)}
                    </TableCell>
                    {JANELAS_DEMANDA.map((j) => (
                      <TableCell key={j.id} className="whitespace-nowrap">
                        {celulaTotal(totais.demanda[j.id], medidaDemanda)}
                      </TableCell>
                    ))}
                    <TableCell />
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="rounded-2xl border border-dashed border-border bg-card/60 p-6 text-center text-sm text-muted-foreground">
              {resultado.linhas.length
                ? "Nenhum produto neste filtro."
                : "Nenhuma venda faturada nos meses lidos e nenhum item com saldo."}
            </p>
          )}
          {foraDoTotal.map((aviso) => (
            <p key={aviso} className="text-xs text-muted-foreground">
              {aviso}
            </p>
          ))}
          {(resultado.pendencias.parciaisSemDetalhe > 0 ||
            resultado.pendencias.itensSemBase > 0 ||
            resultado.pendencias.invalidas > 0) && (
            <p className="text-xs text-muted-foreground">
              Ficaram fora da demanda, sem estimativa:{" "}
              {[
                resultado.pendencias.parciaisSemDetalhe > 0 &&
                  `${resultado.pendencias.parciaisSemDetalhe} NF-e com devolução parcial sem detalhe por item`,
                resultado.pendencias.itensSemBase > 0 &&
                  `${resultado.pendencias.itensSemBase} item(ns) de NF-e sem código ou quantidade`,
                resultado.pendencias.invalidas > 0 &&
                  `${resultado.pendencias.invalidas} registro(s) do Omie sem os campos necessários`,
              ]
                .filter(Boolean)
                .join("; ")}
              .
            </p>
          )}
        </>
      )}
      <MimoRecolhivel titulo="Como a demanda é calculada">
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>
            Demanda = quantidade faturada: itens das NF-e de saída emitidas e válidas no Omie, de
            todos os canais, pela data de emissão, por mês-calendário de São Paulo. Ficam fora as
            canceladas, inutilizadas, denegadas, de homologação, as que não são NF-e normal de
            saída e as devolvidas; a quantidade devolvida de um item é abatida. É o mesmo critério
            de "Líquido por NF" e "SKU por cliente", então bonificações e remessas emitidas como
            NF-e de saída também entram.
          </li>
          <li>M0 = mês vigente, do dia 1º até hoje (parcial). M-1 = mês passado, fechado.</li>
          <li>
            L3, L6 e L12 = média mensal dos últimos 3, 6 e 12 meses fechados (o mês vigente não
            entra). Mês sem venda conta como zero. Se algum mês da janela ainda não foi lido, a
            janela fica em branco.
          </li>
          <li>
            Cada linha é um item do Omie, na ordem dos códigos: caixa (M), display (DP) e unidade
            (UN) do mesmo produto ficam em linhas seguidas. "Por produto" soma as três embalagens
            numa linha só.
          </li>
          <li>
            Categoria = a do produto no catálogo do Tira-pedido (Configurações), pelo código M;
            display e unidade usam a categoria da caixa. Produto fora do catálogo ou sem categoria
            fica com "—".
          </li>
          <li>
            Unidades: toda quantidade é convertida em unidades. Display vale 15 unidades e caixa
            vale a quantidade da descrição no Omie ("CX C/ N UN"). Item sem embalagem identificada
            (insumos, por exemplo) fica na unidade em que está no Omie.
          </li>
          <li>
            R$ a preço de custo = quantidade × custo atual (a mesma "Base do custo" escolhida
            acima). R$ a preço de venda = quantidade × preço atual da Venda Direta na Árvore
            Comercial. São valores de hoje aplicados a todos os meses, não o valor das notas. Sem
            custo ou sem preço a célula mostra "sem custo" ou "sem preço", nunca zero.
          </li>
          <li>
            Cobertura = estoque da posição consultada ÷ demanda L3, em meses de venda, sempre em
            unidades (não muda com "Estoque em" e "Demanda em"). "Sem demanda" quando a L3 é zero.
          </li>
          <li>
            A leitura só começa pelo botão, um mês por vez, com pausa entre os meses, porque o Omie
            bloqueia consultas repetidas ou em excesso. Trocar medida, categoria, agrupamento, ordem
            ou filtro não consulta o Omie de novo.
          </li>
        </ul>
      </MimoRecolhivel>
    </section>
  );
}
