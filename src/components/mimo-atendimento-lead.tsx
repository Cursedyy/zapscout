import { lazy, Suspense, useId, useState } from "react";
import { MessageCircle, PanelRight, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { PapelMimo } from "@/lib/mimo-acesso";
import { ETAPAS, telefoneLegivel, type MimoLead } from "@/lib/mimo-leads";
import { cn } from "@/lib/utils";
import { PainelLeadMimo, responsavelDoLead, type EtapaLead } from "./mimo-lead-painel";
import { MimoAviso, MimoSelo, type MimoTom } from "./mimo-ui";

export const carregarChatAtendimento = () => import("./mimo-whatsapp-lead");
const Chat = lazy(() =>
  carregarChatAtendimento().then((module) => ({ default: module.WhatsAppLeadMimo })),
);
const diaContato = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "short",
  timeZone: "America/Sao_Paulo",
});
const horaContato = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});
const dataContato = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });
/** Hora do contato, se foi hoje em São Paulo; senão, o dia. */
export function quandoContato(iso: string, agora = new Date()) {
  const data = new Date(iso);
  const hoje = dataContato.format(data) === dataContato.format(agora);
  return (hoje ? horaContato : diaContato).format(data);
}

const etapasAtivas = new Set(["contato_realizado", "em_negociacao"]);
const etapasFinais = new Set(["pedido_fechado", "perdido"]);
const etiquetasQualificacao: Record<string, { texto: string; tom: MimoTom } | null> = {
  qualificado: { texto: "Qualificado", tom: "ativo" },
  nao_qualificado: { texto: "Desqualificado", tom: "erro" },
  pendente: null,
};
const gruposEntrada = [
  {
    titulo: "Novos qualificados",
    inclui: (lead: MimoLead) => lead.etapa === "novo" && lead.qualificacao === "qualificado",
  },
  {
    titulo: "Novos em triagem",
    inclui: (lead: MimoLead) => lead.etapa === "novo" && lead.qualificacao === "pendente",
  },
  {
    titulo: "Não qualificados",
    inclui: (lead: MimoLead) => lead.etapa === "novo" && lead.qualificacao === "nao_qualificado",
  },
  { titulo: "Em atendimento", inclui: (lead: MimoLead) => etapasAtivas.has(lead.etapa) },
  { titulo: "Encerrados", inclui: (lead: MimoLead) => etapasFinais.has(lead.etapa) },
];

export function ListaAtendimentoMimo({
  leads,
  membros,
  funil,
  selecionado,
  onSelect,
  onPrepare,
}: {
  leads: MimoLead[];
  membros: Record<string, string>;
  funil: boolean;
  selecionado?: string;
  onSelect: (id: string) => void;
  onPrepare: (id: string) => void;
}) {
  if (!leads.length) {
    return (
      <div className="m-3 grid min-h-44 place-content-center justify-items-center gap-3 rounded-2xl border border-dashed border-border bg-card/60 px-4 text-center text-base text-muted-foreground">
        <span className="grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
          <Users className="size-6" aria-hidden="true" />
        </span>
        <p>Nenhum lead encontrado</p>
      </div>
    );
  }
  const grupos = funil
    ? Object.entries(ETAPAS).map(([etapa, titulo]) => ({
        titulo,
        inclui: (lead: MimoLead) => lead.etapa === etapa,
      }))
    : gruposEntrada;

  return (
    <div
      className={cn(
        "min-w-0",
        funil
          ? "grid grid-cols-[repeat(5,minmax(10.5rem,1fr))] gap-2.5 overflow-x-auto px-3 pb-4"
          : "max-h-[min(65dvh,38rem)] overflow-y-auto overscroll-contain lg:max-h-none lg:min-h-0 lg:flex-1",
      )}
    >
      {grupos.map(({ titulo, inclui }) => {
        const itens = leads.filter(inclui);
        if (!funil && !itens.length) return null;
        return (
          <section
            key={titulo}
            aria-label={titulo}
            className={cn("min-w-0", funil && "rounded-xl border border-border bg-muted/40 p-2")}
          >
            <h3
              className={cn(
                "flex items-center justify-between gap-1 text-sm font-semibold text-foreground",
                funil ? "mb-2 px-1" : "px-4 pb-1.5 pt-3",
              )}
            >
              {titulo}
              <span className="rounded-full bg-card px-1.5 py-0.5 tabular-nums text-muted-foreground">
                {itens.length}
              </span>
            </h3>
            {itens.length ? (
              <ul
                className={
                  funil
                    ? "max-h-56 space-y-1.5 overflow-y-auto overscroll-contain"
                    : "divide-y divide-border/60 border-y border-border/60"
                }
              >
                {itens.map((lead) => {
                  const atual = selecionado === lead.id;
                  const etiqueta = etiquetasQualificacao[lead.qualificacao];
                  // Do WhatsApp vêm dois nomes iguais ou, sem nome no perfil, o número na empresa.
                  const empresa = lead.nome_empresa.trim().toLowerCase();
                  const contato = lead.nome_contato.trim();
                  const telefone = lead.telefone_normalizado || lead.telefone;
                  const detalhe =
                    contato && contato.toLowerCase() !== empresa
                      ? contato
                      : telefone && telefone !== empresa
                        ? telefoneLegivel(telefone)
                        : responsavelDoLead(lead, membros);
                  return (
                    <li key={lead.id}>
                      <button
                        type="button"
                        aria-pressed={atual}
                        onClick={() => onSelect(lead.id)}
                        onPointerEnter={(e) => {
                          if (e.pointerType === "mouse") onPrepare(lead.id);
                        }}
                        onFocus={() => onPrepare(lead.id)}
                        className={cn(
                          "w-full px-2.5 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                          funil ? "rounded-xl border" : "flex items-center gap-3 px-4 ring-inset",
                          atual
                            ? "border-primary/50 bg-accent text-accent-foreground"
                            : "border-border bg-card hover:bg-muted/55",
                        )}
                      >
                        {!funil && (
                          <span
                            aria-hidden="true"
                            className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary font-display text-secondary-foreground"
                          >
                            {[...(lead.nome_contato || lead.nome_empresa).trim()][0]?.toUpperCase()}
                          </span>
                        )}
                        <span className="block min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className="min-w-0 truncate text-base font-semibold">
                              {lead.nome_empresa}
                            </span>
                            {!funil && lead.ultimo_contato_whatsapp_em && (
                              <time
                                className="shrink-0 text-xs text-muted-foreground"
                                dateTime={lead.ultimo_contato_whatsapp_em}
                              >
                                {quandoContato(lead.ultimo_contato_whatsapp_em)}
                              </time>
                            )}
                          </span>
                          <span
                            className={cn(
                              "mt-0.5 flex items-center justify-between gap-2",
                              funil && "flex-wrap",
                            )}
                          >
                            <span className="min-w-0 truncate text-sm text-muted-foreground">
                              {detalhe}
                            </span>
                            {etiqueta && (
                              <MimoSelo tom={etiqueta.tom} className="shrink-0 px-2 py-0.5">
                                {etiqueta.texto}
                              </MimoSelo>
                            )}
                          </span>
                          {funil && (
                            <span className="mt-2 block truncate text-sm text-muted-foreground">
                              {responsavelDoLead(lead, membros)}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-1 py-2 text-sm text-muted-foreground">Nenhum lead</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

export function EspacoConversaMimo({
  lead,
  usuarioId,
  papel,
  membros,
  carregando,
  erro,
  alturaTotal,
  onRetry,
  onCadastro,
  onMontarPedido,
  onFicha,
  onFollowups,
}: {
  lead?: MimoLead;
  usuarioId: string;
  papel: PapelMimo;
  membros: Record<string, string>;
  carregando: boolean;
  erro: boolean;
  /** No computador, ocupa a altura do espaço em volta em vez da altura fixa. */
  alturaTotal: boolean;
  onRetry: () => void;
  onCadastro: (lead: MimoLead, etapa: EtapaLead) => void;
  onMontarPedido: (lead: MimoLead) => void;
  onFicha: () => void;
  onFollowups: () => void;
}) {
  const [fichaAberta, setFichaAberta] = useState(true);
  const fichaId = useId();
  if (!lead) {
    return (
      <div className="grid min-h-56 place-content-center justify-items-center gap-3 p-5 text-center text-base text-muted-foreground lg:min-h-96">
        {carregando ? (
          <p role="status">Carregando lead…</p>
        ) : erro ? (
          <>
            <MimoAviso tom="erro" role="alert">
              Não foi possível abrir este lead.
            </MimoAviso>
            <Button variant="outline" size="sm" onClick={onRetry}>
              Tentar novamente
            </Button>
          </>
        ) : (
          <>
            <span className="grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
              <MessageCircle className="size-6" aria-hidden="true" />
            </span>
            <p>Selecione um lead para abrir o chat e a ficha.</p>
          </>
        )}
      </div>
    );
  }
  return (
    <div
      className={cn(
        "grid min-w-0 content-start items-start gap-3 p-3",
        alturaTotal || !fichaAberta
          ? "max-lg:@min-[38rem]:grid-cols-[minmax(0,1fr)_minmax(11rem,0.53fr)]"
          : "@min-[38rem]:grid-cols-[minmax(0,1fr)_minmax(11rem,0.53fr)]",
        alturaTotal &&
          "lg:h-full lg:grid-rows-[minmax(0,1fr)] lg:content-stretch lg:items-stretch lg:gap-0 lg:p-0",
        alturaTotal && fichaAberta && "lg:grid-cols-[minmax(0,1fr)_clamp(14rem,36%,21.875rem)]",
      )}
    >
      <Suspense
        fallback={
          <Skeleton
            role="status"
            aria-label="Carregando conversa"
            className={cn("min-h-80 w-full rounded-xl", alturaTotal && "lg:h-full lg:rounded-none")}
          />
        }
      >
        <Chat
          key={`${usuarioId}:${lead.id}`}
          leadId={lead.id}
          usuarioId={usuarioId}
          empresaId={lead.empresa_id}
          telefone={lead.telefone}
          contato={lead.nome_contato || lead.nome_empresa}
          nomeContato={lead.nome_contato}
          nomeEmpresa={lead.nome_empresa}
          incorporado
          alturaTotal={alturaTotal}
          acoes={
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="max-lg:hidden"
              aria-expanded={fichaAberta}
              aria-controls={fichaId}
              title={fichaAberta ? "Fechar ficha" : "Ver ficha"}
              onClick={() => setFichaAberta((aberta) => !aberta)}
            >
              <PanelRight aria-hidden="true" />
              <span className="@max-[30rem]:sr-only">
                {fichaAberta ? "Fechar ficha" : "Ver ficha"}
              </span>
            </Button>
          }
        />
      </Suspense>
      <PainelLeadMimo
        key={lead.id}
        id={fichaId}
        className={cn(
          "self-start rounded-2xl border border-border bg-background p-3.5",
          alturaTotal &&
            "lg:min-h-0 lg:self-stretch lg:overflow-y-auto lg:overscroll-contain lg:rounded-none lg:border-0 lg:border-l",
          !fichaAberta && "lg:hidden",
        )}
        lead={lead}
        usuarioId={usuarioId}
        papel={papel}
        membros={membros}
        onCadastro={onCadastro}
        onMontarPedido={() => onMontarPedido(lead)}
        onFicha={onFicha}
        onFollowups={onFollowups}
      />
    </div>
  );
}
