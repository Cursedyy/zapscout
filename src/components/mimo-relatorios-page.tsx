import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, BarChart3, Download, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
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
import { relatorioMimo } from "@/lib/mimo-relatorio.functions";
import {
  ROTULO_INDICADOR,
  csvResumo,
  csvLeads,
  csvMeta,
  csvPedidos,
  type Relatorio,
} from "@/lib/mimo-relatorio";
import { ORIGENS, PERFIS } from "@/lib/mimo-leads";
import { periodoInicialMimo } from "@/lib/mimo-periodo";
import { MimoCarregando } from "./mimo-carregando";
import { MimoAviso, MimoCabecalho, MimoRecolhivel, mimoCartao } from "./mimo-ui";

const VAZIO = "—";
const brl = (v: number | null) =>
  v === null ? VAZIO : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (v: number | null) =>
  v === null ? VAZIO : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const num = (v: number | null) => (v === null ? VAZIO : v.toLocaleString("pt-BR"));
const dia = (v: string) => v.split("-").reverse().join("/");
const fmt = (k: string, v: number | null) =>
  k.startsWith("taxa") ? pct(v) : k === "leadsGerados" || k === "novosClientes" ? num(v) : brl(v);
const tabela = "overflow-x-auto rounded-2xl border border-border bg-card";
const icone = "mt-0.5 size-4 shrink-0";

function baixar(conteudo: string, nome: string) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** `embutido`: dentro do Tráfego pago, que já tem o título. */
export function MimoRelatoriosPage({ embutido = false }: { embutido?: boolean }) {
  const fn = useServerFn(relatorioMimo);
  const [filtro, setFiltro] = useState<{
    inicio: string;
    fim: string;
    campanha: string;
    origem: "" | keyof typeof ORIGENS;
  }>(() => periodoInicialMimo(7));
  const dur = (Date.parse(filtro.fim) - Date.parse(filtro.inicio)) / 86400000;
  const valido = filtro.inicio && filtro.fim && dur >= 0 && dur <= 91;
  const q = useQuery({
    queryKey: ["mimo-relatorio", filtro],
    queryFn: () => fn({ data: filtro }),
    enabled: !!valido,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
  const podeExportar = !!valido && !q.isFetching && !q.isPlaceholderData && !q.isError;
  const set = (k: keyof typeof filtro, v: string) => setFiltro((p) => ({ ...p, [k]: v }));
  const d = q.data;

  if (d && !d.permitido)
    return (
      <section className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
        <MimoCabecalho faixa="Gestão" titulo="Relatórios" icon={BarChart3} />
        <MimoAviso>
          Os relatórios gerais e as exportações são exclusivos de administradores e gestores da
          MiMo. Seus leads continuam disponíveis em Leads.
        </MimoAviso>
      </section>
    );

  const r = d?.permitido ? (d as Relatorio) : null;
  const sufixo = `${filtro.inicio}_${filtro.fim}`;
  const exportar: [string, (r: Relatorio) => string, string][] = [
    ["Resumo", csvResumo, `mimo-resumo_${sufixo}.csv`],
    ["Leads", csvLeads, `mimo-leads_${sufixo}.csv`],
    ["Meta Ads", csvMeta, `mimo-meta-ads_${sufixo}.csv`],
    ["Pedidos fechados", csvPedidos, `mimo-pedidos_${sufixo}.csv`],
  ];

  const descricao =
    "O período anterior tem a mesma duração e termina um dia antes do início escolhido (7 dias = semana anterior).";
  return (
    <section
      className={embutido ? "space-y-6" : "mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8"}
    >
      {embutido ? (
        <p className="text-muted-foreground">{descricao}</p>
      ) : (
        <MimoCabecalho
          faixa="Dashboard"
          titulo="Relatórios"
          icon={BarChart3}
          descricao={descricao}
        />
      )}

      <div className={cn(mimoCartao, "grid gap-3 sm:grid-cols-2 lg:grid-cols-4")}>
        <div className="grid gap-1.5">
          <Label htmlFor="r-ini">Início</Label>
          <Input
            id="r-ini"
            type="date"
            value={filtro.inicio}
            max={filtro.fim}
            onChange={(e) => set("inicio", e.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="r-fim">Fim</Label>
          <Input
            id="r-fim"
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
              {r?.atual.porCampanha.map((c) => (
                <SelectItem key={c.campanha} value={c.campanha}>
                  {c.campanha}
                </SelectItem>
              ))}
              {filtro.campanha &&
                !r?.atual.porCampanha.some((c) => c.campanha === filtro.campanha) && (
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

      {!valido && (
        <MimoAviso tom="erro" role="alert">
          Escolha um período válido de até 13 semanas.
        </MimoAviso>
      )}
      {q.isFetching && !q.isLoading && (
        <MimoAviso>Atualizando relatório… Aguarde para exportar o período selecionado.</MimoAviso>
      )}
      {q.isError && (
        <MimoAviso tom="erro" role="alert">
          {q.error instanceof Error ? q.error.message : "Não foi possível carregar."}
        </MimoAviso>
      )}
      {q.isLoading && <MimoCarregando />}

      {r && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Exportar CSV:</span>
            {exportar.map(([t, f, nome]) => (
              <Button
                key={t}
                variant="outline"
                size="sm"
                disabled={!podeExportar}
                onClick={() => {
                  if (podeExportar) baixar(f(r), nome);
                }}
              >
                <Download />
                {t}
              </Button>
            ))}
          </div>

          <div className="space-y-3">
            <h2 className="text-lg">
              Comparação com o período anterior ({dia(r.anteriorPeriodo.inicio)} a{" "}
              {dia(r.anteriorPeriodo.fim)})
            </h2>
            <div className={tabela}>
              <Table>
                <TableHeader>
                  <TableRow>
                    {["Indicador", "Período", "Anterior", "Variação"].map((h) => (
                      <TableHead key={h}>{h}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.comparacao.map((c) => (
                    <TableRow key={c.indicador}>
                      <TableCell className="font-medium">
                        {ROTULO_INDICADOR[c.indicador].replace(/ \((R\$|%|quantidade)\)/, "")}
                      </TableCell>
                      <TableCell className="tabular-nums">{fmt(c.indicador, c.atual)}</TableCell>
                      <TableCell className="tabular-nums">{fmt(c.indicador, c.anterior)}</TableCell>
                      <TableCell className="tabular-nums">
                        {c.variacao === null
                          ? VAZIO
                          : `${c.variacao > 0 ? "+" : ""}${c.variacao.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-lg">Evolução semanal</h2>
            <div className={tabela}>
              <Table>
                <TableHeader>
                  <TableRow>
                    {[
                      "Semana",
                      "Investimento",
                      "Leads",
                      "CPL",
                      "Qualificação",
                      "CPQL",
                      "Pedidos",
                      "Conversão",
                      "CAC de mídia",
                    ].map((h) => (
                      <TableHead key={h}>{h}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.semanas.map((s) => (
                    <TableRow key={s.inicio}>
                      <TableCell className="whitespace-nowrap font-medium">
                        {dia(s.inicio).slice(0, 5)} a {dia(s.fim).slice(0, 5)}
                        {s.parcial ? " (parcial)" : ""}
                      </TableCell>
                      <TableCell className="tabular-nums">{brl(s.investimento)}</TableCell>
                      <TableCell className="tabular-nums">{num(s.leadsGerados)}</TableCell>
                      <TableCell className="tabular-nums">{brl(s.cpl)}</TableCell>
                      <TableCell className="tabular-nums">{pct(s.taxaQualificacao)}</TableCell>
                      <TableCell className="tabular-nums">{brl(s.cpql)}</TableCell>
                      <TableCell className="tabular-nums">{num(s.novosClientes)}</TableCell>
                      <TableCell className="tabular-nums">{pct(s.taxaConversao)}</TableCell>
                      <TableCell className="tabular-nums">{brl(s.cacMidia)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className={mimoCartao}>
              <h2 className="text-lg">Leads por perfil</h2>
              {r.atual.leadsPorPerfil.length ? (
                <ul className="mt-3 divide-y divide-border text-sm">
                  {r.atual.leadsPorPerfil.map((p) => (
                    <li key={p.perfil} className="flex justify-between gap-3 py-2">
                      <span>{PERFIS[p.perfil as keyof typeof PERFIS] ?? p.perfil}</span>
                      <span className="tabular-nums">{p.total}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">Nenhum lead no período.</p>
              )}
            </div>
            <div className={mimoCartao}>
              <h2 className="text-lg">Leads por origem</h2>
              {r.leadsPorOrigem.length ? (
                <ul className="mt-3 divide-y divide-border text-sm">
                  {r.leadsPorOrigem.map((p) => (
                    <li key={p.origem} className="flex justify-between gap-3 py-2">
                      <span>{ORIGENS[p.origem as keyof typeof ORIGENS] ?? p.origem}</span>
                      <span className="tabular-nums">{p.total}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">Nenhum lead no período.</p>
              )}
            </div>
          </div>

          <MimoRecolhivel titulo="Avisos e limitações">
            <ul className="space-y-2 text-muted-foreground">
              <li className="flex gap-2">
                <Info aria-hidden="true" className={icone} />
                Valores ausentes aparecem como "—" e nunca são tratados como zero. CAC de mídia
                considera só o investimento em anúncios.
              </li>
              <li className="flex gap-2">
                <Info aria-hidden="true" className={icone} />
                Cada período usa os leads que entraram nele; pedidos fechados depois do fim não
                contam.
              </li>
              {r.atual.avisos.leadsMeta !== null && (
                <li className="flex gap-2">
                  <Info aria-hidden="true" className={icone} />O Meta informou{" "}
                  {num(r.atual.avisos.leadsMeta)} leads. Esse número é só referência e não é somado
                  aos leads do CRM.
                </li>
              )}
            </ul>
          </MimoRecolhivel>
          {!r.atual.avisos.investimentoAplicavel && (
            <MimoAviso tom="atencao" className="flex gap-2">
              <AlertTriangle aria-hidden="true" className={icone} />
              Com essa origem não há investimento atribuível; CPL, CPQL e CAC ficam em branco.
            </MimoAviso>
          )}
          {r.atual.avisos.investimentoAplicavel && r.atual.avisos.semMeta && (
            <MimoAviso tom="atencao" className="flex gap-2">
              <AlertTriangle aria-hidden="true" className={icone} />
              Nenhum dado do Meta Ads importado para este período.
            </MimoAviso>
          )}
          {r.atual.avisos.metaParciais > 0 && (
            <MimoAviso tom="atencao" className="flex gap-2">
              <AlertTriangle aria-hidden="true" className={icone} />
              {r.atual.avisos.metaParciais} linha(s) do Meta cobrem datas fora do período e ficaram
              de fora. Importe o relatório por dia para comparações semanais precisas.
            </MimoAviso>
          )}
          {(r.atual.avisos.leadsMetaSemCampanha > 0 || r.atual.avisos.clientesSemCampanha > 0) && (
            <MimoAviso tom="atencao" className="flex gap-2">
              <AlertTriangle aria-hidden="true" className={icone} />
              Sem campanha informada: {r.atual.avisos.leadsMetaSemCampanha} lead(s) do Meta e{" "}
              {r.atual.avisos.clientesSemCampanha} cliente(s).
            </MimoAviso>
          )}
        </>
      )}
    </section>
  );
}
