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
  referenciaDemandaOmie,
  relatorioDemandaMesOmie,
} from "@/lib/mimo-relatorios-omie.functions";
import {
  csvDemanda,
  JANELAS_DEMANDA,
  mesesDemanda,
  montarDemanda,
  rotuloMes,
  totaisDemanda,
  type DemandaMes,
  type JanelaDemanda,
  type LinhaDemanda,
  type MedidaDemanda,
  type Medidas,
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

type Ordem = "produto" | JanelaDemanda | "cobertura";
type Execucao =
  | { estado: "parado" | "interrompido" | "concluido" }
  | { estado: "lendo"; atual: number }
  | { estado: "erro"; mensagem: string };

const ROTULO_MEDIDA: Record<MedidaDemanda, string> = {
  unidades: "Unidades",
  custo: "R$ a preço de custo",
  venda: "R$ a preço de venda (Venda Direta)",
};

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
 * Demanda faturada por produto (M0, M-1, L3, L6, L12) ao lado do estoque. O Omie só é lido por
 * clique, um mês por requisição; medida, agrupamento, ordem e filtros são calculados aqui.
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
  const hoje = hojeMimo();
  const meses = useMemo(() => mesesDemanda(hoje), [hoje]);
  const [medida, setMedida] = useState<MedidaDemanda>("unidades");
  const [agrupar, setAgrupar] = useState<"produto" | "item">("produto");
  const [ordem, setOrdem] = useState<Ordem>("produto");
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
  // Só observam o cache: nada é lido ao abrir a aba.
  const consultas = useQueries({
    queries: meses.map((m, i) => ({ ...opcoesMes(m, i), enabled: false })),
  });
  const referencia = useQuery({ ...opcoesReferencia, enabled: false });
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
      await qc.fetchQuery(opcoesReferencia);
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
          })
        : null,
    [quantosLidos, hoje, lidos, estoque, referencia.data, base, agrupar],
  );
  const linhas = useMemo(() => {
    if (!resultado) return [];
    const termo = semAcento(busca.trim());
    const filtradas = resultado.linhas.filter(
      (l) =>
        (grupo === "todos" || (grupo === "minimo" ? l.abaixoMinimo : l.grupo === grupo)) &&
        (!termo || semAcento(`${l.produto} ${l.codigo} ${l.detalhe}`).includes(termo)),
    );
    if (ordem === "produto") return filtradas;
    const valor = (l: LinhaDemanda) =>
      ordem === "cobertura" ? l.coberturaMeses : (l.demanda[ordem]?.[medida] ?? null);
    // Sem valor sempre no fim; cobertura da menor para a maior, demanda da maior para a menor.
    return [...filtradas].sort((a, b) => {
      const x = valor(a),
        y = valor(b);
      if (x === null || y === null) return x === null ? (y === null ? 0 : 1) : -1;
      return ordem === "cobertura" ? x - y : y - x;
    });
  }, [resultado, grupo, busca, ordem, medida]);
  const totais = useMemo(() => totaisDemanda(linhas), [linhas]);
  const filtrado = grupo !== "todos" || busca.trim() !== "";
  const lendo = execucao.estado === "lendo";
  const faltam = meses.length - quantosLidos;
  const rotuloBase = base === "omie" ? "Omie" : "Árvore";
  const foraDoTotal = (() => {
    if (medida === "unidades") {
      const n = Math.max(totais.estoque?.foraUnidades ?? 0, ...JANELAS_DEMANDA.map((j) => totais.demanda[j.id]?.foraUnidades ?? 0));
      return n > 0
        ? `${n} linha(s) sem embalagem identificada estão na unidade do item no Omie e ficam fora do total em unidades.`
        : "";
    }
    const campo = medida === "custo" ? "semCusto" : "semPreco";
    const n = Math.max(totais.estoque?.[campo] ?? 0, ...JANELAS_DEMANDA.map((j) => totais.demanda[j.id]?.[campo] ?? 0));
    if (n === 0) return "";
    return medida === "custo"
      ? `${n} linha(s) sem custo na base ${rotuloBase} ficam fora do total a preço de custo.`
      : `${n} produto(s) de venda sem preço na Venda Direta ficam fora do total a preço de venda.`;
  })();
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
            <label className="grid gap-1.5 text-sm">
              Unidade de medida
              <select
                aria-label="Unidade de medida"
                className={cn(mimoCampo, "h-10")}
                value={medida}
                onChange={(e) => setMedida(e.target.value as MedidaDemanda)}
              >
                {(Object.keys(ROTULO_MEDIDA) as MedidaDemanda[]).map((m) => (
                  <option key={m} value={m}>
                    {ROTULO_MEDIDA[m]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              Agrupar
              <select
                aria-label="Agrupar"
                className={cn(mimoCampo, "h-10")}
                value={agrupar}
                onChange={(e) => setAgrupar(e.target.value as "produto" | "item")}
              >
                <option value="produto">Por produto (embalagens somadas)</option>
                <option value="item">Por item do Omie (embalagem)</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              Ordenar por
              <select
                aria-label="Ordenar por"
                className={cn(mimoCampo, "h-10")}
                value={ordem}
                onChange={(e) => setOrdem(e.target.value as Ordem)}
              >
                <option value="produto">Produto</option>
                {JANELAS_DEMANDA.map((j) => (
                  <option key={j.id} value={j.id}>
                    Maior demanda {j.rotulo}
                  </option>
                ))}
                <option value="cobertura">Menor cobertura</option>
              </select>
            </label>
          </div>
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
          {medida === "custo" && base === "omie" && !estoque?.length && (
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
                    <TableHead>Produto</TableHead>
                    <TableHead className="whitespace-nowrap">Estoque</TableHead>
                    {JANELAS_DEMANDA.map((j) => (
                      <TableHead key={j.id} className="whitespace-nowrap">
                        {j.rotulo}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {subtitulo(j)}
                        </span>
                      </TableHead>
                    ))}
                    <TableHead className="whitespace-nowrap">
                      Cobertura
                      <span className="block text-xs font-normal text-muted-foreground">
                        estoque ÷ L3
                      </span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {linhas.map((l) => (
                    <TableRow key={l.chave} className="align-top">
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
                        {celula(l.estoque, medida)}
                        {l.abaixoMinimo && <MimoSelo className="ml-2">Abaixo</MimoSelo>}
                      </TableCell>
                      {JANELAS_DEMANDA.map((j) => (
                        <TableCell key={j.id} className="whitespace-nowrap tabular-nums">
                          {celula(l.demanda[j.id], medida)}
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
                    <TableCell>
                      {filtrado ? `Totais do filtro (${linhas.length} linhas)` : "Totais"}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {ROTULO_MEDIDA[medida]}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {celulaTotal(totais.estoque, medida)}
                    </TableCell>
                    {JANELAS_DEMANDA.map((j) => (
                      <TableCell key={j.id} className="whitespace-nowrap">
                        {celulaTotal(totais.demanda[j.id], medida)}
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
          {foraDoTotal && <p className="text-xs text-muted-foreground">{foraDoTotal}</p>}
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
            Unidades: display vale 15 unidades e caixa vale a quantidade da descrição no Omie ("CX
            C/ N UN"); unidade, display e caixa do mesmo produto são somados. Item sem embalagem
            identificada (insumos, por exemplo) fica na unidade em que está no Omie.
          </li>
          <li>
            R$ a preço de custo = quantidade × custo atual (a mesma "Base do custo" escolhida
            acima). R$ a preço de venda = quantidade × preço atual da Venda Direta na Árvore
            Comercial. São valores de hoje aplicados a todos os meses, não o valor das notas. Sem
            custo ou sem preço a célula mostra "sem custo" ou "sem preço", nunca zero.
          </li>
          <li>
            Cobertura = estoque da posição consultada ÷ demanda L3, em meses de venda. "Sem
            demanda" quando a L3 é zero.
          </li>
          <li>
            A leitura só começa pelo botão, um mês por vez, com pausa entre os meses, porque o Omie
            bloqueia consultas repetidas ou em excesso. Trocar medida, agrupamento, ordem ou filtro
            não consulta o Omie de novo.
          </li>
        </ul>
      </MimoRecolhivel>
    </section>
  );
}
