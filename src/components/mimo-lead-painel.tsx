import { useRef } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, CalendarClock, ClipboardList } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { podeAbrirPagina, type PapelMimo } from "@/lib/mimo-acesso";
import { atualizarConsultasMimo } from "@/lib/mimo-cache";
import { exibirComercial, prazoRetorno, type FollowInput } from "@/lib/mimo-comercial";
import {
  abrirLeadComercialMimo,
  alterarFollowupMimo,
  followupsMimo,
} from "@/lib/mimo-comercial.functions";
import {
  ETAPAS,
  leadMimoSchema,
  leadParaInput,
  ORIGENS,
  PERFIS,
  podeEditarLead,
  QUALIFICACOES,
  type LeadMimoInput,
  type MimoLead,
} from "@/lib/mimo-leads";
import { gravarLeadMimo } from "@/lib/mimo-leads.functions";
import { PRIORIDADES, sugerirPrioridade, type Prioridade } from "@/lib/mimo-qualidade";
import { cn } from "@/lib/utils";
import { MimoAviso } from "./mimo-ui";

export type EtapaLead = LeadMimoInput["etapa"];
/** Exigem valor e data, ou motivo: entrar ou sair delas passa pelo cadastro. */
const etapasComCadastro = new Set<string>(["pedido_fechado", "perdido"]);
const retornos = [
  ["Amanhã", 1],
  ["3 dias", 3],
  ["1 semana", 7],
] as const;

export function responsavelDoLead(lead: MimoLead, membros: Record<string, string>) {
  return lead.responsavel_id
    ? (membros[lead.responsavel_id] ?? "Membro inativo")
    : "Sem responsável";
}

/** Ficha do lead como painel de ação. Usar com `key` do lead: erro e tentativa são de um lead só. */
export function PainelLeadMimo({
  id,
  className,
  lead,
  usuarioId,
  papel,
  membros,
  onCadastro,
  onFicha,
  onFollowups,
}: {
  id: string;
  className?: string;
  lead: MimoLead;
  usuarioId: string;
  papel: PapelMimo;
  membros: Record<string, string>;
  /** Abre o cadastro do lead já com a etapa escolhida, sem gravar. */
  onCadastro: (lead: MimoLead, etapa: EtapaLead) => void;
  onFicha: () => void;
  onFollowups: () => void;
}) {
  const client = useQueryClient();
  const abrir = useServerFn(abrirLeadComercialMimo);
  const gravar = useServerFn(gravarLeadMimo);
  const lerFollowups = useServerFn(followupsMimo);
  const salvarFollowup = useServerFn(alterarFollowupMimo);
  const podeEditar = podeEditarLead(papel, usuarioId, lead.responsavel_id);
  // isPending só vale no próximo desenho da tela; a trava segura o segundo clique imediato.
  const ocupado = useRef(false);
  const tentativa = useRef<FollowInput>(undefined);
  // No topo da tela, e não na ficha: o erro aparece mesmo se a pessoa já abriu outro lead.
  const avisarErro = (erro: Error) => {
    toast.error(`${lead.nome_empresa}: ${erro.message}`, { duration: 8_000 });
  };

  const mudarEtapa = useMutation({
    mutationFn: async (etapa: EtapaLead) => {
      // Cada mensagem do WhatsApp muda a versão do lead e a lista só se renova a cada minuto:
      // grava sobre o registro atual, sem desfazer o que outra pessoa editou nesse meio tempo.
      const atual = await abrir({ data: { id: lead.id } });
      // Fora do filtro da lista, a conversa segue aberta por esta consulta, sem perder o rascunho.
      const manterAberto = (etapa: string) =>
        client.setQueryData(["mimo-lead-atendimento", usuarioId, lead.id], { ...atual, etapa });
      if (atual.etapa !== lead.etapa) {
        manterAberto(atual.etapa);
        void atualizarConsultasMimo(client);
        const nome = ETAPAS[atual.etapa as EtapaLead] ?? atual.etapa;
        throw new Error(`A etapa deste lead já mudou para ${nome}. Confira antes de alterar.`);
      }
      const dados = { ...leadParaInput(atual), etapa };
      if (
        etapasComCadastro.has(etapa) ||
        etapasComCadastro.has(atual.etapa) ||
        !leadMimoSchema.safeParse(dados).success
      )
        return atual;
      await gravar({ data: dados });
      manterAberto(etapa);
      await atualizarConsultasMimo(client);
    },
    onError: avisarErro,
    onSettled: () => {
      ocupado.current = false;
    },
  });
  function escolherEtapa(etapa: EtapaLead) {
    if (ocupado.current || etapa === lead.etapa) return;
    ocupado.current = true;
    mudarEtapa.mutate(etapa, { onSuccess: (atual) => atual && onCadastro(atual, etapa) });
  }

  const followups = useQuery({
    queryKey: ["mimo-followups", usuarioId, lead.id],
    queryFn: () => lerFollowups({ data: { lead: lead.id } }),
    retry: false,
    refetchInterval: 30_000,
  });
  const agendar = useMutation({
    mutationFn: async (dados: FollowInput) => {
      // O agente e a equipe também marcam retornos: confere na hora para não criar um segundo.
      const { itens } = await lerFollowups({ data: { lead: lead.id } });
      if (itens?.some((f) => f.estado === "pendente")) return false;
      await salvarFollowup({ data: dados });
      return true;
    },
    onSuccess: (criado, { prazo }) => {
      tentativa.current = undefined;
      if (criado)
        toast.success(`${lead.nome_empresa}: retorno marcado para ${exibirComercial(prazo)}.`);
      else toast.info(`${lead.nome_empresa} já tinha um retorno marcado.`);
    },
    onError: avisarErro,
    // Também no erro: se a gravação chegou ao servidor, o retorno aparece no lugar dos botões.
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ["mimo-followups"] });
      ocupado.current = false;
    },
  });
  function marcarRetorno(dias: number) {
    if (ocupado.current) return;
    ocupado.current = true;
    const prazo = prazoRetorno(dias);
    // Repetir a mesma tentativa reenvia a mesma operação, e o servidor não cria dois retornos.
    if (tentativa.current?.prazo !== prazo)
      tentativa.current = {
        id: crypto.randomUUID(),
        lead_id: lead.id,
        versao: 0,
        operacao_id: crypto.randomUUID(),
        acao: "agendar",
        responsavel_id: usuarioId,
        prazo,
        observacao: "Retomar conversa no WhatsApp",
      };
    agendar.mutate(tentativa.current);
  }

  const gravando = mudarEtapa.isPending || agendar.isPending;
  const etapaVisivel =
    mudarEtapa.isPending &&
    !etapasComCadastro.has(mudarEtapa.variables) &&
    !etapasComCadastro.has(lead.etapa)
      ? mudarEtapa.variables
      : lead.etapa;
  const pendente = followups.data?.disponivel
    ? followups.data.itens.find((f) => f.estado === "pendente")
    : undefined;
  const sugestao = sugerirPrioridade(lead);
  const prioridade = lead.prioridade_revisada
    ? PRIORIDADES[lead.prioridade_revisada as Prioridade]
    : sugestao.tipo === "sugestao"
      ? PRIORIDADES[sugestao.nivel]
      : undefined;
  const dados = [
    ["Responsável", responsavelDoLead(lead, membros)],
    ["Perfil", PERFIS[lead.perfil as keyof typeof PERFIS]],
    ["Origem", ORIGENS[lead.origem as keyof typeof ORIGENS]],
    ["Qualificação", QUALIFICACOES[lead.qualificacao as keyof typeof QUALIFICACOES]],
    ["Prioridade", prioridade],
    [
      "Último contato",
      lead.ultimo_contato_whatsapp_em && exibirComercial(lead.ultimo_contato_whatsapp_em),
    ],
  ];

  return (
    <aside
      id={id}
      aria-label="Ficha do lead"
      className={cn("min-w-0 space-y-4 text-base", className)}
    >
      <header>
        <h3 className="font-semibold">Ficha do lead</h3>
        <p className="font-medium [overflow-wrap:anywhere]">{lead.nome_empresa}</p>
      </header>
      <div className="rounded-xl bg-accent p-3 text-accent-foreground">
        <h4 className="text-sm font-semibold">Próxima ação sugerida</h4>
        <p className="mt-1 font-medium">
          {sugestao.tipo === "sugestao"
            ? sugestao.proximaAcao
            : sugestao.tipo === "encerrado"
              ? sugestao.motivo
              : `Completar o cadastro. Falta informar: ${sugestao.faltam.join(", ")}.`}
        </p>
      </div>
      {podeAbrirPagina(papel, "/mimo/tira-pedido") && (
        <Button asChild className="w-full">
          <Link to="/mimo/tira-pedido" search={{ lead: lead.id }}>
            <ClipboardList aria-hidden="true" /> Montar pedido
          </Link>
        </Button>
      )}
      <section aria-labelledby={`${id}-etapa`} className="space-y-1.5">
        <h4 id={`${id}-etapa`} className="font-semibold">
          Etapa
        </h4>
        <div role="group" aria-labelledby={`${id}-etapa`} className="grid gap-0.5">
          {Object.entries(ETAPAS).map(([etapa, nome]) => {
            const atual = etapaVisivel === etapa;
            return (
              <button
                key={etapa}
                type="button"
                aria-pressed={atual}
                disabled={!podeEditar || gravando}
                onClick={() => escolherEtapa(etapa as EtapaLead)}
                className={cn(
                  "flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed motion-reduce:transition-none",
                  atual ? "bg-card font-semibold" : "hover:bg-card/70",
                  !podeEditar && "opacity-60",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-3 shrink-0 rounded-full border-2",
                    atual ? "border-primary bg-primary" : "border-muted-foreground",
                  )}
                />
                {nome}
              </button>
            );
          })}
        </div>
      </section>
      <section aria-labelledby={`${id}-retorno`} className="space-y-1.5">
        <h4 id={`${id}-retorno`} className="font-semibold">
          Agendar retorno
        </h4>
        {followups.isPending ? (
          <p role="status" className="text-sm text-muted-foreground">
            Consultando retornos…
          </p>
        ) : followups.isError ? (
          <MimoAviso tom="erro" role="alert" className="px-3 py-2 text-sm">
            Não foi possível consultar os retornos.{" "}
            <button type="button" className="underline" onClick={() => void followups.refetch()}>
              Tentar novamente
            </button>
          </MimoAviso>
        ) : !followups.data.disponivel ? (
          <p className="text-sm text-muted-foreground">{followups.data.motivo}</p>
        ) : pendente ? (
          <p>
            Retorno marcado para {exibirComercial(pendente.prazo)}.{" "}
            <button
              type="button"
              className="rounded font-medium underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={onFollowups}
            >
              Alterar em Follow-ups
            </button>
          </p>
        ) : (
          <div role="group" aria-labelledby={`${id}-retorno`} className="flex flex-wrap gap-1.5">
            {retornos.map(([nome, dias]) => (
              <Button
                key={dias}
                type="button"
                size="sm"
                variant="outline"
                disabled={!podeEditar || gravando}
                onClick={() => marcarRetorno(dias)}
              >
                {nome}
              </Button>
            ))}
          </div>
        )}
      </section>
      <section aria-labelledby={`${id}-dados`} className="space-y-3 border-t border-border pt-3">
        <h4 id={`${id}-dados`} className="font-semibold">
          Dados do lead
        </h4>
        <dl className="grid grid-cols-2 gap-x-2 gap-y-3">
          {dados.map(([rotulo, valor]) => (
            <div key={rotulo} className="min-w-0">
              <dt className="text-sm text-muted-foreground">{rotulo}</dt>
              <dd className="mt-0.5 font-medium [overflow-wrap:anywhere]">
                {valor || "Não informado"}
              </dd>
            </div>
          ))}
        </dl>
        {lead.observacoes?.trim() && (
          <details className="border-t border-border pt-3" open>
            <summary className="cursor-pointer rounded text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Observações
            </summary>
            <p className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
              {lead.observacoes}
            </p>
          </details>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="h-auto min-h-8 whitespace-normal text-left"
            onClick={onFicha}
          >
            Abrir ficha <ArrowUpRight aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-auto min-h-8 whitespace-normal text-left"
            onClick={onFollowups}
          >
            <CalendarClock aria-hidden="true" /> Follow-ups
          </Button>
        </div>
      </section>
    </aside>
  );
}
