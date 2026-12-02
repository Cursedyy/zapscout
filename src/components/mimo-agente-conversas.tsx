import { MessagesSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { rotulosCamposAgente, type ConfigAgente, type DadosAgente } from "@/lib/mimo-agente";
import { RespostaManualAgente, type MaterialPainelAgente } from "./mimo-agente-operacao";
import {
  MimoAviso,
  MimoIndicador,
  MimoRecolhivel,
  MimoSelo,
  mimoCartao,
  type MimoTom,
} from "./mimo-ui";

export type Conversa = {
  id: string;
  lead_id: string | null;
  telefone: string;
  nome_empresa: string | null;
  responsavel_id: string | null;
  estado: string;
  motivo: string;
  resumo: string;
  dados: DadosAgente;
  piloto: boolean;
  revisao_humana: string;
  qualificacao?: string | null;
  mensagens?: {
    direcao: string;
    texto: string;
    contato_em: string;
    referencia_anuncio?: { id: string; url: string } | null;
  }[];
  fila: {
    id: string;
    estado: string;
    motivo: string;
    geracoes: number;
    latencia_ms: number | null;
  }[];
};
export type Painel = {
  indicadores?: {
    filaHumana: number;
    incompletas: number;
    confirmadas: number;
    rejeitadas: number;
    pedidosHumano: number;
  };
  consumo?: {
    geracoes: number;
    geracoesPiloto: number;
    falhas: number;
    incertas: number;
    primeiraRespostaMs: number | null;
  };
  gestor: boolean;
  materiais: MaterialPainelAgente[];
  config: {
    revisao: number;
    rascunho: unknown;
    modo: string;
    publicada: number | null;
    testada: number | null;
  } | null;
  conversas: Conversa[];
  versoes: { versao: number; ator_id: string; created_at: string; config: ConfigAgente }[];
  historico: { id: string; acao: string; created_at: string; ator_id: string | null }[];
};
export type AcaoConversa = "assumir" | "pausar" | "devolver" | "revisar";

/** Handoffs where the lead's last message may have gone unanswered: the team must check and reply. */
const MOTIVOS_SEM_RESPOSTA = new Set([
  "envio_em_transito",
  "processamento_interrompido",
  "aceite_incerto",
  "falha_processamento",
]);
const ESTADOS: Record<string, { rotulo: string; tom: MimoTom }> = {
  agente: { rotulo: "Agente atendendo", tom: "ativo" },
  humano: { rotulo: "Com a equipe", tom: "atencao" },
  pausada: { rotulo: "Agente pausado", tom: "neutro" },
  bloqueada: { rotulo: "Bloqueada", tom: "erro" },
};
const segundos = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

interface ConversasAgenteProps {
  painel: Painel;
  ocupado: boolean;
  agir: (acao: AcaoConversa, extra: Record<string, unknown>) => void;
}

export function ConversasAgente({ painel: p, ocupado, agir }: ConversasAgenteProps) {
  return (
    <section className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {p.gestor
          ? "Conversas da empresa. Sem responsável: fila de distribuição do gestor."
          : "Somente conversas dos seus leads."}{" "}
        A revisão abaixo não muda a qualificação oficial do CRM.
      </p>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MimoIndicador rotulo="Fila humana" valor={p.indicadores?.filaHumana ?? 0} />
        <MimoIndicador rotulo="Coletas incompletas" valor={p.indicadores?.incompletas ?? 0} />
        <MimoIndicador rotulo="Revisões confirmadas" valor={p.indicadores?.confirmadas ?? 0} />
        <MimoIndicador rotulo="Revisões rejeitadas" valor={p.indicadores?.rejeitadas ?? 0} />
      </dl>
      <MimoRecolhivel titulo="Detalhes de uso e desempenho">
        <p className="text-muted-foreground">
          Produção: {p.consumo?.geracoes ?? 0} processamentos · Piloto:{" "}
          {p.consumo?.geracoesPiloto ?? 0} · Pedidos de humano: {p.indicadores?.pedidosHumano ?? 0}{" "}
          · Falhas: {p.consumo?.falhas ?? 0} · Envios incertos: {p.consumo?.incertas ?? 0} ·
          Primeira resposta média:{" "}
          {p.consumo?.primeiraRespostaMs == null
            ? "sem dados"
            : segundos(p.consumo.primeiraRespostaMs)}
        </p>
        <p className="text-xs text-muted-foreground">
          Indicadores de produção excluem o piloto. Lista: até 100 conversas recentes.
        </p>
      </MimoRecolhivel>
      {!p.conversas.length && (
        <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
          <div className="max-w-md">
            <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
              <MessagesSquare aria-hidden="true" className="size-6" />
            </div>
            <p className="text-sm text-muted-foreground">
              Nenhuma conversa elegível. O agente começa desativado.
            </p>
          </div>
        </div>
      )}
      {p.conversas.map((c) => (
        <CartaoConversa key={c.id} conversa={c} ocupado={ocupado} agir={agir} />
      ))}
      {p.gestor && (
        <MimoRecolhivel titulo="Histórico de alterações">
          {p.historico.map((h) => (
            <p key={h.id}>
              {new Date(h.created_at).toLocaleString("pt-BR")} · {h.acao} · {h.ator_id ?? "sistema"}
            </p>
          ))}
        </MimoRecolhivel>
      )}
    </section>
  );
}

function CartaoConversa({
  conversa: c,
  ocupado,
  agir,
}: {
  conversa: Conversa;
  ocupado: boolean;
  agir: ConversasAgenteProps["agir"];
}) {
  const estado = ESTADOS[c.estado] ?? { rotulo: c.estado, tom: "neutro" as const };
  return (
    <article className={cn(mimoCartao, "space-y-4")}>
      {c.estado === "humano" && MOTIVOS_SEM_RESPOSTA.has(c.motivo) && (
        <MimoAviso tom="atencao" role="alert" className="font-medium">
          Lead sem resposta automática: o envio do agente foi interrompido ou não foi confirmado.
          Confira no WhatsApp se a última mensagem chegou e responda manualmente.
        </MimoAviso>
      )}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg">{c.nome_empresa || c.telefone}</h2>
          <p className="text-sm text-muted-foreground">
            {c.responsavel_id
              ? "Vendedor responsável preservado"
              : "Fila de distribuição do gestor"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {c.piloto && <MimoSelo>Piloto interno</MimoSelo>}
          <MimoSelo tom={estado.tom}>{estado.rotulo}</MimoSelo>
          {c.qualificacao === "qualificado" && <MimoSelo tom="ativo">Qualificado</MimoSelo>}
          {c.qualificacao === "nao_qualificado" && <MimoSelo tom="erro">Desqualificado</MimoSelo>}
        </div>
      </div>
      <div className="space-y-1 text-sm">
        <p>{c.resumo || "Coleta em andamento"}</p>
        <p className="text-muted-foreground">
          Situação:{" "}
          {c.motivo === "sem_resposta_apos_followup"
            ? "Sem resposta há pelo menos 48 h após o follow-up"
            : c.motivo.replaceAll("_", " ") || "coletando"}
          . Revisão da pré-qualificação: {c.revisao_humana}. A qualificação oficial é feita no CRM.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {Object.entries(c.dados).map(
          ([k, d]) =>
            d && (
              <div key={k} className="rounded-xl bg-muted/60 px-4 py-3 text-sm">
                <p className="text-xs text-muted-foreground">
                  {rotulosCamposAgente[k as keyof typeof rotulosCamposAgente]}
                </p>
                <p className="font-medium">{d.valor}</p>
                <p className="text-muted-foreground">“{d.evidencia}”</p>
              </div>
            ),
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={ocupado}
          onClick={() => agir("assumir", { conversa: c.id })}
        >
          Assumir conversa
        </Button>
        <Button
          variant="outline"
          disabled={ocupado}
          onClick={() => agir("pausar", { conversa: c.id })}
        >
          Pausar agente
        </Button>
        <Button
          variant="outline"
          disabled={ocupado || c.estado === "bloqueada"}
          onClick={() => agir("devolver", { conversa: c.id })}
        >
          Devolver ao agente
        </Button>
        <Button
          variant="ghost"
          onClick={() => agir("revisar", { conversa: c.id, revisaoHumana: "confirmada" })}
        >
          Confirmar pré-qualificação
        </Button>
        <Button
          variant="ghost"
          onClick={() => agir("revisar", { conversa: c.id, revisaoHumana: "rejeitada" })}
        >
          Rejeitar pré-qualificação
        </Button>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-primary underline-offset-4 hover:underline">
          Mensagens
        </summary>
        <div className="mt-2 flex max-h-80 flex-col gap-2 overflow-auto rounded-xl bg-muted/40 p-3">
          {c.mensagens?.map((m, i) => {
            const recebida = m.direcao === "recebida";
            return (
              <p
                key={i}
                className={cn(
                  "max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2",
                  recebida ? "self-start bg-card" : "self-end bg-secondary",
                )}
              >
                <strong>{recebida ? "Lead" : "Atendimento"}:</strong> {m.texto}
                {m.referencia_anuncio && (
                  <span className="block text-xs text-muted-foreground">
                    Referência de anúncio recebida: {m.referencia_anuncio.id}
                  </span>
                )}
              </p>
            );
          })}
        </div>
      </details>
      <RespostaManualAgente conversa={c.id} />
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer underline-offset-4 hover:underline">
          Processamento e falhas
        </summary>
        <div className="mt-2 space-y-1">
          {c.fila.map((f) => (
            <p key={f.id}>
              {f.estado} · {f.motivo} · {f.geracoes} processamento ·{" "}
              {f.latencia_ms === null ? "aguardando" : segundos(f.latencia_ms)}
            </p>
          ))}
        </div>
      </details>
    </article>
  );
}
