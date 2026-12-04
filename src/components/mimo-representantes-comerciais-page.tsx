import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgePercent, Users } from "lucide-react";
import { toast } from "sonner";
import { MimoCarregando } from "@/components/mimo-carregando";
import {
  MimoAviso,
  MimoCabecalho,
  MimoIndicador,
  MimoRecolhivel,
  MimoSelo,
  mimoCampo,
  mimoCartao,
} from "@/components/mimo-ui";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ROTULO_MOTIVO,
  UFS_BR,
  atribuirUnidade,
  centavosParaReais,
  comissaoParaBps,
  csvDesempenho,
  formatarBps,
  indiceCabecalhoRepresentantes,
  lerTextoTabela,
  mapaManuais,
  periodoPadrao,
  periodoRepresentantesSchema,
  prepararPlanilhaRepresentantes,
  principaisPorUf,
  type ClienteRepresentante,
  type Desempenho,
  type LinhaDesempenho,
  type PeriodoRepresentantes,
  type PlanilhaRepresentantes,
  type RepresentanteComercial,
  type TerritorioRepresentante,
  type UnidadeCarteiraRep,
} from "@/lib/mimo-representantes-comerciais";
import {
  MOTIVOS_EXCLUSAO,
  ROTULO_EXCLUSAO,
  ROTULO_MOTIVO_NOTA,
  ROTULO_REGRA_CLIENTE,
  csvClientesOmie,
  csvDesempenhoOmie,
  formatarDocumentoOmie,
  type ResultadoFaturamentoOmie,
} from "@/lib/mimo-representantes-omie";
import {
  SEM_REPRESENTANTE,
  csvClientesComissao,
  filtrarClientesComissao,
  montarClientesComissao,
  totaisClientesComissao,
} from "@/lib/mimo-representantes-clientes-comissao";
import {
  atribuirClienteRepresentante,
  carregarRepresentantesComerciais,
  desempenhoRepresentantesComerciais,
  faturamentoOmieRepresentantesComerciais,
  historicoRepresentantesComerciais,
  importarRepresentantesComerciais,
  salvarRepresentanteComercial,
} from "@/lib/mimo-representantes-comerciais.functions";

const CHAVE = ["mimo-representantes-comerciais"] as const;
/** Mesma chave nas abas Desempenho e Clientes e comissões: uma consulta ao Omie serve às duas. */
const chaveOmie = (p: PeriodoRepresentantes) => [...CHAVE, "omie", p] as const;
const consultarOmie = (p: PeriodoRepresentantes) =>
  faturamentoOmieRepresentantesComerciais({ data: p });
const OMIE_FRESCO = 5 * 60_000;
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const TABELA =
  "overflow-x-auto rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]";
const AVISO_ATENCAO = "rounded-xl border border-accent-foreground/20 bg-accent/60 px-4 py-3";
const VAZIO =
  "grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center";

type Base = {
  representantes: RepresentanteComercial[];
  territorios: TerritorioRepresentante[];
  clientes: ClienteRepresentante[];
  unidades: UnidadeCarteiraRep[];
};

export function MimoRepresentantesComerciaisPage() {
  const base = useQuery({
    queryKey: CHAVE,
    queryFn: () => carregarRepresentantesComerciais() as Promise<Base>,
  });
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <MimoCabecalho
        faixa="Comercial"
        titulo="Representantes comerciais"
        icon={BadgePercent}
        descricao="Desempenho por representante: faturamento (notas fiscais do Omie), clientes da carteira e comissão. Cada cliente segue o representante principal da sua UF, salvo atribuição manual."
      />
      {base.isPending ? (
        <MimoCarregando />
      ) : base.isError ? (
        <div role="alert" className={cn(mimoCartao, "space-y-3 text-sm")}>
          <p className="text-destructive">{base.error.message}</p>
          <Button variant="outline" onClick={() => base.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : (
        <Tabs defaultValue="desempenho">
          <TabsList className="h-auto max-w-full flex-wrap justify-start">
            <TabsTrigger value="desempenho">Desempenho</TabsTrigger>
            <TabsTrigger value="comissoes">Clientes e comissões</TabsTrigger>
            <TabsTrigger value="cadastro">Representantes</TabsTrigger>
            <TabsTrigger value="clientes">Clientes</TabsTrigger>
            <TabsTrigger value="importar">Importar planilha</TabsTrigger>
          </TabsList>
          <TabsContent value="desempenho" className="mt-4">
            <DesempenhoTab />
          </TabsContent>
          <TabsContent value="comissoes" className="mt-4">
            <ClientesComissoes base={base.data} />
          </TabsContent>
          <TabsContent value="cadastro" className="mt-4">
            <Cadastro base={base.data} />
          </TabsContent>
          <TabsContent value="clientes" className="mt-4">
            <Clientes base={base.data} />
          </TabsContent>
          <TabsContent value="importar" className="mt-4">
            <Importar />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ desempenho

type Fonte = "omie" | "pedidos";

/** Dados comuns às duas fontes, para uma única tabela. `quantidade` = notas ou pedidos. */
type Vista = {
  linhas: LinhaDesempenho[];
  sem: { clientes: number; clientesFaturados: number; quantidade: number; faturamento: number };
  total: { clientes: number; quantidade: number; faturamento: number; comissao: number };
  motivos: string[];
};

function vistaOmie(r: ResultadoFaturamentoOmie): Vista {
  const s = r.semRepresentante;
  return {
    linhas: r.linhas,
    sem: {
      clientes: s.clientes,
      clientesFaturados: s.clientesFaturados,
      quantidade: s.notas,
      faturamento: s.faturamento,
    },
    total: {
      clientes: r.total.clientes,
      quantidade: r.total.notas,
      faturamento: r.total.faturamento,
      comissao: r.total.comissao,
    },
    motivos: [
      ...Object.entries(s.motivosClientes).map(
        ([k, n]) =>
          `${ROTULO_MOTIVO[k as keyof typeof ROTULO_MOTIVO]}: ${n} cliente(s) da carteira`,
      ),
      ...Object.entries(s.motivosNotas).map(
        ([k, m]) =>
          `${ROTULO_MOTIVO_NOTA[k as keyof typeof ROTULO_MOTIVO_NOTA]}: ${m.notas} nota(s), ${centavosParaReais(m.faturamento)}`,
      ),
    ],
  };
}

function vistaPedidos(d: Desempenho): Vista {
  const s = d.semRepresentante;
  return {
    linhas: d.linhas,
    sem: {
      clientes: s.clientes,
      clientesFaturados: s.clientesFaturados,
      quantidade: s.pedidos,
      faturamento: s.faturamento,
    },
    total: {
      clientes: d.total.clientes,
      quantidade: d.total.pedidos,
      faturamento: d.total.faturamento,
      comissao: d.total.comissao,
    },
    motivos: [
      ...Object.entries(s.motivosClientes).map(
        ([k, n]) => `${ROTULO_MOTIVO[k as keyof typeof ROTULO_MOTIVO]}: ${n} cliente(s)`,
      ),
      ...Object.entries(s.motivosPedidos).map(
        ([k, m]) =>
          `${ROTULO_MOTIVO[k as keyof typeof ROTULO_MOTIVO]}: ${m.pedidos} pedido(s), ${centavosParaReais(m.faturamento)}`,
      ),
    ],
  };
}

function baixarCsv(conteudo: string, nome: string) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  URL.revokeObjectURL(url);
}

function DesempenhoTab() {
  const [rascunho, setRascunho] = useState<PeriodoRepresentantes>(() => periodoPadrao());
  const [periodo, setPeriodo] = useState<PeriodoRepresentantes>(rascunho);
  const [fonte, setFonte] = useState<Fonte>("omie");
  const valido = periodoRepresentantesSchema.safeParse(rascunho);
  // Omie: consulta pesada e com limite de consumo; só reconsulta ao clicar em "Consultar".
  const omie = useQuery({
    queryKey: chaveOmie(periodo),
    queryFn: () => consultarOmie(periodo),
    enabled: fonte === "omie",
    staleTime: OMIE_FRESCO,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const pedidos = useQuery({
    queryKey: [...CHAVE, "desempenho", periodo],
    queryFn: () => desempenhoRepresentantesComerciais({ data: periodo }),
    enabled: fonte === "pedidos",
  });
  const q = fonte === "omie" ? omie : pedidos;
  const resultadoOmie = omie.data?.disponivel ? omie.data.resultado : null;
  const vista: Vista | null =
    fonte === "omie"
      ? resultadoOmie
        ? vistaOmie(resultadoOmie)
        : null
      : pedidos.data
        ? vistaPedidos(pedidos.data)
        : null;
  function consultar() {
    if (!valido.success) return;
    // Mesmo período: força nova leitura (ex.: o Omie limitou a tentativa anterior).
    if (valido.data.de === periodo.de && valido.data.ate === periodo.ate) void q.refetch();
    else setPeriodo(valido.data);
  }
  function exportar() {
    if (fonte === "omie" && resultadoOmie)
      baixarCsv(
        csvDesempenhoOmie(resultadoOmie),
        `representantes-omie-${resultadoOmie.periodo.de}-${resultadoOmie.periodo.ate}.csv`,
      );
    else if (fonte === "pedidos" && pedidos.data)
      baixarCsv(
        csvDesempenho(pedidos.data, pedidos.data.periodo),
        `representantes-pedidos-${pedidos.data.periodo.de}-${pedidos.data.periodo.ate}.csv`,
      );
  }
  const rotuloQtd = fonte === "omie" ? "Notas fiscais" : "Pedidos faturados";
  return (
    <section aria-label="Desempenho por representante" className="space-y-4">
      <div className={cn(mimoCartao, "flex flex-wrap items-end gap-3")}>
        <div role="group" aria-label="Fonte do faturamento" className="flex flex-wrap gap-1">
          <Button
            variant={fonte === "omie" ? "default" : "outline"}
            aria-pressed={fonte === "omie"}
            onClick={() => setFonte("omie")}
          >
            Omie (notas fiscais)
          </Button>
          <Button
            variant={fonte === "pedidos" ? "default" : "outline"}
            aria-pressed={fonte === "pedidos"}
            onClick={() => setFonte("pedidos")}
          >
            Pedidos do painel
          </Button>
        </div>
        <label className="text-sm">
          De
          <Input
            type="date"
            aria-label="Data inicial"
            value={rascunho.de}
            onChange={(e) => setRascunho((p) => ({ ...p, de: e.target.value }))}
          />
        </label>
        <label className="text-sm">
          Até
          <Input
            type="date"
            aria-label="Data final"
            value={rascunho.ate}
            onChange={(e) => setRascunho((p) => ({ ...p, ate: e.target.value }))}
          />
        </label>
        <Button disabled={!valido.success || q.isFetching} onClick={consultar}>
          Consultar
        </Button>
        <Button variant="outline" disabled={!vista || q.isFetching} onClick={exportar}>
          Exportar CSV
        </Button>
        {!valido.success && (
          <MimoAviso tom="erro" role="alert" className="basis-full">
            {valido.error.issues[0]?.message}
          </MimoAviso>
        )}
      </div>
      <MimoRecolhivel titulo="Como o faturamento e a comissão são calculados">
        <p className="text-muted-foreground">
          {fonte === "omie"
            ? "Faturamento = valor total (vNF) das NF-e de saída de finalidade normal emitidas no período no Omie; canceladas, denegadas, inutilizadas, devoluções, complementares e de ajuste ficam fora. Devoluções recebidas não são abatidas. Cliente do Omie: CNPJ/CPF de unidade com atribuição manual; senão, principal ativo da UF do cadastro do cliente no Omie."
            : "Faturamento = pedidos do painel faturados, enviados ou entregues com data de faturamento no período, vinculados à carteira pela negociação. Valores atuais dos pedidos, não recebimentos."}{" "}
          Comissão = faturamento do período × % fixo do representante.
        </p>
      </MimoRecolhivel>
      {q.isError ? (
        <MimoAviso tom="erro" role="alert">
          {q.error.message}
        </MimoAviso>
      ) : fonte === "omie" && omie.data && !omie.data.disponivel ? (
        <div role="alert" className={AVISO_ATENCAO}>
          <p className="font-medium">Faturamento do Omie indisponível</p>
          <p className="mt-1 text-sm text-muted-foreground">{omie.data.mensagem}</p>
        </div>
      ) : !vista ? (
        <MimoAviso>
          {fonte === "omie"
            ? "Consultando notas fiscais no Omie… pode levar alguns segundos."
            : "Calculando desempenho…"}
        </MimoAviso>
      ) : (
        <>
          {fonte === "omie" && resultadoOmie && <ResumoOmie r={resultadoOmie} />}
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MimoIndicador
              rotulo="Faturamento"
              valor={centavosParaReais(vista.total.faturamento)}
            />
            <MimoIndicador rotulo="Comissões" valor={centavosParaReais(vista.total.comissao)} />
            <MimoIndicador rotulo={rotuloQtd} valor={vista.total.quantidade} />
            <MimoIndicador rotulo="Clientes na carteira" valor={vista.total.clientes} />
          </dl>
          <div className={TABELA}>
            <table aria-label="Desempenho por representante" className="w-full text-left text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  {[
                    "Representante",
                    "UFs",
                    "Comissão %",
                    "Clientes",
                    fonte === "omie" ? "Clientes Omie faturados" : "Clientes faturados",
                    fonte === "omie" ? "Notas" : "Pedidos",
                    "Faturamento",
                    "Comissão",
                  ].map((l) => (
                    <th key={l} className="whitespace-nowrap p-3 font-medium">
                      {l}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {vista.linhas.map((l) => (
                  <tr key={l.representanteId} className="border-t border-border">
                    <td className="p-3">
                      <p className="font-medium">{l.nome}</p>
                      {!l.ativo && <MimoSelo className="mt-1">Inativo</MimoSelo>}
                    </td>
                    <td className="p-3">
                      {l.ufsPrincipais.join(", ") || "—"}
                      {l.ufsSecundarias.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          Secundário: {l.ufsSecundarias.join(", ")}
                        </p>
                      )}
                    </td>
                    <td className="p-3">{formatarBps(l.comissaoBps)}</td>
                    <td className="p-3">
                      {l.clientes}
                      {l.clientesManuais > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {" "}
                          ({l.clientesManuais} manual)
                        </span>
                      )}
                    </td>
                    <td className="p-3 tabular-nums">{l.clientesFaturados}</td>
                    <td className="p-3 tabular-nums">{l.pedidos}</td>
                    <td className="whitespace-nowrap p-3 tabular-nums">
                      {centavosParaReais(l.faturamento)}
                    </td>
                    <td className="whitespace-nowrap p-3 tabular-nums">
                      {centavosParaReais(l.comissao)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-border bg-muted/30">
                  <td className="p-3 font-medium">Sem representante</td>
                  <td className="p-3">—</td>
                  <td className="p-3">—</td>
                  <td className="p-3 tabular-nums">{vista.sem.clientes}</td>
                  <td className="p-3 tabular-nums">{vista.sem.clientesFaturados}</td>
                  <td className="p-3 tabular-nums">{vista.sem.quantidade}</td>
                  <td className="whitespace-nowrap p-3 tabular-nums">
                    {centavosParaReais(vista.sem.faturamento)}
                  </td>
                  <td className="p-3">—</td>
                </tr>
              </tbody>
            </table>
            {!vista.linhas.length && (
              <p className="p-6 text-center text-sm text-muted-foreground">
                Nenhum representante cadastrado. Use “Importar planilha” ou “Representantes”.
              </p>
            )}
          </div>
          {fonte === "omie" && resultadoOmie && <ClientesFaturados r={resultadoOmie} />}
          <MimoRecolhivel titulo="Por que há “Sem representante”?">
            <ul className="space-y-1 text-muted-foreground">
              {vista.motivos.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </MimoRecolhivel>
        </>
      )}
    </section>
  );
}

function ResumoOmie({ r }: { r: ResultadoFaturamentoOmie }) {
  const excluidas = MOTIVOS_EXCLUSAO.filter((m) => r.excluidas[m].quantidade > 0);
  return (
    <div className="space-y-2">
      {r.avisos.length > 0 && (
        <ul role="alert" className={cn(AVISO_ATENCAO, "space-y-1 text-sm")}>
          {r.avisos.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Omie: {r.notasLidas} nota(s) de saída lida(s), {r.notasConsideradas} no faturamento
        {excluidas.length > 0 &&
          `; fora do faturamento: ${excluidas
            .map(
              (m) =>
                `${ROTULO_EXCLUSAO[m]} ${r.excluidas[m].quantidade} (${centavosParaReais(r.excluidas[m].valor)})`,
            )
            .join("; ")}`}
        . Consultado em {new Date(r.geradoEm).toLocaleString("pt-BR")}.
      </p>
    </div>
  );
}

const SEM_REP = "__sem__";

/** Faturamento x Cliente: cada cliente faturado no Omie com o representante a que ficou amarrado. */
function ClientesFaturados({ r }: { r: ResultadoFaturamentoOmie }) {
  const [rep, setRep] = useState("");
  const [busca, setBusca] = useState("");
  const [limite, setLimite] = useState(50);
  const opcoes = useMemo(() => {
    const vistos = new Map<string, string>();
    for (const c of r.clientes) vistos.set(c.representanteId ?? SEM_REP, c.representante);
    return [...vistos];
  }, [r.clientes]);
  const filtrados = useMemo(() => {
    const termo = norm(busca.trim());
    const digitos = busca.replace(/\D/g, "");
    return r.clientes.filter(
      (c) =>
        (!rep || (c.representanteId ?? SEM_REP) === rep) &&
        (!termo ||
          norm(c.razao).includes(termo) ||
          (digitos.length > 0 && c.documento.includes(digitos)) ||
          c.numeros.some((n) => n.includes(busca.trim()))),
    );
  }, [r.clientes, rep, busca]);
  const total = filtrados.reduce(
    (t, c) => ({
      notas: t.notas + c.notas,
      faturamento: t.faturamento + c.faturamento,
      comissao: t.comissao + c.comissao,
    }),
    { notas: 0, faturamento: 0, comissao: 0 },
  );
  if (!r.clientes.length) return null;
  return (
    <section aria-label="Faturamento por cliente" className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h3 className="font-display text-lg font-semibold">Faturamento x Cliente</h3>
          <p className="text-sm text-muted-foreground">
            Cada cliente faturado no período e o representante a que ele está amarrado. Use para
            conferir com a equipe antes de fechar a comissão.
          </p>
        </div>
        <label className="text-sm">
          Representante
          <select
            aria-label="Filtrar por representante"
            className={cn(mimoCampo, "block")}
            value={rep}
            onChange={(e) => {
              setRep(e.target.value);
              setLimite(50);
            }}
          >
            <option value="">Todos</option>
            {opcoes.map(([id, nome]) => (
              <option key={id} value={id}>
                {nome}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          Buscar
          <Input
            aria-label="Buscar cliente, CNPJ ou nota"
            placeholder="Cliente, CNPJ ou nº da nota"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setLimite(50);
            }}
          />
        </label>
        <Button
          variant="outline"
          onClick={() =>
            baixarCsv(
              csvClientesOmie({ ...r, clientes: filtrados }),
              `faturamento-por-cliente-${r.periodo.de}-${r.periodo.ate}.csv`,
            )
          }
        >
          Exportar clientes (CSV)
        </Button>
      </div>
      <div className={TABELA}>
        <table aria-label="Faturamento por cliente" className="w-full text-left text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              {["Cliente", "UF", "Representante", "Notas", "Faturamento", "Comissão"].map((l) => (
                <th key={l} className="whitespace-nowrap p-3 font-medium">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtrados.slice(0, limite).map((c) => (
              <tr
                key={`${c.representanteId}|${c.cliente}|${c.regra}`}
                className="border-t border-border align-top"
              >
                <td className="p-3">
                  <p className="font-medium">{c.razao || `Cliente ${c.cliente}`}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatarDocumentoOmie(c.documento) || "Sem CNPJ/CPF na nota"}
                  </p>
                </td>
                <td className="p-3">{c.uf ?? "—"}</td>
                <td className="p-3">
                  <p className={c.representanteId ? "" : "text-muted-foreground"}>
                    {c.representante}
                  </p>
                  <p className="text-xs text-muted-foreground">{ROTULO_REGRA_CLIENTE[c.regra]}</p>
                </td>
                <td className="p-3">
                  <p className="tabular-nums">{c.notas}</p>
                  <p className="max-w-56 text-xs text-muted-foreground">{c.numeros.join(", ")}</p>
                </td>
                <td className="whitespace-nowrap p-3 tabular-nums">
                  {centavosParaReais(c.faturamento)}
                </td>
                <td className="whitespace-nowrap p-3 tabular-nums">
                  {c.comissaoBps === null ? "—" : centavosParaReais(c.comissao)}
                </td>
              </tr>
            ))}
            <tr className="border-t border-border bg-muted/30 font-medium">
              <td className="p-3" colSpan={3}>
                {filtrados.length} cliente(s){rep || busca ? " no filtro" : ""}
              </td>
              <td className="p-3 tabular-nums">{total.notas}</td>
              <td className="whitespace-nowrap p-3 tabular-nums">
                {centavosParaReais(total.faturamento)}
              </td>
              <td className="whitespace-nowrap p-3 tabular-nums">
                {centavosParaReais(total.comissao)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {filtrados.length > limite && (
        <Button variant="outline" onClick={() => setLimite((n) => n + 100)}>
          Mostrar mais ({filtrados.length - limite} restantes)
        </Button>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ clientes e comissões

const POR_PAGINA = 25;
const dataBr = (iso: string) => iso.split("-").reverse().join("/");

/**
 * Cliente × representante × comissão numa tabela só: toda a carteira (com o representante
 * atribuído e o % de comissão) mais os clientes faturados no Omie, casados por CNPJ/CPF.
 */
function ClientesComissoes({ base }: { base: Base }) {
  const qc = useQueryClient();
  const [rascunho, setRascunho] = useState<PeriodoRepresentantes>(() => periodoPadrao());
  const [periodo, setPeriodo] = useState<PeriodoRepresentantes>(rascunho);
  const [alterado, setAlterado] = useState(false);
  const [rep, setRep] = useState("");
  const [busca, setBusca] = useState("");
  const [soFaturados, setSoFaturados] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [editar, setEditar] = useState<UnidadeCarteiraRep | null>(null);
  const valido = periodoRepresentantesSchema.safeParse(rascunho);
  // Só observa o cache (inclusive o resultado que o Desempenho já trouxe para o mesmo período):
  // o Omie é chamado apenas em "Consultar", porque bloqueia consultas repetidas por minutos.
  const omie = useQuery({
    queryKey: chaveOmie(periodo),
    queryFn: () => consultarOmie(periodo),
    enabled: false,
    staleTime: OMIE_FRESCO,
    retry: false,
  });
  const resultado = omie.data?.disponivel ? omie.data.resultado : null;
  const linhas = useMemo(
    () =>
      montarClientesComissao({
        representantes: base.representantes,
        territorios: base.territorios,
        clientes: base.clientes,
        unidades: base.unidades,
        omie: resultado?.clientes ?? null,
      }),
    [base, resultado],
  );
  const filtradas = useMemo(
    () => filtrarClientesComissao(linhas, { representante: rep, busca, soFaturados }),
    [linhas, rep, busca, soFaturados],
  );
  const total = totaisClientesComissao(filtradas);
  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA));
  const atual = Math.min(pagina, paginas);
  const representantes = useMemo(
    () => [...base.representantes].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [base.representantes],
  );
  const filtrando = Boolean(rep || busca.trim() || soFaturados);

  async function consultar() {
    if (!valido.success) return;
    const p = valido.data;
    setPeriodo(p);
    setAlterado(false);
    try {
      // Resultado recente do mesmo período é reaproveitado; após alterar um cliente, reconsulta.
      await qc.fetchQuery({
        queryKey: chaveOmie(p),
        queryFn: () => consultarOmie(p),
        staleTime: OMIE_FRESCO,
        retry: false,
      });
    } catch {
      // O erro aparece pelo estado da consulta.
    }
  }
  function filtrar(f: () => void) {
    f();
    setPagina(1);
  }

  return (
    <section aria-label="Clientes, representantes e comissões" className="space-y-4">
      <div className={cn(mimoCartao, "flex flex-wrap items-end gap-3")}>
        <label className="text-sm">
          De
          <Input
            type="date"
            aria-label="Data inicial do faturamento"
            value={rascunho.de}
            onChange={(e) => setRascunho((p) => ({ ...p, de: e.target.value }))}
          />
        </label>
        <label className="text-sm">
          Até
          <Input
            type="date"
            aria-label="Data final do faturamento"
            value={rascunho.ate}
            onChange={(e) => setRascunho((p) => ({ ...p, ate: e.target.value }))}
          />
        </label>
        <Button disabled={!valido.success || omie.isFetching} onClick={consultar}>
          Consultar faturamento
        </Button>
        <Button
          variant="outline"
          disabled={!filtradas.length}
          onClick={() =>
            baixarCsv(
              csvClientesComissao(filtradas, resultado?.periodo ?? null),
              resultado
                ? `clientes-comissoes-${resultado.periodo.de}-${resultado.periodo.ate}.csv`
                : "clientes-comissoes-carteira.csv",
            )
          }
        >
          Exportar CSV
        </Button>
        {!valido.success && (
          <MimoAviso tom="erro" role="alert" className="basis-full">
            {valido.error.issues[0]?.message}
          </MimoAviso>
        )}
      </div>
      <MimoRecolhivel titulo="Como cliente, representante e comissão são amarrados">
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>
            Representante da unidade da carteira: atribuição manual; senão, o principal ativo da UF.
          </li>
          <li>
            Faturamento: NF-e de saída do Omie no período (mesma regra do Desempenho), ligadas à
            unidade pelo CNPJ/CPF. Para cliente faturado, vale o representante a que o Omie amarrou
            a nota.
          </li>
          <li>
            Cliente faturado no Omie que não está na carteira segue a UF do cadastro no Omie; para
            amarrar manualmente, ele precisa estar na carteira.
          </li>
          <li>
            Comissão do cliente = faturamento × % do representante, arredondada por cliente. O total
            oficial por representante (calculado uma vez sobre o total) está no Desempenho e pode
            diferir em centavos.
          </li>
        </ul>
      </MimoRecolhivel>
      {omie.isFetching ? (
        <MimoAviso role="status">
          Consultando notas fiscais no Omie… pode levar alguns segundos.
        </MimoAviso>
      ) : omie.isError ? (
        <MimoAviso tom="erro" role="alert">
          {omie.error.message}
        </MimoAviso>
      ) : omie.data && !omie.data.disponivel ? (
        <div role="alert" className={AVISO_ATENCAO}>
          <p className="font-medium">Faturamento do Omie indisponível</p>
          <p className="mt-1 text-sm text-muted-foreground">{omie.data.mensagem}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            A carteira abaixo continua com representante e % de comissão.
          </p>
        </div>
      ) : !resultado ? (
        <MimoAviso>
          Faturamento ainda não consultado. A tabela já mostra a carteira com representante e % de
          comissão; clique em “Consultar faturamento” para trazer as notas do período no Omie.
        </MimoAviso>
      ) : null}
      {resultado && !omie.isFetching && (
        <>
          <p className="text-sm font-medium">
            Faturamento de {dataBr(resultado.periodo.de)} a {dataBr(resultado.periodo.ate)}
          </p>
          <ResumoOmie r={resultado} />
        </>
      )}
      {alterado && resultado && (
        <p role="status" className={cn(AVISO_ATENCAO, "text-sm")}>
          Representante alterado. Faturamento e comissão da tabela foram calculados antes da
          mudança; clique em “Consultar faturamento” para recalcular (o Omie pode pedir alguns
          minutos entre consultas).
        </p>
      )}
      <div className={cn(mimoCartao, "flex flex-wrap items-end gap-3")}>
        <label className="text-sm">
          Representante
          <select
            aria-label="Filtrar por representante"
            className={cn(mimoCampo, "block")}
            value={rep}
            onChange={(e) => filtrar(() => setRep(e.target.value))}
          >
            <option value="">Todos</option>
            {representantes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.nome}
                {r.ativo ? "" : " (inativo)"}
              </option>
            ))}
            <option value={SEM_REPRESENTANTE}>Sem representante</option>
          </select>
        </label>
        <label className="text-sm">
          Buscar
          <Input
            aria-label="Buscar cliente, CNPJ ou cidade"
            placeholder="Cliente, CNPJ ou cidade"
            value={busca}
            onChange={(e) => filtrar(() => setBusca(e.target.value))}
          />
        </label>
        <label className="flex items-center gap-2 self-center text-sm">
          <input
            type="checkbox"
            checked={soFaturados}
            disabled={!resultado}
            onChange={(e) => filtrar(() => setSoFaturados(e.target.checked))}
          />
          Só faturados no período
        </label>
        <p className="ml-auto self-center text-sm tabular-nums text-muted-foreground">
          {filtradas.length} cliente(s)
        </p>
      </div>
      <div className={TABELA}>
        <table
          aria-label="Clientes, representantes e comissões"
          className="w-full text-left text-sm"
        >
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              {[
                "Cliente",
                "Cidade / UF",
                "Representante",
                "Comissão %",
                "Faturamento",
                "Comissão",
                "",
              ].map((l, i) => (
                <th key={i} className="whitespace-nowrap p-3 font-medium">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtradas.slice((atual - 1) * POR_PAGINA, atual * POR_PAGINA).map((l) => (
              <tr key={l.chave} className="border-t border-border align-top">
                <td className="p-3">
                  <p className="font-medium">{l.nome}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatarDocumentoOmie(l.documento) || "Sem CNPJ/CPF"}
                  </p>
                  {!l.unidade && <MimoSelo className="mt-1">Fora da carteira</MimoSelo>}
                </td>
                <td className="p-3">{[l.cidade, l.uf].filter(Boolean).join(" / ") || "—"}</td>
                <td className="p-3">
                  {l.representanteId === null ? (
                    <>
                      <MimoSelo tom="atencao" className="whitespace-nowrap">
                        Sem representante
                      </MimoSelo>
                      {l.motivo && <p className="mt-1 text-xs text-muted-foreground">{l.motivo}</p>}
                    </>
                  ) : (
                    <p>
                      {l.representante}
                      <span className="ml-1 text-xs text-muted-foreground">
                        ({l.origem === "manual" ? "manual" : "pela UF"})
                      </span>
                    </p>
                  )}
                  {l.unidade && l.observacao && (
                    <p className="mt-1 max-w-64 text-xs text-muted-foreground">{l.observacao}</p>
                  )}
                </td>
                <td className="p-3 tabular-nums">
                  {l.comissaoBps === null ? "—" : formatarBps(l.comissaoBps)}
                </td>
                <td className="whitespace-nowrap p-3 tabular-nums">
                  {l.faturamento === null ? "—" : centavosParaReais(l.faturamento)}
                  {l.notas > 0 && (
                    <p className="text-xs text-muted-foreground">{l.notas} nota(s)</p>
                  )}
                </td>
                <td className="whitespace-nowrap p-3 tabular-nums">
                  {l.comissao === null || l.comissaoBps === null
                    ? "—"
                    : centavosParaReais(l.comissao)}
                </td>
                <td className="p-3">
                  {l.unidade ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="whitespace-nowrap"
                      onClick={() => setEditar(l.unidade)}
                    >
                      Alterar representante
                    </Button>
                  ) : (
                    <p className="max-w-56 text-xs text-muted-foreground">{l.observacao}</p>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-border bg-muted/30 font-medium">
              <td className="p-3" colSpan={4}>
                Total {filtrando ? "do filtro" : ""}: {total.clientes} cliente(s)
                {resultado ? `, ${total.faturados} faturado(s)` : ""}
              </td>
              <td className="whitespace-nowrap p-3 tabular-nums">
                {resultado ? centavosParaReais(total.faturamento) : "—"}
              </td>
              <td className="whitespace-nowrap p-3 tabular-nums">
                {resultado ? centavosParaReais(total.comissao) : "—"}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
        {!filtradas.length && (
          <p className="p-6 text-center text-sm text-muted-foreground">
            Nenhum cliente encontrado.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
        <Button variant="outline" disabled={atual <= 1} onClick={() => setPagina(atual - 1)}>
          Anterior
        </Button>
        <span className="tabular-nums">
          Página {atual} de {paginas}
        </span>
        <Button variant="outline" disabled={atual >= paginas} onClick={() => setPagina(atual + 1)}>
          Próxima
        </Button>
      </div>
      {editar && (
        <AtribuirCliente
          unidade={editar}
          atual={base.clientes.find((c) => c.unidade_id === editar.id) ?? null}
          representantes={base.representantes.filter((r) => r.ativo)}
          fechar={() => setEditar(null)}
          aoSalvar={() => setAlterado(true)}
        />
      )}
    </section>
  );
}

// ------------------------------------------------------------------ cadastro

type Form = {
  id: string | null;
  versao: number | null;
  nome: string;
  ativo: boolean;
  comissao: string;
  telefone: string;
  email: string;
  observacoes: string;
  ufs: Record<string, "" | "principal" | "secundario">;
};

function Cadastro({ base }: { base: Base }) {
  const [form, setForm] = useState<Form | null>(null);
  const [historico, setHistorico] = useState<RepresentanteComercial | null>(null);
  function abrir(r?: RepresentanteComercial) {
    const ufs: Form["ufs"] = {};
    if (r)
      for (const t of base.territorios)
        if (t.representante_id === r.id) ufs[t.uf] = t.principal ? "principal" : "secundario";
    setForm({
      id: r?.id ?? null,
      versao: r?.versao ?? null,
      nome: r?.nome ?? "",
      ativo: r?.ativo ?? true,
      comissao: r ? formatarBps(r.comissao_bps).replace("%", "") : "",
      telefone: r?.telefone ?? "",
      email: r?.email ?? "",
      observacoes: r?.observacoes ?? "",
      ufs,
    });
  }
  return (
    <section aria-label="Cadastro de representantes" className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => abrir()}>Novo representante</Button>
      </div>
      {base.representantes.length ? (
        <div className={TABELA}>
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                {[
                  "Nome",
                  "Situação",
                  "Comissão",
                  "UFs principais",
                  "UFs secundárias",
                  "Contato",
                  "",
                ].map((l, i) => (
                  <th key={i} className="whitespace-nowrap p-3 font-medium">
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {base.representantes.map((r) => {
                const ts = base.territorios.filter((t) => t.representante_id === r.id);
                return (
                  <tr key={r.id} className="border-t border-border">
                    <td className="p-3 font-medium">{r.nome}</td>
                    <td className="p-3">
                      <MimoSelo tom={r.ativo ? "ativo" : "neutro"}>
                        {r.ativo ? "Ativo" : "Inativo"}
                      </MimoSelo>
                    </td>
                    <td className="p-3 tabular-nums">{formatarBps(r.comissao_bps)}</td>
                    <td className="p-3">
                      {ts
                        .filter((t) => t.principal)
                        .map((t) => t.uf)
                        .join(", ") || "—"}
                    </td>
                    <td className="p-3">
                      {ts
                        .filter((t) => !t.principal)
                        .map((t) => t.uf)
                        .join(", ") || "—"}
                    </td>
                    <td className="p-3 text-xs">
                      {[r.telefone, r.email].filter(Boolean).join(" · ")}
                    </td>
                    <td className="space-x-2 whitespace-nowrap p-3">
                      <Button variant="outline" size="sm" onClick={() => abrir(r)}>
                        Editar
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setHistorico(r)}>
                        Histórico
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={VAZIO}>
          <div className="max-w-md">
            <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
              <BadgePercent aria-hidden="true" className="size-6" />
            </div>
            <p className="text-sm text-muted-foreground">Nenhum representante cadastrado.</p>
          </div>
        </div>
      )}
      {form && <FormRepresentante inicial={form} fechar={() => setForm(null)} />}
      {historico && (
        <Historico
          titulo={historico.nome}
          entidade="representante"
          referencia={historico.id}
          fechar={() => setHistorico(null)}
        />
      )}
    </section>
  );
}

function FormRepresentante({ inicial, fechar }: { inicial: Form; fechar: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState(inicial);
  const bps = comissaoParaBps(f.comissao, "percentual");
  const salvar = useMutation({
    mutationFn: () =>
      salvarRepresentanteComercial({
        data: {
          id: f.id,
          versao: f.versao,
          nome: f.nome,
          ativo: f.ativo,
          comissao_bps: bps!,
          telefone: f.telefone,
          email: f.email.trim(),
          observacoes: f.observacoes,
          territorios: Object.entries(f.ufs)
            .filter(([, v]) => v)
            .map(([uf, v]) => ({ uf, principal: v === "principal" })),
        },
      }),
    onSuccess: async () => {
      toast.success("Representante salvo.");
      await qc.invalidateQueries({ queryKey: CHAVE });
      fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && fechar()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{f.id ? "Editar representante" : "Novo representante"}</DialogTitle>
          <DialogDescription>
            Pessoa externa, sem acesso ao painel. A comissão é um percentual fixo sobre o
            faturamento.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (bps === null) return toast.error("Comissão inválida. Ex.: 3,5");
            salvar.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              Nome
              <Input
                required
                value={f.nome}
                onChange={(e) => setF({ ...f, nome: e.target.value })}
              />
            </label>
            <label className="text-sm">
              Comissão (%)
              <Input
                required
                inputMode="decimal"
                placeholder="3,5"
                value={f.comissao}
                aria-invalid={f.comissao !== "" && bps === null}
                onChange={(e) => setF({ ...f, comissao: e.target.value })}
              />
            </label>
            <label className="text-sm">
              Telefone (opcional)
              <Input
                value={f.telefone}
                onChange={(e) => setF({ ...f, telefone: e.target.value })}
              />
            </label>
            <label className="text-sm">
              E-mail (opcional)
              <Input
                type="email"
                value={f.email}
                onChange={(e) => setF({ ...f, email: e.target.value })}
              />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.ativo}
              onChange={(e) => setF({ ...f, ativo: e.target.checked })}
            />
            Ativo (inativos não recebem clientes pela UF)
          </label>
          <fieldset>
            <legend className="text-sm font-medium">Território (UF)</legend>
            <p className="text-xs text-muted-foreground">
              O principal recebe automaticamente os clientes da UF; o secundário só por atribuição
              manual.
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {UFS_BR.map((uf) => (
                <label key={uf} className="text-xs">
                  {uf}
                  <select
                    aria-label={`Território ${uf}`}
                    className={cn(mimoCampo, "mt-1 px-1.5 text-xs")}
                    value={f.ufs[uf] ?? ""}
                    onChange={(e) =>
                      setF({ ...f, ufs: { ...f.ufs, [uf]: e.target.value as Form["ufs"][string] } })
                    }
                  >
                    <option value="">—</option>
                    <option value="principal">Principal</option>
                    <option value="secundario">Secundário</option>
                  </select>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm">
            Observações
            <Textarea
              maxLength={2000}
              value={f.observacoes}
              onChange={(e) => setF({ ...f, observacoes: e.target.value })}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={fechar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvar.isPending}>
              Salvar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Historico(props: {
  titulo: string;
  entidade: "representante" | "cliente";
  referencia: string;
  fechar: () => void;
}) {
  const q = useQuery({
    queryKey: [...CHAVE, "historico", props.entidade, props.referencia],
    queryFn: () =>
      historicoRepresentantesComerciais({
        data: { entidade: props.entidade, referencia: props.referencia },
      }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && props.fechar()}>
      <DialogContent className="max-h-[80dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Histórico · {props.titulo}</DialogTitle>
          <DialogDescription>Registro permanente das alterações.</DialogDescription>
        </DialogHeader>
        {q.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Carregando…
          </p>
        ) : q.isError ? (
          <MimoAviso tom="erro" role="alert">
            {q.error.message}
          </MimoAviso>
        ) : (
          <ul className="space-y-2 text-sm">
            {q.data.map((h) => (
              <li key={h.id} className="rounded-xl bg-muted/60 px-3 py-2">
                <p className="font-medium">{h.acao.replace(/_/g, " ")}</p>
                <p className="text-xs text-muted-foreground">
                  {new Date(h.created_at).toLocaleString("pt-BR")}
                </p>
              </li>
            ))}
            {!q.data.length && (
              <li className="text-muted-foreground">Sem alterações registradas.</li>
            )}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ clientes

function Clientes({ base }: { base: Base }) {
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<"" | "sem" | "manual">("");
  const [pagina, setPagina] = useState(1);
  const [editar, setEditar] = useState<UnidadeCarteiraRep | null>(null);
  const nomes = useMemo(
    () => new Map(base.representantes.map((r) => [r.id, r])),
    [base.representantes],
  );
  const linhas = useMemo(() => {
    const principais = principaisPorUf(base.representantes, base.territorios);
    const manuais = mapaManuais(base.clientes);
    return base.unidades
      .map((u) => ({ u, a: atribuirUnidade(u, principais, manuais) }))
      .sort((x, y) => x.u.nome.localeCompare(y.u.nome, "pt-BR"));
  }, [base]);
  const filtradas = linhas.filter(
    ({ u, a }) =>
      (!busca || norm(`${u.nome} ${u.cidade} ${u.uf}`).includes(norm(busca))) &&
      (filtro !== "sem" || !a.representanteId) &&
      (filtro !== "manual" || a.origem === "manual"),
  );
  const paginas = Math.max(1, Math.ceil(filtradas.length / 25));
  const atual = Math.min(pagina, paginas);
  return (
    <section aria-label="Clientes por representante" className="space-y-4">
      <div className={cn(mimoCartao, "flex flex-wrap gap-3")}>
        <Input
          className="max-w-sm"
          aria-label="Buscar clientes"
          placeholder="Unidade, cidade ou UF"
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setPagina(1);
          }}
        />
        <select
          aria-label="Filtro de atribuição"
          className={cn(mimoCampo, "w-auto max-w-full")}
          value={filtro}
          onChange={(e) => {
            setFiltro(e.target.value as typeof filtro);
            setPagina(1);
          }}
        >
          <option value="">Todos os clientes</option>
          <option value="sem">Sem representante</option>
          <option value="manual">Atribuição manual</option>
        </select>
        <p className="self-center text-sm tabular-nums text-muted-foreground">
          {filtradas.length} clientes
        </p>
      </div>
      {filtradas.length ? (
        <div className={TABELA}>
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                {["Unidade", "Cidade / UF", "Representante", ""].map((l, i) => (
                  <th key={i} className="whitespace-nowrap p-3 font-medium">
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtradas.slice((atual - 1) * 25, atual * 25).map(({ u, a }) => (
                <tr key={u.id} className="border-t border-border">
                  <td className="p-3 font-medium">{u.nome}</td>
                  <td className="p-3">{[u.cidade, u.uf].filter(Boolean).join(" / ") || "—"}</td>
                  <td className="p-3">
                    {a.representanteId === null ? (
                      <>
                        <MimoSelo tom="atencao" className="whitespace-nowrap">
                          Sem representante
                        </MimoSelo>
                        <span className="ml-2 text-xs text-muted-foreground">
                          {ROTULO_MOTIVO[a.motivo]}
                        </span>
                      </>
                    ) : (
                      <>
                        {nomes.get(a.representanteId)?.nome ?? "—"}
                        <span className="ml-1 text-xs text-muted-foreground">
                          ({a.origem === "manual" ? "manual" : "pela UF"})
                        </span>
                      </>
                    )}
                  </td>
                  <td className="p-3">
                    <Button variant="outline" size="sm" onClick={() => setEditar(u)}>
                      Alterar
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={VAZIO}>
          <div className="max-w-md">
            <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
              <Users aria-hidden="true" className="size-6" />
            </div>
            <p className="text-sm text-muted-foreground">Nenhum cliente encontrado.</p>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
        <Button variant="outline" disabled={atual <= 1} onClick={() => setPagina(atual - 1)}>
          Anterior
        </Button>
        <span className="tabular-nums">
          Página {atual} de {paginas}
        </span>
        <Button variant="outline" disabled={atual >= paginas} onClick={() => setPagina(atual + 1)}>
          Próxima
        </Button>
      </div>
      {editar && (
        <AtribuirCliente
          unidade={editar}
          atual={base.clientes.find((c) => c.unidade_id === editar.id) ?? null}
          representantes={base.representantes.filter((r) => r.ativo)}
          fechar={() => setEditar(null)}
        />
      )}
    </section>
  );
}

function AtribuirCliente(props: {
  unidade: UnidadeCarteiraRep;
  atual: ClienteRepresentante | null;
  representantes: RepresentanteComercial[];
  fechar: () => void;
  aoSalvar?: () => void;
}) {
  const qc = useQueryClient();
  const [rep, setRep] = useState(props.atual?.representante_id ?? "");
  const [motivo, setMotivo] = useState("");
  const [historico, setHistorico] = useState(false);
  const salvar = useMutation({
    mutationFn: () =>
      atribuirClienteRepresentante({
        data: {
          unidade_id: props.unidade.id,
          representante_id: rep || null,
          motivo,
          versao: props.atual?.versao ?? null,
        },
      }),
    onSuccess: async () => {
      toast.success("Representante do cliente atualizado.");
      props.aoSalvar?.();
      await qc.invalidateQueries({ queryKey: CHAVE });
      props.fechar();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && props.fechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Representante de {props.unidade.nome}</DialogTitle>
          <DialogDescription>
            A atribuição manual vence a regra da UF ({props.unidade.uf || "sem UF"}) e fica
            registrada no histórico.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            salvar.mutate();
          }}
        >
          <label className="block text-sm">
            Representante
            <select
              className={cn(mimoCampo, "mt-1")}
              value={rep}
              onChange={(e) => setRep(e.target.value)}
            >
              <option value="">Automático (principal da UF)</option>
              {props.representantes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            Motivo
            <Textarea
              required
              minLength={3}
              maxLength={500}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
          </label>
          <div className="flex justify-between gap-2">
            <Button type="button" variant="ghost" onClick={() => setHistorico(true)}>
              Histórico
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={props.fechar}>
                Cancelar
              </Button>
              <Button type="submit" disabled={salvar.isPending || motivo.trim().length < 3}>
                Salvar
              </Button>
            </div>
          </div>
        </form>
        {historico && (
          <Historico
            titulo={props.unidade.nome}
            entidade="cliente"
            referencia={props.unidade.id}
            fechar={() => setHistorico(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ importação

async function lerArquivo(file: File): Promise<unknown[][]> {
  if (file.size > 5 * 1024 * 1024) throw Error("Use um arquivo de até 5 MB.");
  if (/\.(csv|txt|tsv)$/i.test(file.name)) return lerTextoTabela(await file.text());
  const { default: ler, readSheetNames } = await import("read-excel-file");
  const abas = await readSheetNames(file);
  let primeira: unknown[][] | null = null;
  for (const aba of abas) {
    const rows = (await ler(file, { sheet: aba })) as unknown[][];
    primeira ??= rows;
    if (indiceCabecalhoRepresentantes(rows) >= 0) return rows;
  }
  return primeira ?? [];
}

function Importar() {
  const qc = useQueryClient();
  const [colado, setColado] = useState("");
  const [previa, setPrevia] = useState<PlanilhaRepresentantes | null>(null);
  const [lendo, setLendo] = useState(false);
  const importar = useMutation({
    mutationFn: () => importarRepresentantesComerciais({ data: previa!.payload! }),
    onSuccess: async (r) => {
      toast.success(
        `Importação concluída: ${r.criados} novos, ${r.atualizados} atualizados, ${r.inalterados} sem mudança, ${r.territorios} territórios alterados.`,
      );
      setPrevia(null);
      setColado("");
      await qc.invalidateQueries({ queryKey: CHAVE });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <section aria-label="Importar planilha de representantes" className="space-y-4">
      <div className={cn(mimoCartao, "text-sm")}>
        <p>
          Colunas esperadas:{" "}
          <strong>REGIÃO | ESTADO | UF | REPRESENTANTE(S) | COMISSÕES % | CONTAR UF</strong>. Uma
          linha por representante e UF; em UFs com dois representantes, CONTAR UF = 1 indica o
          principal e 0 o secundário. Comissão como fração (0,035) ou percentual (3,5%).
        </p>
        <p className="mt-2 text-muted-foreground">
          Reimportar é seguro: representantes são reconhecidos pelo nome, a comissão é atualizada e
          cada UF do arquivo passa a ter exatamente os representantes listados. UFs fora do arquivo,
          situação (ativo/inativo), contatos e atribuições manuais não mudam.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block text-sm">
          Arquivo (.xlsx ou .csv)
          <Input
            type="file"
            accept=".xlsx,.csv,.txt,.tsv"
            disabled={lendo}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setLendo(true);
              try {
                setPrevia(prepararPlanilhaRepresentantes(await lerArquivo(file)));
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Não foi possível ler o arquivo.");
              } finally {
                setLendo(false);
              }
            }}
          />
        </label>
        <div className="space-y-2">
          <label className="block text-sm">
            Ou cole as linhas copiadas da planilha (com o cabeçalho)
            <Textarea rows={4} value={colado} onChange={(e) => setColado(e.target.value)} />
          </label>
          <Button
            variant="outline"
            disabled={!colado.trim()}
            onClick={() => setPrevia(prepararPlanilhaRepresentantes(lerTextoTabela(colado)))}
          >
            Pré-visualizar
          </Button>
        </div>
      </div>
      {previa && (
        <div className="space-y-3">
          {previa.erros.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              <p className="font-medium">Corrija antes de importar:</p>
              <ul className="mt-2 list-disc pl-5">
                {previa.erros.map((e, i) => (
                  <li key={i}>
                    {e.linha ? `Linha ${e.linha}: ` : ""}
                    {e.mensagem}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {previa.avisos.length > 0 && (
            <ul className={cn(AVISO_ATENCAO, "list-disc pl-8 text-sm")}>
              {previa.avisos.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          )}
          <div className={TABELA}>
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  {["Linha", "Região", "UF", "Representante", "Comissão", "Papel na UF"].map(
                    (l) => (
                      <th key={l} className="p-2 font-medium">
                        {l}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {previa.linhas.map((l) => (
                  <tr key={l.linha} className="border-t border-border">
                    <td className="p-2">{l.linha}</td>
                    <td className="p-2">{l.regiao}</td>
                    <td className="p-2">{l.uf}</td>
                    <td className="p-2">{l.nome}</td>
                    <td className="p-2">{formatarBps(l.comissaoBps)}</td>
                    <td className="p-2">{l.principal ? "Principal" : "Secundário"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPrevia(null)}>
              Descartar
            </Button>
            <Button
              disabled={!previa.payload || importar.isPending}
              onClick={() => importar.mutate()}
            >
              Importar{" "}
              {previa.payload ? `${previa.payload.representantes.length} representantes` : ""}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
