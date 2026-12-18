import { campanhaAgendada } from "@/lib/mimo-prospeccao";
import { haQuanto } from "@/lib/mimo-redes-agente";
import { Link } from "@tanstack/react-router";
import { MimoSelo, mimoCartao, type MimoTom } from "./mimo-ui";
import { Button } from "./ui/button";
import { MimoCentralComandos } from "./mimo-central-comandos";
import {
  AtualizarCentral,
  ESTADO_CAMPANHA,
  EstadoCentral,
  ROTULO_STATUS,
  quando,
  riscoDoChip,
  type CentralDisparos,
} from "./mimo-central-disparos";
import { cn } from "@/lib/utils";

export type AbaWhatsApp = "visao" | "chips" | "campanhas" | "sair" | "conexao" | "historico";

/** Resumo do número do atendimento (IA), vindo da página do WhatsApp. */
export type ResumoConexao = {
  conectado: boolean;
  final: string | null;
  leadsAtivos: boolean;
  vinculos: number;
};

const TOM_RISCO: Record<"baixo" | "medio" | "alto", { texto: string; tom: MimoTom }> = {
  baixo: { texto: "Risco baixo", tom: "ativo" },
  medio: { texto: "Risco médio", tom: "atencao" },
  alto: { texto: "Risco alto", tom: "erro" },
};
const TOM_CAMPANHA = { ativa: "ativo", pausada: "atencao", concluida: "neutro" } as const;

function Indicador({
  rotulo,
  valor,
  detalhe,
  destaque,
  barra,
}: {
  rotulo: string;
  valor: React.ReactNode;
  detalhe?: React.ReactNode;
  destaque?: boolean;
  barra?: number;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-2xl border px-4 py-3",
        destaque
          ? "border-[var(--warning)]/50 bg-[var(--warning)]/10"
          : "border-border bg-card shadow-[var(--shadow-card)]",
      )}
    >
      <dt className="text-xs font-medium text-muted-foreground">{rotulo}</dt>
      <dd className="font-display text-2xl tabular-nums">{valor}</dd>
      {barra !== undefined && (
        <div aria-hidden="true" className="h-1.5 rounded-full bg-muted">
          <div
            className="h-1.5 rounded-full bg-primary"
            style={{ width: `${Math.min(100, Math.round(barra * 100))}%` }}
          />
        </div>
      )}
      {detalhe && <dd className="text-xs text-muted-foreground">{detalhe}</dd>}
    </div>
  );
}

/**
 * Visão geral da página do WhatsApp: números do dia, chips em resumo, campanhas abertas e, ao
 * lado, o que pede atenção, a caixa de comandos, o número do atendimento e as últimas ações.
 * Só leitura (exceto a caixa de comandos, que confirma antes); as ações ficam nas outras abas.
 */
export function MimoCentralVisao({
  central,
  conexao,
  irPara,
}: {
  central: CentralDisparos;
  conexao: ResumoConexao;
  irPara: (aba: AbaWhatsApp) => void;
}) {
  const { d, nomes, ativos, aposentados, status } = central;
  const soma = (f: (c: (typeof ativos)[number]) => number) => ativos.reduce((t, c) => t + f(c), 0);
  const enviados = soma((c) => c.enviadosHoje),
    limite = soma((c) => c.limiteHoje),
    respostas = soma((c) => c.respostas),
    equipe = soma((c) => c.conversasEquipe),
    sair = [...ativos, ...aposentados].reduce((t, c) => t + c.sair, 0);
  const abertas = d?.campanhas.filter((k) => k.estado !== "concluida") ?? [];
  const fila = abertas.reduce((t, k) => t + k.fila, 0);

  const pendencias: { chave: string; texto: string; tom: MimoTom; respostas?: boolean }[] = [];
  for (const c of ativos) {
    const nome = nomes.get(c.id) ?? "Chip";
    const risco = riscoDoChip(c, status.data?.[c.id]);
    if (c.conversasEquipe > 0)
      pendencias.push({
        chave: `equipe-${c.id}`,
        texto: `${nome}: ${c.conversasEquipe} conversa(s) esperando a equipe${c.esperaEquipe ? `, a mais antiga ${haQuanto(c.esperaEquipe)}` : ""}`,
        tom: "atencao",
        respostas: true,
      });
    if (risco.nivel === "alto")
      pendencias.push({
        chave: `risco-${c.id}`,
        texto: `${nome}: risco alto (${risco.motivos.join(", ") || "ver sinais"})`,
        tom: "erro",
      });
    else if (c.pausado)
      pendencias.push({
        chave: `pausa-${c.id}`,
        texto: `${nome}: disparos pausados`,
        tom: "neutro",
      });
  }
  for (const k of abertas)
    if (k.aviso)
      pendencias.push({ chave: `aviso-${k.id}`, texto: `${k.nome}: ${k.aviso}`, tom: "atencao" });

  return (
    <div className="space-y-6">
      <EstadoCentral central={central} />
      {d && (
        <dl
          aria-label="Números de hoje"
          className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
        >
          <Indicador
            rotulo="Enviados hoje"
            valor={
              <>
                {enviados}
                {limite > 0 && (
                  <span className="ml-1 text-sm font-normal text-muted-foreground">
                    de {limite}
                  </span>
                )}
              </>
            }
            barra={limite > 0 ? enviados / limite : 0}
          />
          <Indicador
            rotulo="Na fila"
            valor={fila}
            detalhe={`${abertas.length} campanha(s) aberta(s)`}
          />
          <Indicador
            rotulo="Lojas que responderam"
            valor={respostas}
            detalhe="conversas abertas pelas redes"
          />
          <Indicador
            rotulo="Esperando a equipe"
            valor={equipe}
            destaque={equipe > 0}
            detalhe={
              <Link
                to="/mimo/carteira"
                hash="prospeccao"
                className="font-medium text-primary underline"
              >
                Ver respostas
              </Link>
            }
          />
          <Indicador rotulo="Pediram SAIR" valor={sair} detalhe="nunca recebem de novo" />
        </dl>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[2_1_36rem] space-y-6">
          {d && (
            <section aria-labelledby="visao-chips-titulo" className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 id="visao-chips-titulo" className="text-lg">
                  Chips de disparo
                </h2>
                <Button variant="link" className="h-auto p-0" onClick={() => irPara("chips")}>
                  Ver e ajustar os chips
                </Button>
              </div>
              {ativos.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum chip de disparo conectado. Conecte na aba Números e conexão.
                </p>
              ) : (
                <ul aria-label="Resumo dos chips" className="grid gap-3 sm:grid-cols-2">
                  {ativos.map((c) => {
                    const aoVivo = status.data?.[c.id];
                    const risco = riscoDoChip(c, aoVivo);
                    const nome = nomes.get(c.id) ?? "Chip";
                    return (
                      <li key={c.id} aria-label={nome} className={cn(mimoCartao, "space-y-2 p-4")}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{nome}</span>
                          <MimoSelo tom={TOM_RISCO[risco.nivel].tom}>
                            {TOM_RISCO[risco.nivel].texto}
                          </MimoSelo>
                          {aoVivo && (
                            <MimoSelo tom={ROTULO_STATUS[aoVivo.status].tom}>
                              {ROTULO_STATUS[aoVivo.status].texto}
                            </MimoSelo>
                          )}
                          {c.pausado && <MimoSelo tom="atencao">Pausado</MimoSelo>}
                          {c.aquecendo && aoVivo?.status !== "desconectado" && (
                            <MimoSelo>Aquecendo</MimoSelo>
                          )}
                        </div>
                        <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                          <span>
                            Hoje {c.enviadosHoje} de {c.limiteHoje || "—"}
                          </span>
                          <span>Fila {c.fila}</span>
                        </div>
                        <div aria-hidden="true" className="h-1.5 rounded-full bg-muted">
                          <div
                            className="h-1.5 rounded-full bg-success"
                            style={{
                              width: `${c.limiteHoje ? Math.min(100, Math.round((c.enviadosHoje / c.limiteHoje) * 100)) : 0}%`,
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {d && (
            <section aria-labelledby="visao-campanhas-titulo" className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 id="visao-campanhas-titulo" className="text-lg">
                  Campanhas abertas
                </h2>
                <Button variant="link" className="h-auto p-0" onClick={() => irPara("campanhas")}>
                  Gerenciar campanhas
                </Button>
              </div>
              {abertas.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma campanha aberta.</p>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-border bg-card">
                  <table aria-label="Campanhas abertas" className="w-full min-w-[36rem] text-sm">
                    <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th scope="col" className="px-4 py-3 font-medium">
                          Campanha
                        </th>
                        <th scope="col" className="px-3 py-3 font-medium">
                          Chip
                        </th>
                        <th scope="col" className="px-3 py-3 font-medium">
                          Estado
                        </th>
                        <th scope="col" className="px-3 py-3 text-right font-medium">
                          Na fila
                        </th>
                        <th scope="col" className="px-3 py-3 text-right font-medium">
                          Enviadas
                        </th>
                        <th scope="col" className="px-4 py-3 text-right font-medium">
                          Limite/dia
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {abertas.map((k) => (
                        <tr key={k.id}>
                          <th
                            scope="row"
                            className="border-t border-border px-4 py-3 text-left font-medium"
                          >
                            {k.nome}
                          </th>
                          <td className="border-t border-border px-3 py-3">
                            {nomes.get(k.vinculo_id) ?? "Chip aposentado"}
                          </td>
                          <td className="border-t border-border px-3 py-3">
                            <MimoSelo tom={TOM_CAMPANHA[k.estado]}>
                              {campanhaAgendada(k) ? "Agendada" : ESTADO_CAMPANHA[k.estado]}
                            </MimoSelo>
                          </td>
                          <td className="border-t border-border px-3 py-3 text-right tabular-nums">
                            {k.fila}
                          </td>
                          <td className="border-t border-border px-3 py-3 text-right tabular-nums">
                            {k.enviadas}
                          </td>
                          <td className="border-t border-border px-4 py-3 text-right tabular-nums">
                            {k.limite_diario}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>

        <aside aria-label="Atalhos" className="min-w-0 flex-[1_1_18rem] space-y-4">
          {d && (
            <section
              aria-labelledby="visao-atencao-titulo"
              className={cn(
                "space-y-2 rounded-2xl border p-4",
                pendencias.length
                  ? "border-[var(--warning)]/50 bg-[var(--warning)]/10"
                  : "border-border bg-card",
              )}
            >
              <h2 id="visao-atencao-titulo" className="text-base font-medium">
                Precisa de você
              </h2>
              {pendencias.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nada pendente agora.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {pendencias.map((p) => (
                    <li key={p.chave} className="flex flex-wrap items-center gap-2">
                      <MimoSelo tom={p.tom}>{p.tom === "erro" ? "Urgente" : "Ver"}</MimoSelo>
                      <span>{p.texto}</span>
                      {p.respostas && (
                        <Link
                          to="/mimo/carteira"
                          hash="prospeccao"
                          className="font-medium text-primary underline"
                        >
                          Abrir respostas
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {d?.podeEditar && ativos.length > 0 && (
            <MimoCentralComandos recarregar={central.recarregar} />
          )}

          <section
            aria-labelledby="visao-conexao-titulo"
            className={cn(mimoCartao, "space-y-2 p-4")}
          >
            <h2 id="visao-conexao-titulo" className="text-base font-medium">
              Número do atendimento (IA)
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {conexao.final && <span className="tabular-nums">final {conexao.final}</span>}
              <MimoSelo tom={conexao.conectado ? "ativo" : "erro"}>
                {conexao.conectado ? "Conectado" : "Desconectado"}
              </MimoSelo>
            </div>
            <p className="text-sm text-muted-foreground">
              {conexao.leadsAtivos ? "Leads automáticos ativos" : "Leads automáticos desligados"} ·{" "}
              {conexao.vinculos} número(s) vinculado(s)
            </p>
            <Button variant="link" className="h-auto p-0" onClick={() => irPara("conexao")}>
              Números e conexão
            </Button>
          </section>

          {d && (
            <section
              aria-labelledby="visao-historico-titulo"
              className={cn(mimoCartao, "space-y-2 p-4")}
            >
              <h2 id="visao-historico-titulo" className="text-base font-medium">
                Últimas ações
              </h2>
              {d.auditoria.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma ação registrada ainda.</p>
              ) : (
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {d.auditoria.slice(0, 3).map((a) => (
                    <li key={a.id}>
                      <span className="tabular-nums">{quando(a.quando)}</span> · {a.quem} ·{" "}
                      {a.resumo}
                    </li>
                  ))}
                </ul>
              )}
              <Button variant="link" className="h-auto p-0" onClick={() => irPara("historico")}>
                Ver histórico
              </Button>
            </section>
          )}
          {d && (
            <div className="flex justify-end">
              <AtualizarCentral central={central} />
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
