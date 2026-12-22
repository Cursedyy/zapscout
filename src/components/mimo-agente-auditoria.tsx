import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SearchCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  RITMOS_IA_AUDITORIA,
  ROTULOS_FALHA_IA_AUDITORIA,
  ROTULOS_PROVEDOR_IA_AUDITORIA,
  ROTULOS_SINAIS_AUDITORIA,
  TETO_AUDITORIA_AGENTE,
  comOportunidadeAuditoria,
  conduzirAuditoriaAgente,
  faltaIaAuditoria,
  minutosRestantesAuditoria,
  ordenarItensAuditoria,
  resumoAuditoria,
  textoFalhasAuditoria,
  type AndamentoAuditoria,
  type FalhaIaAuditoria,
  type ItemAuditoria,
  type ProvedorIaAuditoria,
} from "@/lib/mimo-agente-auditoria";
import {
  auditarLoteAgenteMimo,
  historicoAuditoriaAgenteMimo,
  iniciarAuditoriaAgenteMimo,
  itensAuditoriaAgenteMimo,
} from "@/lib/mimo-agente-auditoria.functions";
import {
  MimoAviso,
  MimoIndicador,
  MimoRecolhivel,
  MimoSelo,
  mimoCartao,
  type MimoTom,
} from "./mimo-ui";

const OPORTUNIDADE: Record<string, { rotulo: string; tom: MimoTom }> = {
  alta: { rotulo: "Oportunidade alta", tom: "erro" },
  media: { rotulo: "Oportunidade média", tom: "atencao" },
  baixa: { rotulo: "Oportunidade baixa", tom: "neutro" },
  nenhuma: { rotulo: "Sem oportunidade", tom: "neutro" },
};
const ESTADO: Record<string, string> = {
  agente: "Agente atendendo",
  humano: "Com a equipe",
  pausada: "Agente pausado",
  bloqueada: "Bloqueada",
};
const SEM_MODELO: Record<string, string> = {
  equipe_atuou: "a equipe já respondeu depois do cliente",
  sem_mensagens_cliente: "o cliente não escreveu",
  bloqueada: "conversa bloqueada",
  pedido_fechado: "pedido já fechado",
  ...ROTULOS_FALHA_IA_AUDITORIA,
};
const dataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

type Resultado = {
  titulo: string;
  itens: ItemAuditoria[];
  total?: number;
  aviso?: string;
  /** Period of the run, needed to open a re-evaluation run. */
  periodo?: { inicio: string; fim: string };
};

export function AuditoriaAgente({
  ocupado,
  assumir,
}: {
  ocupado: boolean;
  assumir: (conversa: string) => void;
}) {
  const qc = useQueryClient();
  const [executando, setExecutando] = useState(false);
  const [andamento, setAndamento] = useState<AndamentoAuditoria | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [erro, setErro] = useState("");
  const [todas, setTodas] = useState(false);
  const [parando, setParando] = useState(false);
  const parar = useRef(false);
  const historico = useQuery({
    queryKey: ["mimo-agente-auditorias"],
    queryFn: () => historicoAuditoriaAgenteMimo(),
  });
  // The server says which model is active (Claude when its key exists); during a run, the one in use.
  const provedorIa: ProvedorIaAuditoria | null =
    andamento?.provedor ?? historico.data?.provedorIa ?? null;
  const ritmoIa = RITMOS_IA_AUDITORIA[provedorIa ?? "gemini"];

  // A run can take tens of minutes at the audit's pace: warn before closing the tab.
  useEffect(() => {
    if (!executando) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [executando]);

  /** Sleeps in short steps so "Parar" does not wait for a whole pause. */
  const esperar = async (ms: number) => {
    const fim = Date.now() + ms;
    while (Date.now() < fim && !parar.current)
      await new Promise((ok) => setTimeout(ok, Math.min(500, fim - Date.now())));
  };

  /**
   * Runs the audit over `reavaliar` (conversations of a previous result) or over every conversation
   * of the last 7 days; `anteriores` are the items of the previous result, replaced by the new ones.
   */
  const executar = async (reavaliar?: {
    conversas: string[];
    periodo: { inicio: string; fim: string };
    anteriores: ItemAuditoria[];
  }) => {
    setExecutando(true);
    setErro("");
    setTodas(false);
    setParando(false);
    parar.current = false;
    if (!reavaliar) setResultado(null);
    let parciais: ItemAuditoria[] = [];
    let periodo: Resultado["periodo"] = reavaliar?.periodo;
    const juntar = (novos: ItemAuditoria[]) => {
      if (!reavaliar) return novos;
      const porId = new Map(novos.map((i) => [i.conversaId, i]));
      return reavaliar.anteriores.map((i) => porId.get(i.conversaId) ?? i);
    };
    try {
      const inicio = await iniciarAuditoriaAgenteMimo({
        data: reavaliar
          ? { reavaliar: { conversas: reavaliar.conversas, ...reavaliar.periodo } }
          : {},
      });
      periodo = { inicio: inicio.inicio, fim: inicio.fim };
      const avisos: string[] = [];
      if (inicio.total > inicio.conversas.length)
        avisos.push(
          `${inicio.total - inicio.conversas.length} conversa(s) ficaram de fora (limite de segurança de ${TETO_AUDITORIA_AGENTE} por auditoria; entram as mais recentes).`,
        );
      if (!inicio.leituraCompleta)
        avisos.push(
          "O período tem mais mensagens do que o limite de leitura; conversas mais antigas podem ter ficado de fora.",
        );
      if (!inicio.historico)
        avisos.push(
          "O histórico de auditorias só fica salvo depois que a migração 0079 for aplicada; este resultado vale só para agora.",
        );
      const titulo = reavaliar ? "Reavaliação em andamento" : "Auditoria em andamento";
      const r = await conduzirAuditoriaAgente({
        conversas: inicio.conversas,
        provedor: inicio.provedorIa,
        chamarLote: (p) => auditarLoteAgenteMimo({ data: { ...p, auditoria: inicio.auditoria } }),
        esperar,
        parar: () => parar.current,
        aoAvancar: (a) => setAndamento(a),
        aoItens: (lista) => {
          parciais = lista;
          setResultado({ titulo, itens: juntar(lista), total: inicio.total, periodo });
        },
      });
      if (inicio.historico && !r.salvo)
        avisos.push("Parte do resultado não foi salva no histórico.");
      if (!r.retomada)
        avisos.push(
          "Parte dos leads não voltou para o agente. Confira se a migração 0112 foi aplicada e audite de novo.",
        );
      if (inicio.provedorIa === "claude" && r.provedor === "gemini")
        avisos.push(
          "O Claude ficou indisponível durante a auditoria; o restante foi avaliado pelo Gemini, no ritmo mais lento.",
        );
      if (r.desistiuPorLimite)
        avisos.push(
          "A IA continuou no limite de uso depois de várias esperas; as conversas que faltaram entraram pela prioridade dos sinais. Use “Reavaliar com IA as que faltaram” mais tarde.",
        );
      else if (r.parada)
        avisos.push(
          "Auditoria parada: as conversas que faltaram entraram pela prioridade dos sinais e podem ser reavaliadas com IA.",
        );
      setResultado({
        titulo: reavaliar
          ? `Reavaliação de ${dataHora(new Date().toISOString())} · período desde ${dataHora(inicio.inicio)}`
          : `Auditoria de ${dataHora(inicio.fim)} · desde ${dataHora(inicio.inicio)}`,
        itens: juntar(r.itens),
        total: reavaliar ? undefined : inicio.total,
        aviso: avisos.join(" "),
        periodo,
      });
      qc.invalidateQueries({ queryKey: ["mimo-agente-auditorias"] });
    } catch (e) {
      setErro(
        `${e instanceof Error ? e.message : "A auditoria falhou."}${parciais.length ? ` Resultado parcial: ${parciais.length} conversa(s) auditadas.` : ""}`,
      );
      if (parciais.length)
        setResultado({
          titulo: reavaliar
            ? "Reavaliação interrompida (parcial)"
            : "Auditoria interrompida (parcial)",
          itens: juntar(parciais),
          periodo,
        });
      qc.invalidateQueries({ queryKey: ["mimo-agente-auditorias"] });
    } finally {
      setExecutando(false);
      setAndamento(null);
      setParando(false);
    }
  };

  const abrirExecucao = async (id: string, criadaEm: string, periodo: Resultado["periodo"]) => {
    setErro("");
    setTodas(false);
    try {
      const itens = await itensAuditoriaAgenteMimo({ data: { auditoria: id } });
      setResultado({ titulo: `Auditoria salva de ${dataHora(criadaEm)}`, itens, periodo });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível abrir a auditoria.");
    }
  };

  const itens = resultado ? ordenarItensAuditoria(resultado.itens) : [];
  const resumo = resumoAuditoria(itens);
  const visiveis = todas ? itens : itens.filter(comOportunidadeAuditoria);
  const faltam = resultado?.itens.filter(faltaIaAuditoria) ?? [];
  const retomadas = itens.filter((i) => i.retomadaEm).length;
  const falhasTexto = textoFalhasAuditoria(resumo.falhasPor);

  return (
    <section className={cn(mimoCartao, "space-y-4")} aria-labelledby="auditoria-agente-titulo">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl space-y-1">
          <h2 id="auditoria-agente-titulo" className="flex items-center gap-2 font-semibold">
            <SearchCheck aria-hidden="true" className="size-5 text-primary" />
            Auditoria das conversas
          </h2>
          <p className="text-sm text-muted-foreground">
            Revisa todas as conversas com mensagem nos últimos 7 dias (horário de São Paulo) e
            aponta leads com chance de venda que ficaram sem atendimento da equipe. Todo lead ainda
            não qualificado nem desqualificado volta para o agente, que responde ou retoma a
            pergunta pendente até definir o lead (das 8h às 20h, uma mensagem a cada 2 minutos).
            Consome IA (uma avaliação por conversa
            sem resposta da equipe), no máximo{" "}
            {ritmoIa.porMinuto} por minuto para não tirar a cota do agente de atendimento
            {provedorIa === "claude"
              ? ": com muitas conversas leva alguns minutos."
              : ": com muitas conversas leva dezenas de minutos."}{" "}
            Mantenha a aba aberta.
          </p>
          {provedorIa && (
            <p className="text-sm">
              IA da auditoria: <strong>{ROTULOS_PROVEDOR_IA_AUDITORIA[provedorIa]}</strong>
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {executando ? (
            <Button
              variant="outline"
              disabled={parando}
              onClick={() => {
                parar.current = true;
                setParando(true);
              }}
            >
              {parando ? "Parando…" : "Parar"}
            </Button>
          ) : null}
          <Button disabled={executando} onClick={() => executar()}>
            {executando ? "Auditando…" : "Auditar últimos 7 dias"}
          </Button>
        </div>
      </div>
      {andamento && (
        <div role="status" className="space-y-1 text-sm">
          <p>
            Auditando {andamento.feitas} de {andamento.total} conversas · avaliadas pela IA:{" "}
            {andamento.avaliadasIa}
            {andamento.total > andamento.feitas
              ? ` · cerca de ${minutosRestantesAuditoria(andamento.total - andamento.feitas, andamento.provedor)} min restantes`
              : ""}
            …
          </p>
          {andamento.aguardandoLimite && (
            <p className="text-muted-foreground">
              IA no limite de uso, aguardando para continuar… (retoma em cerca de{" "}
              {andamento.aguardandoLimite.segundos} s; espera {andamento.aguardandoLimite.tentativa}
              )
            </p>
          )}
          {parando && (
            <p className="text-muted-foreground">
              Parando: as conversas que faltam entram pela prioridade dos sinais.
            </p>
          )}
        </div>
      )}
      {erro && (
        <MimoAviso tom="erro" role="alert">
          {erro}
        </MimoAviso>
      )}
      {resultado && (
        <div className="space-y-3">
          <h3 className="font-medium">{resultado.titulo}</h3>
          {resultado.aviso && <MimoAviso tom="atencao">{resultado.aviso}</MimoAviso>}
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MimoIndicador rotulo="Conversas auditadas" valor={resumo.auditadas} />
            <MimoIndicador rotulo="Com oportunidade" valor={resumo.comOportunidade} />
            <MimoIndicador rotulo="Oportunidade alta" valor={resumo.altas} />
            <MimoIndicador rotulo="Já com a equipe" valor={resumo.escaladas} />
          </dl>
          {retomadas > 0 && (
            <p className="text-sm">
              <strong>
                {retomadas === 1
                  ? "1 lead sem definição voltou para o agente."
                  : `${retomadas} leads sem definição voltaram para o agente.`}
              </strong>
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Avaliadas pela IA: {resumo.avaliadasModelo}
            {resumo.falhas
              ? ` · ${resumo.falhas} sem avaliação da IA (prioridade pelos sinais)${falhasTexto ? `: ${falhasTexto}` : ""}`
              : ""}
            . “Já com a equipe” conta as oportunidades encaminhadas em que ninguém respondeu depois
            da última mensagem do cliente.
          </p>
          {faltam.length > 0 && resultado.periodo && (
            <Button
              variant="outline"
              disabled={executando}
              onClick={() =>
                executar({
                  conversas: faltam.map((i) => i.conversaId),
                  periodo: resultado.periodo!,
                  anteriores: resultado.itens,
                })
              }
            >
              Reavaliar com IA as que faltaram ({faltam.length})
            </Button>
          )}
          {!visiveis.length && (
            <p className="text-sm text-muted-foreground">
              {itens.length
                ? "Nenhuma oportunidade pendente encontrada."
                : "Nenhuma conversa no período."}
            </p>
          )}
          {visiveis.map((i) => (
            <ItemAuditoriaCartao key={i.conversaId} item={i} ocupado={ocupado} assumir={assumir} />
          ))}
          {itens.length > 0 && (
            <Button variant="ghost" onClick={() => setTodas((v) => !v)}>
              {todas
                ? "Mostrar só oportunidades"
                : `Mostrar todas as ${itens.length} conversas auditadas`}
            </Button>
          )}
        </div>
      )}
      <MimoRecolhivel titulo="Auditorias anteriores">
        {historico.isPending && <p>Carregando…</p>}
        {historico.error && <p>{historico.error.message}</p>}
        {historico.data && !historico.data.disponivel && (
          <p>O histórico fica disponível depois que a migração 0079 for aplicada.</p>
        )}
        {historico.data?.disponivel && !historico.data.execucoes.length && (
          <p>Nenhuma auditoria salva.</p>
        )}
        {historico.data?.execucoes.map((e) => (
          <p key={e.id} className="flex flex-wrap items-center gap-2">
            <span>
              {dataHora(e.criadaEm)} · {e.resumo.auditadas} auditadas · {e.resumo.comOportunidade}{" "}
              com oportunidade ({e.resumo.altas} alta)
              {e.resumo.falhas ? ` · ${e.resumo.falhas} sem IA` : ""}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={executando}
              onClick={() =>
                abrirExecucao(e.id, e.criadaEm, { inicio: e.periodoInicio, fim: e.periodoFim })
              }
            >
              Ver
            </Button>
          </p>
        ))}
      </MimoRecolhivel>
    </section>
  );
}

function ItemAuditoriaCartao({
  item: i,
  ocupado,
  assumir,
}: {
  item: ItemAuditoria;
  ocupado: boolean;
  assumir: (conversa: string) => void;
}) {
  const op = i.oportunidade ? OPORTUNIDADE[i.oportunidade] : null;
  return (
    <article className="space-y-2 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="font-medium">{i.nome}</h4>
          <p className="text-sm text-muted-foreground">
            {i.telefone}
            {i.ultimaMensagemEm ? ` · última mensagem ${dataHora(i.ultimaMensagemEm)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {op ? <MimoSelo tom={op.tom}>{op.rotulo}</MimoSelo> : <MimoSelo>Sem avaliação</MimoSelo>}
          <MimoSelo>
            {i.retomadaEm
              ? `Agente retoma em ${dataHora(i.retomadaEm)}`
              : (ESTADO[i.estado] ?? i.estado)}
          </MimoSelo>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Situação:{" "}
        {i.motivoConversa ? i.motivoConversa.replaceAll("_", " ") : "sem motivo registrado"}
        {i.etapa ? ` · etapa do lead: ${i.etapa.replaceAll("_", " ")}` : ""}
      </p>
      {i.motivo && (
        <p className="text-sm">
          <strong>Avaliação:</strong> {i.motivo}
        </p>
      )}
      {i.proximaAcao && (
        <p className="text-sm">
          <strong>Próxima ação:</strong> {i.proximaAcao}
        </p>
      )}
      {(i.semModeloPor || i.avaliacao === "falha") && (
        <p className="text-sm text-muted-foreground">
          Não avaliada pela IA:{" "}
          {i.semModeloPor
            ? (SEM_MODELO[i.semModeloPor] ?? i.semModeloPor)
            : "motivo não registrado (auditoria anterior a esta versão)"}
          .
        </p>
      )}
      {i.sinais.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 text-xs">
          {i.sinais.map((s) => (
            <li key={s} className="rounded-full bg-muted px-2.5 py-1">
              {ROTULOS_SINAIS_AUDITORIA[s] ?? s}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {i.leadId && (
          <Button asChild variant="outline" size="sm">
            <Link to="/mimo/leads" search={{ lead: i.leadId }}>
              Abrir lead
            </Link>
          </Button>
        )}
        {i.estado !== "bloqueada" && (
          <Button
            variant="outline"
            size="sm"
            disabled={ocupado}
            onClick={() => assumir(i.conversaId)}
          >
            Assumir conversa
          </Button>
        )}
      </div>
      {i.mensagens.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-primary underline-offset-4 hover:underline">
            Últimas mensagens
          </summary>
          <div className="mt-2 flex max-h-72 flex-col gap-2 overflow-auto rounded-xl bg-muted/40 p-3">
            {i.mensagens.map((m, k) => (
              <p
                key={k}
                className={cn(
                  "max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2",
                  m.autor === "cliente" ? "self-start bg-card" : "self-end bg-secondary",
                )}
              >
                <strong>
                  {m.autor === "cliente" ? "Lead" : m.autor === "agente" ? "Agente" : "Equipe"}:
                </strong>{" "}
                {m.texto}
              </p>
            ))}
          </div>
        </details>
      )}
    </article>
  );
}
