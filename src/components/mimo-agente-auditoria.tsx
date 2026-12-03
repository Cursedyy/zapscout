import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SearchCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  LOTE_AUDITORIA_AGENTE,
  ROTULOS_SINAIS_AUDITORIA,
  TETO_AUDITORIA_AGENTE,
  comOportunidadeAuditoria,
  ordenarItensAuditoria,
  resumoAuditoria,
  type ItemAuditoria,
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
};
const dataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

type Resultado = {
  titulo: string;
  itens: ItemAuditoria[];
  total?: number;
  aviso?: string;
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
  const [progresso, setProgresso] = useState<{ feitas: number; total: number } | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [erro, setErro] = useState("");
  const [todas, setTodas] = useState(false);
  const historico = useQuery({
    queryKey: ["mimo-agente-auditorias"],
    queryFn: () => historicoAuditoriaAgenteMimo(),
  });

  const auditar = async () => {
    setExecutando(true);
    setErro("");
    setResultado(null);
    setTodas(false);
    const itens: ItemAuditoria[] = [];
    try {
      const inicio = await iniciarAuditoriaAgenteMimo();
      const avisos: string[] = [];
      if (inicio.total > inicio.conversas.length)
        avisos.push(
          `${inicio.total - inicio.conversas.length} conversa(s) ficaram de fora (limite de ${TETO_AUDITORIA_AGENTE} por auditoria; entram as mais recentes).`,
        );
      if (!inicio.leituraCompleta)
        avisos.push(
          "O período tem mais mensagens do que o limite de leitura; conversas mais antigas podem ter ficado de fora.",
        );
      if (!inicio.historico)
        avisos.push(
          "O histórico de auditorias só fica salvo depois que a migração 0079 for aplicada; este resultado vale só para agora.",
        );
      let salvou = inicio.historico;
      setProgresso({ feitas: 0, total: inicio.conversas.length });
      for (let i = 0; i < inicio.conversas.length; i += LOTE_AUDITORIA_AGENTE) {
        const lote = inicio.conversas.slice(i, i + LOTE_AUDITORIA_AGENTE);
        const chamar = () =>
          auditarLoteAgenteMimo({ data: { conversas: lote, auditoria: inicio.auditoria } });
        // One retry per batch; a second failure stops and keeps what was already audited.
        const r = await chamar().catch(() => chamar());
        itens.push(...r.itens);
        if (!r.salvo) salvou = false;
        setProgresso({
          feitas: Math.min(i + lote.length, inicio.conversas.length),
          total: inicio.conversas.length,
        });
        setResultado({ titulo: "Auditoria em andamento", itens: [...itens], total: inicio.total });
      }
      if (inicio.historico && !salvou)
        avisos.push("Parte do resultado não foi salva no histórico.");
      setResultado({
        titulo: `Auditoria de ${dataHora(inicio.fim)} · desde ${dataHora(inicio.inicio)}`,
        itens,
        total: inicio.total,
        aviso: avisos.join(" "),
      });
      qc.invalidateQueries({ queryKey: ["mimo-agente-auditorias"] });
    } catch (e) {
      setErro(
        `${e instanceof Error ? e.message : "A auditoria falhou."}${itens.length ? ` Resultado parcial: ${itens.length} conversa(s) auditadas.` : ""}`,
      );
      if (itens.length) setResultado({ titulo: "Auditoria interrompida (parcial)", itens });
    } finally {
      setExecutando(false);
      setProgresso(null);
    }
  };

  const abrirExecucao = async (id: string, criadaEm: string) => {
    setErro("");
    setTodas(false);
    try {
      const itens = await itensAuditoriaAgenteMimo({ data: { auditoria: id } });
      setResultado({ titulo: `Auditoria salva de ${dataHora(criadaEm)}`, itens });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível abrir a auditoria.");
    }
  };

  const itens = resultado ? ordenarItensAuditoria(resultado.itens) : [];
  const resumo = resumoAuditoria(itens);
  const visiveis = todas ? itens : itens.filter(comOportunidadeAuditoria);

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
            aponta leads com chance de venda que ficaram sem atendimento da equipe. Só leitura: não
            muda conversas nem leads e não envia mensagens. Consome IA (uma avaliação por conversa
            sem resposta da equipe, até {TETO_AUDITORIA_AGENTE} conversas).
          </p>
        </div>
        <Button disabled={executando} onClick={auditar}>
          {executando ? "Auditando…" : "Auditar últimos 7 dias"}
        </Button>
      </div>
      {progresso && (
        <p role="status" className="text-sm">
          Auditando {progresso.feitas} de {progresso.total} conversas…
        </p>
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
          <p className="text-xs text-muted-foreground">
            Avaliadas pela IA: {resumo.avaliadasModelo}
            {resumo.falhas
              ? ` · ${resumo.falhas} sem avaliação da IA (prioridade pelos sinais)`
              : ""}
            . “Já com a equipe” conta as oportunidades encaminhadas em que ninguém respondeu depois
            da última mensagem do cliente.
          </p>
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
            </span>
            <Button size="sm" variant="ghost" onClick={() => abrirExecucao(e.id, e.criadaEm)}>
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
          <MimoSelo>{ESTADO[i.estado] ?? i.estado}</MimoSelo>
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
      {i.semModeloPor && (
        <p className="text-sm text-muted-foreground">
          Não avaliada pela IA: {SEM_MODELO[i.semModeloPor] ?? i.semModeloPor}.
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
