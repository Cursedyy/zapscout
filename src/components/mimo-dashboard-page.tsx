import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Info, LayoutDashboard } from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { dashboardMimo } from "@/lib/mimo-dashboard.functions";
import type { PapelMimo } from "@/lib/mimo-acesso";
import { ORIGENS, PERFIS } from "@/lib/mimo-leads";
import { periodoMesAtualMimo } from "@/lib/mimo-periodo";
import { cn } from "@/lib/utils";
import { MimoCarregando } from "./mimo-carregando";
import { MimoConversaoPedidos } from "./mimo-conversao-pedidos";
import { MimoEvolucaoClientes } from "./mimo-evolucao-clientes";
import { MimoRetornoCodigos } from "./mimo-retorno-codigos";
import { MimoSituacaoLeads } from "./mimo-situacao-leads";
import { MimoMetaConexao } from "./mimo-meta-conexao";
import { MimoMesesAnteriores } from "./mimo-meses-anteriores";
import { MimoAviso, MimoCabecalho, MimoIndicador, MimoRecolhivel, mimoCartao } from "./mimo-ui";

const VAZIO = "—";
const brl = (v: number | null) =>
  v === null ? VAZIO : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const brlCentavos = (v: number | null) => brl(v === null ? null : v / 100);
const pct = (v: number | null) =>
  v === null ? VAZIO : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const num = (v: number | null) => (v === null ? VAZIO : v.toLocaleString("pt-BR"));
const dia = (v: string) => v.split("-").reverse().join("/");
const origens = (valores: Record<string, number> | null) =>
  valores === null
    ? VAZIO
    : Object.entries(valores)
        .sort((a, b) => b[1] - a[1])
        .map(
          ([origem, total]) =>
            `${ORIGENS[origem as keyof typeof ORIGENS] ?? (origem === "nao_informada" ? "Não informada" : origem)}: ${num(total)}`,
        )
        .join(" · ") || VAZIO;
const pagina = "mx-auto max-w-7xl space-y-6 px-4 py-6 md:px-8 md:py-8";
const detalhe = "mt-1 block font-sans text-xs font-normal text-muted-foreground";
const textos = (itens: (string | false)[]) => itens.filter((t): t is string => !!t);

/** Sem secao: tudo numa tela só (histórico pessoal do vendedor). */
export function MimoDashboardPage({
  papel,
  secao,
}: {
  papel?: PapelMimo;
  secao?: "trafego" | "televenda";
}) {
  const trafego = secao !== "televenda";
  const televenda = secao !== "trafego";
  const nomeSecao =
    secao === "trafego" ? "Tráfego pago" : secao === "televenda" ? "Tele-venda" : "Dashboard";
  const fn = useServerFn(dashboardMimo);
  const [filtro, setFiltro] = useState<{
    inicio: string;
    fim: string;
    campanha: string;
    origem: "" | keyof typeof ORIGENS;
  }>(() => periodoMesAtualMimo());
  const valido =
    filtro.inicio &&
    filtro.fim &&
    filtro.inicio <= filtro.fim &&
    (Date.parse(filtro.fim) - Date.parse(filtro.inicio)) / 86400000 <= 366;
  const q = useQuery({
    queryKey: ["mimo-dashboard", filtro],
    queryFn: () => fn({ data: filtro }),
    enabled: !!valido && papel !== "administrativo",
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  // Enquanto o dashboard estiver no mês corrente, acompanha o dia e vira sozinho no dia 1º.
  const [mesAutomatico, setMesAutomatico] = useState(true);
  useEffect(() => {
    if (!mesAutomatico) return;
    const acompanhar = () =>
      setFiltro((p) => {
        const { inicio, fim } = periodoMesAtualMimo();
        return p.inicio === inicio && p.fim === fim ? p : { ...p, inicio, fim };
      });
    acompanhar();
    const id = window.setInterval(acompanhar, 5 * 60_000);
    return () => window.clearInterval(id);
  }, [mesAutomatico]);
  const set = (k: keyof typeof filtro, v: string) => {
    if (k === "inicio" || k === "fim") setMesAutomatico(false);
    setFiltro((p) => ({ ...p, [k]: v }));
  };
  const d = q.data;
  const pessoal = d?.permitido && d.escopo === "pessoal";
  const gestao = !pessoal && (papel === "administrador" || papel === "gestor");
  const campanhasRetorno =
    d?.permitido && d.retorno
      ? d.retorno.campanhas.filter((c) => !filtro.campanha || c.campanha === filtro.campanha)
      : [];

  if (papel === "administrativo" || (d && !d.permitido))
    return (
      <section className={pagina}>
        <MimoCabecalho faixa="Dashboard" titulo={nomeSecao} icon={LayoutDashboard} />
        <MimoAviso tom="atencao">Seu cargo não tem acesso ao dashboard da MiMo.</MimoAviso>
      </section>
    );

  const i = d?.permitido ? d.indicadores : null;
  const cards: [string, string, string][] = i
    ? pessoal
      ? [
          ["Meus leads", num(i.leadsGerados), "Leads atribuídos a você que entraram no período"],
          ["Qualificados", num(i.qualificados), "Seus leads qualificados"],
          ["Taxa de qualificação", pct(i.taxaQualificacao), "Qualificados ÷ seus leads"],
          ["Taxa de conversão", pct(i.taxaConversao), "Pedidos fechados ÷ seus leads"],
          ["Pedidos fechados", num(i.novosClientes), "Seus pedidos fechados até o fim do período"],
          ["Valor dos pedidos", brl(i.receita), "Valor registrado nos seus leads do CRM"],
        ]
      : [
          ["Investimento", brl(i.investimento), "Soma do Meta Ads importado"],
          ["Leads gerados", num(i.leadsGerados), "Leads únicos no CRM MiMo"],
          ["CPL", brl(i.cpl), "Investimento ÷ leads gerados"],
          [
            "Taxa de qualificação",
            pct(i.taxaQualificacao),
            `${num(i.qualificados)} qualificados ÷ leads gerados`,
          ],
          ["CPQL", brl(i.cpql), "Investimento ÷ leads qualificados"],
          [
            "Taxa de conversão",
            pct(i.taxaConversao),
            `${num(i.novosClientes)} novos clientes ÷ leads gerados`,
          ],
          ["CAC de mídia", brl(i.cacMidia), "Só investimento em anúncios ÷ novos clientes"],
          ["Pedidos fechados", brl(i.receita), `${num(i.novosClientes)} pedidos no período`],
        ]
    : [];
  const avisos = d?.permitido ? d.avisos : null;
  const notas = avisos
    ? textos([
        !pessoal &&
          "CAC de mídia considera apenas o investimento em anúncios; outros custos de aquisição não estão cadastrados.",
        "Os indicadores usam os leads que entraram no período; pedidos fechados depois do fim não contam.",
        avisos.leadsMeta !== null &&
          `O Meta informou ${num(avisos.leadsMeta)} leads no período. Esse número é só referência e não é somado ao CRM.`,
      ])
    : [];
  const alertas = avisos
    ? textos([
        !pessoal &&
          !avisos.investimentoAplicavel &&
          "Com essa origem não há investimento atribuível; CPL, CPQL e CAC ficam em branco.",
        !pessoal &&
          avisos.investimentoAplicavel &&
          avisos.semMeta &&
          "Nenhum dado do Meta Ads importado para este período.",
        avisos.metaParciais > 0 &&
          `${avisos.metaParciais} linha(s) do Meta cobrem datas fora do período e ficaram de fora. Importe o relatório por dia para mais precisão.`,
        (avisos.leadsMetaSemCampanha > 0 || avisos.clientesSemCampanha > 0) &&
          `Sem campanha informada: ${avisos.leadsMetaSemCampanha} lead(s) do Meta e ${avisos.clientesSemCampanha} cliente(s). Eles não aparecem na comparação por campanha.`,
      ])
    : [];

  return (
    <section className={pagina}>
      <MimoCabecalho
        faixa="Dashboard"
        titulo={pessoal ? "Meu histórico de estatísticas" : nomeSecao}
        icon={LayoutDashboard}
        descricao={
          <>
            Período: {valido ? `${dia(filtro.inicio)} a ${dia(filtro.fim)}` : "inválido"} ·{" "}
            {pessoal
              ? "Seus leads, qualificações e pedidos do CRM MiMo. Escolha as datas para consultar seu histórico. Os indicadores consideram os leads atualmente atribuídos a você."
              : "Fontes: leads, qualificação e pedidos do CRM MiMo; investimento do Meta Ads importado."}
          </>
        }
      />

      <div className={cn(mimoCartao, "grid gap-3 sm:grid-cols-2 lg:grid-cols-4")}>
        <div className="grid gap-1.5">
          <Label htmlFor="d-ini">Início</Label>
          <Input
            id="d-ini"
            type="date"
            value={filtro.inicio}
            max={filtro.fim}
            onChange={(e) => set("inicio", e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="d-fim">Fim</Label>
          <Input
            id="d-fim"
            type="date"
            value={filtro.fim}
            min={filtro.inicio}
            onChange={(e) => set("fim", e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label>Campanha</Label>
          <Select
            value={filtro.campanha || "__todas"}
            onValueChange={(v) => set("campanha", v === "__todas" ? "" : v)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__todas">Todas</SelectItem>
              {d?.permitido &&
                d.porCampanha.map((c) => (
                  <SelectItem key={c.campanha} value={c.campanha}>
                    {c.campanha}
                  </SelectItem>
                ))}
              {filtro.campanha &&
                !(d?.permitido && d.porCampanha.some((c) => c.campanha === filtro.campanha)) && (
                  <SelectItem value={filtro.campanha}>{filtro.campanha}</SelectItem>
                )}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label>Origem</Label>
          <Select
            value={filtro.origem || "__todas"}
            onValueChange={(v) => set("origem", v === "__todas" ? "" : v)}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__todas">Todas</SelectItem>
              {Object.entries(ORIGENS).map(([k, v]) => (
                <SelectItem key={k} value={k}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {(papel as string | undefined) !== "administrativo" && (
        <MimoMesesAnteriores
          selecionado={filtro}
          escolher={(periodo) => {
            setMesAutomatico(!periodo);
            if (periodo) setFiltro((p) => ({ ...p, ...periodo }));
          }}
        />
      )}

      {!valido && (
        <MimoAviso tom="erro" role="alert">
          Escolha um período válido de até 1 ano.
        </MimoAviso>
      )}
      {q.isFetching && !q.isLoading && (
        <p role="status" className="text-sm text-muted-foreground">
          Atualizando indicadores…
        </p>
      )}
      {q.isError && (
        <MimoAviso tom="erro" role="alert">
          {q.error instanceof Error ? q.error.message : "Não foi possível carregar."}
        </MimoAviso>
      )}
      {q.isLoading && <MimoCarregando />}

      {d?.permitido && (
        <>
          {televenda && valido && <MimoEvolucaoClientes dias={d.evolucaoClientes} />}
          {valido && (
            <MimoConversaoPedidos
              filtro={filtro}
              midia={
                gestao
                  ? {
                      investimento: q.isError ? null : d.indicadores.investimento,
                      atualizando: q.isPlaceholderData,
                    }
                  : undefined
              }
            />
          )}
          {(trafego || !gestao) && (
            <div className="space-y-3">
              {!gestao && televenda && (
                <h2 className="text-lg">
                  Histórico legado do CRM · não somado aos pedidos canônicos
                </h2>
              )}
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(gestao || !televenda ? cards.slice(0, 5) : !trafego ? cards.slice(5) : cards).map(
                  ([t, v, s]) => (
                    <MimoIndicador
                      key={t}
                      rotulo={t}
                      valor={
                        <>
                          {v}
                          <span className={detalhe}>{s}</span>
                        </>
                      }
                    />
                  ),
                )}
              </dl>
            </div>
          )}
          {gestao && televenda && (
            <MimoRecolhivel titulo="Histórico legado do CRM · fechamentos manuais">
              <p className="text-muted-foreground">
                Somente histórico. Estes registros não compõem a conversão nem o CAC oficiais do
                Tira-pedido.
              </p>
              <dl className="grid gap-3 sm:grid-cols-3">
                {cards.slice(5).map(([t, v, s]) => (
                  <MimoIndicador
                    key={t}
                    rotulo={`${t} (histórico)`}
                    valor={
                      <>
                        {v}
                        <span className={detalhe}>{s}</span>
                      </>
                    }
                  />
                ))}
              </dl>
            </MimoRecolhivel>
          )}

          {trafego && alertas.length > 0 && (
            <ul className="space-y-1.5 rounded-xl border border-accent-foreground/20 bg-accent/60 px-4 py-3 text-sm">
              {alertas.map((a) => (
                <li key={a} className="flex gap-2">
                  <AlertTriangle
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-[var(--warning)]"
                  />
                  {a}
                </li>
              ))}
            </ul>
          )}
          <MimoRecolhivel titulo="Como ler estes números">
            <ul className="space-y-2 text-muted-foreground">
              {notas.map((n) => (
                <li key={n} className="flex gap-2">
                  <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                  {n}
                </li>
              ))}
            </ul>
          </MimoRecolhivel>

          {d.indicadores.leadsGerados === 0 &&
          d.avisos.semMeta &&
          !d.retorno?.campanhas.length &&
          !d.avisoRetorno ? (
            <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
              <div className="max-w-md">
                <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
                  <LayoutDashboard aria-hidden="true" className="size-6" />
                </div>
                <p className="font-medium">Ainda não há dados neste período</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {pessoal
                    ? "Nenhum lead atribuído a você entrou neste período. Altere as datas para consultar seu histórico."
                    : "Cadastre leads em Leads ou importe um relatório em Meta Ads."}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className={cn("grid gap-6", !secao && "lg:grid-cols-2")}>
                {trafego && (
                  <figure className={cn(mimoCartao, "min-w-0")}>
                    <figcaption className="mb-3 font-display text-lg">
                      Evolução por {d.granularidade === "mes" ? "mês" : "dia"}
                    </figcaption>
                    <div className="h-72">
                      <ResponsiveContainer>
                        <LineChart data={d.serie}>
                          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                          <XAxis
                            dataKey="periodo"
                            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                            tickFormatter={(v) =>
                              v.length === 10
                                ? dia(v).slice(0, 5)
                                : v.split("-").reverse().join("/")
                            }
                          />
                          {!pessoal && (
                            <YAxis
                              yAxisId="r"
                              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                            />
                          )}
                          <YAxis
                            yAxisId="q"
                            orientation="right"
                            allowDecimals={false}
                            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                          />
                          <Tooltip
                            formatter={(v: number, n: string) =>
                              n === "Investimento" ? brl(v) : num(v)
                            }
                          />
                          <Legend />
                          {!pessoal && (
                            <Line
                              yAxisId="r"
                              dataKey="investimento"
                              name="Investimento"
                              stroke="var(--primary)"
                              dot={false}
                            />
                          )}
                          <Line
                            yAxisId="q"
                            dataKey="leads"
                            name="Leads"
                            stroke="var(--chart-2, var(--foreground))"
                            dot={false}
                          />
                          <Line
                            yAxisId="q"
                            dataKey="pedidos"
                            name={d.pedidosDoTira ? "Pedidos (Tira-pedido)" : "Pedidos fechados"}
                            stroke="var(--chart-3, var(--muted-foreground))"
                            dot={false}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </figure>
                )}
                {televenda && (
                  <figure className={cn(mimoCartao, "min-w-0")}>
                    <figcaption className="mb-3 font-display text-lg">Leads por perfil</figcaption>
                    {d.leadsPorPerfil.length ? (
                      <div className="h-72">
                        <ResponsiveContainer>
                          <BarChart
                            data={d.leadsPorPerfil.map((p) => ({
                              ...p,
                              nome: PERFIS[p.perfil as keyof typeof PERFIS] ?? p.perfil,
                            }))}
                            layout="vertical"
                            margin={{ left: 20 }}
                          >
                            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                            <XAxis
                              type="number"
                              allowDecimals={false}
                              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                            />
                            <YAxis
                              type="category"
                              dataKey="nome"
                              width={100}
                              tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                            />
                            <Tooltip />
                            <Bar dataKey="total" name="Leads" fill="var(--primary)" />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">Nenhum lead no período.</p>
                    )}
                  </figure>
                )}
              </div>

              {trafego && (
                <div className="space-y-3">
                  <h2 className="text-lg">
                    {pessoal ? "Comparação por campanha" : "Retorno por campanha"}
                  </h2>
                  {pessoal ? (
                    d.porCampanha.length ? (
                      <>
                        <div className={cn(mimoCartao, "overflow-x-auto p-0")}>
                          <Table>
                            <TableHeader>
                              <TableRow>
                                {["Campanha", "Leads", "Qualificados", "Clientes"].map((h) => (
                                  <TableHead key={h}>{h}</TableHead>
                                ))}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {d.porCampanha.map((c) => (
                                <TableRow key={c.campanha}>
                                  <TableCell className="font-medium">{c.campanha}</TableCell>
                                  <TableCell>{num(c.leads)}</TableCell>
                                  <TableCell>{num(c.qualificados)}</TableCell>
                                  <TableCell>{num(c.clientes)}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Campanhas registradas nos seus leads.
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground">Sem campanhas no período.</p>
                    )
                  ) : d.avisoRetorno ? (
                    <MimoAviso tom="erro" role="alert">
                      {d.avisoRetorno}
                    </MimoAviso>
                  ) : d.retorno?.campanhas.length ? (
                    <>
                      <div className={cn(mimoCartao, "overflow-x-auto p-0")}>
                        <Table aria-label="Performance por campanha">
                          <TableHeader>
                            <TableRow>
                              {[
                                "Campanha",
                                "Alcance",
                                "Impressões",
                                "Investimento",
                                "Leads Meta",
                                "Leads CRM",
                                "Origem dos leads",
                                "Qualificados",
                                "Triagem",
                                "Não qualificados",
                                "Atendidos",
                                "Pedidos",
                                "Valor",
                                "CAC",
                              ].map((h) => (
                                <TableHead key={h}>{h}</TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {campanhasRetorno.map((c) => (
                              <TableRow key={c.identidade}>
                                <TableCell className="font-medium">
                                  {c.campanha}
                                  <span className="block text-xs font-normal text-muted-foreground">
                                    {c.campanhaId ? `ID ${c.campanhaId}` : "Sem ID estável"}
                                  </span>
                                </TableCell>
                                <TableCell>{num(c.alcance)}</TableCell>
                                <TableCell>{num(c.impressoes)}</TableCell>
                                <TableCell>{brlCentavos(c.investimento)}</TableCell>
                                <TableCell>{num(c.leadsMeta)}</TableCell>
                                <TableCell>{num(c.leadsCrm)}</TableCell>
                                <TableCell className="min-w-56 text-xs">
                                  {origens(c.origens)}
                                </TableCell>
                                <TableCell>{num(c.qualificados)}</TableCell>
                                <TableCell>{num(c.emTriagem)}</TableCell>
                                <TableCell>{num(c.naoQualificados)}</TableCell>
                                <TableCell>{num(c.atendidos)}</TableCell>
                                <TableCell>{num(c.pedidosFechados)}</TableCell>
                                <TableCell>{brlCentavos(c.receitaAtribuida)}</TableCell>
                                <TableCell>{brlCentavos(c.cac)}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Atribuição somente pelo ID exato do anúncio preservado no contato
                        autenticado do WhatsApp e no CSV da Meta. Nomes e UTMs não criam vínculo.
                        Alcance e impressões são as somas informadas pelo relatório importado.
                      </p>
                    </>
                  ) : (
                    <MimoAviso tom="atencao" role="alert">
                      Relatório Meta Ads ausente para este período. Importe o relatório para ver
                      alcance, impressões e investimento; esses dados não são tratados como zero.
                    </MimoAviso>
                  )}
                </div>
              )}
              {trafego && !pessoal && campanhasRetorno.length > 0 && (
                <section aria-label="Funil da jornada por campanha" className="space-y-3">
                  <h2 className="text-lg">Funil da jornada por campanha</h2>
                  <div className="grid gap-4 xl:grid-cols-2">
                    {campanhasRetorno.map((c) => (
                      <article key={c.identidade} className={mimoCartao}>
                        <h3 className="text-base">{c.campanha}</h3>
                        <ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                          {[
                            ["Alcance", c.alcance],
                            ["Leads", c.leadsCrm],
                            ["Qualificados", c.qualificados],
                            ["Atendimento", c.atendidos],
                            ["Pedidos", c.pedidosFechados],
                          ].map(([rotulo, valor], indice) => (
                            <li
                              key={String(rotulo)}
                              className="relative rounded-xl bg-muted/60 p-3 text-center"
                            >
                              <span className="block text-xs text-muted-foreground">{rotulo}</span>
                              <strong className="mt-1 block font-display text-lg tabular-nums">
                                {num(valor as number | null)}
                              </strong>
                              {indice < 4 && (
                                <span
                                  aria-hidden="true"
                                  className="absolute -right-2 top-1/2 z-10 hidden -translate-y-1/2 text-muted-foreground sm:block"
                                >
                                  ›
                                </span>
                              )}
                            </li>
                          ))}
                        </ol>
                        <p className="mt-2 text-xs text-muted-foreground">
                          Triagem: {num(c.emTriagem)} · Não qualificados: {num(c.naoQualificados)}
                        </p>
                      </article>
                    ))}
                  </div>
                </section>
              )}
              {trafego && !pessoal && d.retorno && (
                <div className={cn(mimoCartao, "space-y-3")}>
                  <div>
                    <h3 className="text-base">Não atribuídos</h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Chave ausente, fora do período, não encontrada ou ambígua nunca é estimada por
                      nome.
                    </p>
                  </div>
                  <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                      ["Leads CRM", num(d.retorno.naoAtribuidos.leads)],
                      ["Pedidos", num(d.retorno.naoAtribuidos.pedidos)],
                      ["Faturamento", brlCentavos(d.retorno.naoAtribuidos.receitaFaturada)],
                      ["Chaves ambíguas", num(d.retorno.naoAtribuidos.leadsAmbiguos)],
                    ].map(([t, v]) => (
                      <MimoIndicador key={t} rotulo={t} valor={v} />
                    ))}
                  </dl>
                </div>
              )}
              {trafego && !pessoal && <MimoMetaConexao />}
              {trafego && !pessoal && d.retorno && (
                <MimoRetornoCodigos dados={d.retorno.porCodigo} />
              )}
              {televenda && !pessoal && d.retorno && (
                <MimoSituacaoLeads
                  dados={d.retorno.situacoes}
                  comPedidos={d.retorno.situacoesComPedidos}
                />
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
