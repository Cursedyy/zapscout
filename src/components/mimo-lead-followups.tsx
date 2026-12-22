import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { alterarFollowupMimo, followupsMimo } from "@/lib/mimo-comercial.functions";
import {
  categoriaFollow,
  contagensFollow,
  exibirComercial,
  followSchema,
  isoComercial,
  localComercial,
  type Follow,
  type FollowInput,
} from "@/lib/mimo-comercial";
import { ehVisita, notaVisita, observacaoVisita } from "@/lib/mimo-sales-performance";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { CalendarPlus, Check, MessageCircle, RefreshCw, Video, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MimoLead } from "@/lib/mimo-leads";
import { MimoAviso, MimoIndicador, MimoRecolhivel, MimoSelo } from "./mimo-ui";
const rotulosFiltro = {
  pendente: "Pendentes",
  atrasados: "Atrasados",
  hoje: "Hoje",
  proximos: "Próximos",
  concluido: "Concluídos",
  cancelado: "Cancelados",
  todos: "Todos",
};
const categoriasFila = ["atrasados", "hoje", "proximos", "concluido", "cancelado"] as const;
const tamanhoFila = 40;
const TITULOS_FOLLOW: Record<FollowInput["acao"], string> = {
  agendar: "Agendar follow-up",
  reagendar: "Reagendar follow-up",
  concluir: "Concluir follow-up",
  cancelar: "Cancelar follow-up",
};
const TITULOS_VISITA: Record<FollowInput["acao"], string> = {
  agendar: "Agendar visita online",
  reagendar: "Reagendar visita online",
  concluir: "Visita online realizada",
  cancelar: "Visita online não realizada",
};
type Props = {
  usuarioId: string;
  leadId?: string;
  membros: Record<string, string>;
  onOpen?: (id: string) => void;
  podeEditar?: boolean;
  fila?: {
    leads: Pick<MimoLead, "id" | "nome_empresa">[];
    selecionado?: string;
    preparar: (id: string) => void;
  };
};

export function FollowupsLeadMimo({
  usuarioId,
  leadId,
  membros,
  onOpen,
  podeEditar = true,
  fila,
}: Props) {
  const ler = useServerFn(followupsMimo);
  const salvar = useServerFn(alterarFollowupMimo);
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["mimo-followups", usuarioId, leadId ?? "painel"],
    queryFn: () => ler({ data: { lead: leadId } }),
    retry: false,
    refetchInterval: 30_000,
  });
  const [agora, setAgora] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = setInterval(() => setAgora(new Date().toISOString()), 60000);
    return () => clearInterval(timer);
  }, []);
  const [filtro, setFiltro] = useState("pendente");
  const [responsavel, setResponsavel] = useState("todos");
  const [limiteFila, setLimiteFila] = useState(tamanhoFila);
  const [edicao, setEdicao] = useState<{
    item: Follow | null;
    acao: FollowInput["acao"];
    id: string;
    op: string;
    visita: boolean;
  } | null>(null);
  const [local, setLocal] = useState("");
  const [obs, setObs] = useState("");
  const [resp, setResp] = useState(usuarioId);
  const [erro, setErro] = useState("");
  const ocupado = useRef(false);
  const tentativa = useRef<FollowInput | null>(null);
  const mutation = useMutation({
    mutationFn: (data: FollowInput) => salvar({ data }),
    onSuccess: () => {
      setEdicao(null);
      setErro("");
      tentativa.current = null;
      void client.invalidateQueries({ queryKey: ["mimo-followups"] });
    },
    onError: (e) => setErro(e.message),
    onSettled: () => {
      ocupado.current = false;
    },
  });
  const abrir = (
    acao: FollowInput["acao"],
    item: Follow | null,
    visita = !!item && ehVisita(item.observacao),
  ) => {
    tentativa.current = null;
    setEdicao({ acao, item, id: item?.id ?? crypto.randomUUID(), op: crypto.randomUUID(), visita });
    setLocal(item ? localComercial(item.prazo) : "");
    setObs(!item ? "" : visita ? notaVisita(item.observacao) : item.observacao);
    setResp(item?.responsavel_id ?? usuarioId);
    setErro("");
  };
  const dados = q.data?.disponivel ? q.data : null;
  const itens = dados?.itens ?? [];
  const counts = contagensFollow(itens, agora);
  const filtrados = itens.filter((f) => {
    const c = categoriaFollow(f, agora);
    return (
      (filtro === "todos" || (filtro === "pendente" ? f.estado === "pendente" : c === filtro)) &&
      (responsavel === "todos" || f.responsavel_id === responsavel)
    );
  });
  const nomes = new Map(fila?.leads.map((lead) => [lead.id, lead.nome_empresa]));
  const visiveis = fila ? filtrados.slice(0, limiteFila) : filtrados;
  const grupos = fila
    ? categoriasFila
        .map((categoria) => ({
          titulo: rotulosFiltro[categoria],
          itens: visiveis.filter((f) => categoriaFollow(f, agora) === categoria),
        }))
        .filter((grupo) => grupo.itens.length)
    : [{ titulo: "", itens: visiveis }];

  async function revisarVersao() {
    const r = await q.refetch();
    if (r.data?.disponivel && edicao) {
      const atual = r.data.itens.find((f) => f.id === edicao.id);
      if (atual?.estado === "pendente") {
        setEdicao({ ...edicao, item: atual, op: crypto.randomUUID() });
        tentativa.current = null;
        setErro("Versão atual carregada. Revise os campos preservados antes de salvar.");
      } else
        setErro(
          "Este agendamento foi encerrado ou não está mais acessível. Sua edição permanece disponível para consulta.",
        );
    }
  }
  function enviar() {
    if (!edicao || ocupado.current || !dados) return;
    try {
      const data = followSchema.parse({
        id: edicao.id,
        lead_id: leadId ?? edicao.item?.lead_id,
        versao: edicao.item?.versao ?? 0,
        operacao_id: edicao.op,
        acao: edicao.acao,
        responsavel_id: resp,
        prazo: isoComercial(local),
        observacao: edicao.visita ? observacaoVisita(obs) : obs,
      });
      // Keep the operation ID for identical retries, use a new one for edited input.
      if (
        tentativa.current &&
        JSON.stringify({ ...data, operacao_id: "" }) !==
          JSON.stringify({ ...tentativa.current, operacao_id: "" })
      )
        data.operacao_id = crypto.randomUUID();
      tentativa.current = data;
      ocupado.current = true;
      setErro("");
      mutation.mutate(data);
    } catch (e) {
      setErro(
        e instanceof Error && "issues" in e
          ? "Confira data, observação e responsável."
          : e instanceof Error
            ? e.message
            : "Confira os campos.",
      );
    }
  }
  const rotuloContagem = { atrasados: "Atrasados", hoje: "Hoje", proximos: "Próximos" } as const;
  return (
    <section className={cn("space-y-4", fila ? "p-3" : "border-t border-border py-5")}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={cn("font-semibold", !fila && "text-lg")}>
          {fila ? "Próximas ações" : "Follow-ups internos"}
        </h2>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Atualizar follow-ups"
            disabled={q.isFetching || mutation.isPending}
            onClick={() => void q.refetch()}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
          {leadId && podeEditar && (
            <>
              <Button
                variant="outline"
                disabled={!dados || mutation.isPending}
                onClick={() => abrir("agendar", null, true)}
              >
                <Video aria-hidden="true" />
                Agendar visita online
              </Button>
              <Button
                disabled={!dados || mutation.isPending}
                onClick={() => abrir("agendar", null)}
              >
                <CalendarPlus aria-hidden="true" />
                Agendar
              </Button>
            </>
          )}
        </div>
      </header>
      {!fila && (
        <p className="text-base text-muted-foreground">
          Lembretes internos para acompanhar o próximo passo de cada lead.
        </p>
      )}
      {q.isPending ? (
        <p role="status" className="text-base text-muted-foreground">
          Consultando follow-ups…
        </p>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          Pendências não apuradas. Não foi possível consultar os follow-ups.{" "}
          <Button variant="link" onClick={() => void q.refetch()}>
            Tentar novamente
          </Button>
        </MimoAviso>
      ) : q.data && !q.data.disponivel ? (
        <MimoAviso tom="atencao" role="alert">
          {q.data.motivo}
        </MimoAviso>
      ) : (
        <>
          {fila ? (
            <dl className="grid grid-cols-3 gap-2 border-y border-border py-3">
              {(["atrasados", "hoje", "proximos"] as const).map((k) => (
                <div key={k} className="min-w-0">
                  <dt className="truncate text-sm text-muted-foreground">{rotuloContagem[k]}</dt>
                  <dd className="font-display text-xl tabular-nums">{counts[k]}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <dl className="grid gap-3 sm:grid-cols-3">
              {(["atrasados", "hoje", "proximos"] as const).map((k) => (
                <MimoIndicador key={k} rotulo={rotuloContagem[k]} valor={counts[k]} />
              ))}
            </dl>
          )}
          <div className="flex flex-wrap gap-3">
            <Select
              value={filtro}
              onValueChange={(value) => {
                setFiltro(value);
                setLimiteFila(tamanhoFila);
              }}
            >
              <SelectTrigger aria-label="Filtrar follow-ups" className="w-full max-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(rotulosFiltro).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={responsavel}
              onValueChange={(value) => {
                setResponsavel(value);
                setLimiteFila(tamanhoFila);
              }}
            >
              <SelectTrigger aria-label="Responsável dos follow-ups" className="w-full max-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os responsáveis</SelectItem>
                {Object.entries(membros).map(([id, n]) => (
                  <SelectItem key={id} value={id}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!filtrados.length && (
            <p className="rounded-xl border border-dashed border-border bg-card/60 px-4 py-6 text-center text-base text-muted-foreground">
              Nenhum follow-up neste filtro.
            </p>
          )}
          <div
            className={cn(
              "space-y-4",
              fila && "max-h-[min(60dvh,34rem)] overflow-y-auto overscroll-contain p-0.5",
            )}
          >
            {grupos.map(({ titulo, itens }) => (
              <section key={titulo || "followups"} aria-label={titulo || "Agendamentos"}>
                {titulo && <h3 className="mb-2 text-sm font-semibold">{titulo}</h3>}
                <ol className={fila ? "space-y-2" : "space-y-3"}>
                  {itens.map((f) => {
                    const responsavel = membros[f.responsavel_id] ?? "Responsável inativo";
                    const visita = ehVisita(f.observacao);
                    const estado =
                      f.estado === "pendente"
                        ? "Pendente"
                        : f.estado === "concluido"
                          ? visita
                            ? "Realizada"
                            : "Concluído"
                          : visita
                            ? "Não realizada"
                            : "Cancelado";
                    if (fila && onOpen) {
                      const nome = nomes.get(f.lead_id);
                      const selecionado = fila.selecionado === f.lead_id;
                      return (
                        <li key={f.id}>
                          <button
                            type="button"
                            aria-pressed={selecionado}
                            onClick={() => onOpen(f.lead_id)}
                            onPointerEnter={(e) => {
                              if (e.pointerType === "mouse") fila.preparar(f.lead_id);
                            }}
                            onFocus={() => fila.preparar(f.lead_id)}
                            className={cn(
                              "grid w-full gap-1 rounded-xl border px-2.5 py-2 text-left text-base outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                              selecionado
                                ? "border-primary/50 bg-accent"
                                : "border-border bg-card hover:bg-muted/60",
                            )}
                          >
                            <span className="flex items-center justify-between gap-2 text-sm font-medium">
                              <time dateTime={f.prazo}>{exibirComercial(f.prazo)}</time>
                              <MessageCircle
                                className="size-4 shrink-0 text-primary"
                                aria-hidden="true"
                              />
                            </span>
                            {nome && (
                              <span className="font-semibold [overflow-wrap:anywhere]">{nome}</span>
                            )}
                            <span className="line-clamp-3 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
                              {f.observacao}
                            </span>
                            <span className="text-sm text-muted-foreground">
                              {responsavel}
                              {f.origem === "ia" && " · Agendado pela IA"}
                            </span>
                            <span className="sr-only">
                              Abrir conversa{nome ? ` com ${nome}` : ""}
                            </span>
                          </button>
                        </li>
                      );
                    }
                    return (
                      <li
                        key={f.id}
                        className="rounded-xl border border-border bg-card px-4 py-3 text-base"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="flex flex-wrap items-center gap-2 font-medium">
                            {exibirComercial(f.prazo)}
                            <MimoSelo
                              tom={
                                f.estado === "pendente"
                                  ? "atencao"
                                  : f.estado === "concluido"
                                    ? "ativo"
                                    : "neutro"
                              }
                            >
                              {estado}
                            </MimoSelo>
                          </p>
                          {onOpen && (
                            <Button variant="link" onClick={() => onOpen(f.lead_id)}>
                              Abrir lead
                            </Button>
                          )}
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words">{f.observacao}</p>
                        <p className="text-muted-foreground">
                          {responsavel}
                          {f.origem === "ia" && " · Agendado pela IA"}
                        </p>
                        {leadId && podeEditar && f.estado === "pendente" && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={mutation.isPending}
                              onClick={() => abrir("concluir", f)}
                            >
                              <Check aria-hidden="true" />
                              {visita ? "Realizada" : "Concluir"}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={mutation.isPending}
                              onClick={() => abrir("reagendar", f)}
                            >
                              <CalendarPlus aria-hidden="true" />
                              Reagendar
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={mutation.isPending}
                              onClick={() => abrir("cancelar", f)}
                            >
                              <X aria-hidden="true" />
                              {visita ? "Não realizada" : "Cancelar"}
                            </Button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
            {fila && filtrados.length > limiteFila && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setLimiteFila((atual) => atual + tamanhoFila)}
              >
                Mostrar mais retornos
              </Button>
            )}
          </div>
        </>
      )}
      {edicao && (
        <form
          className="space-y-3 rounded-xl bg-muted/60 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            enviar();
          }}
        >
          <h3 className="font-medium">
            {(edicao.visita ? TITULOS_VISITA : TITULOS_FOLLOW)[edicao.acao]}
          </h3>
          <fieldset disabled={mutation.isPending} className="space-y-3">
            <label className="grid gap-1 text-base">
              Data e hora · America/Sao_Paulo
              <Input
                aria-label="Data e hora do follow-up"
                type="datetime-local"
                required
                value={local}
                disabled={edicao.acao === "concluir" || edicao.acao === "cancelar"}
                onChange={(e) => setLocal(e.target.value)}
              />
            </label>
            <Select
              value={resp}
              onValueChange={setResp}
              disabled={edicao.acao === "concluir" || edicao.acao === "cancelar"}
            >
              <SelectTrigger aria-label="Responsável autorizado">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(membros).map(([id, n]) => (
                  <SelectItem key={id} value={id}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label className="grid gap-1 text-base">
              {edicao.visita ? "Observação (opcional)" : "Observação"}
              <Textarea
                aria-label="Observação do follow-up"
                required={!edicao.visita}
                maxLength={edicao.visita ? 480 : 500}
                value={obs}
                onChange={(e) => setObs(e.target.value)}
              />
            </label>
          </fieldset>
          {erro && (
            <MimoAviso tom="erro" role="alert">
              {erro}
            </MimoAviso>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={mutation.isPending || !dados}>
              {mutation.isPending
                ? "Salvando…"
                : edicao.visita
                  ? "Salvar visita"
                  : "Salvar follow-up"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => setEdicao(null)}
            >
              Fechar edição
            </Button>
            {erro && (
              <Button
                type="button"
                variant="outline"
                disabled={mutation.isPending || q.isFetching}
                onClick={() => void revisarVersao()}
              >
                Atualizar versão e revisar
              </Button>
            )}
          </div>
        </form>
      )}
      {leadId && dados && (
        <MimoRecolhivel titulo="Trilha dos follow-ups · últimas 100 ações">
          <ol className="space-y-3">
            {dados.historico.map((h) => (
              <li key={h.id} className="border-l-2 border-border pl-3">
                <p>
                  {h.acao === "agendar_ia"
                    ? "Agendado pela IA"
                    : h.acao === "cancelar_ia"
                      ? "Encerrado pela IA"
                      : h.acao}{" "}
                  · {exibirComercial(h.created_at)}
                  {!h.acao.endsWith("_ia") && ` · ${membros[h.ator_id] ?? "Membro inativo"}`}
                </p>
                <p>
                  {h.anterior ? `${exibirComercial(h.anterior.prazo)} → ` : ""}
                  {exibirComercial(h.atual.prazo)} · {h.atual.estado} · v{h.atual.versao}
                </p>
                <p className="whitespace-pre-wrap break-words">{h.atual.observacao}</p>
              </li>
            ))}
          </ol>
          {!dados.historico.length && (
            <p className="text-muted-foreground">Nenhuma ação registrada.</p>
          )}
        </MimoRecolhivel>
      )}
    </section>
  );
}
