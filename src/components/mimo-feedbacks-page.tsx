import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquare, Paperclip } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { MimoCarregando } from "@/components/mimo-carregando";
import { MimoCabecalho, MimoAviso, mimoCartao } from "@/components/mimo-ui";
import {
  alterarFeedbackMimo,
  baixarAnexoFeedbackMimo,
  listarFeedbacksMimo,
} from "@/lib/mimo-feedback.functions";
import {
  CHAVE_FEEDBACKS_MIMO,
  estadosFeedbackMimo,
  lerEstadoFeedbackMimo,
  rotuloFeedbackMimo,
  type CursorFeedbackMimo,
} from "@/lib/mimo-feedback";

type Estado = (typeof estadosFeedbackMimo)[number];
const corEstadoFeedback: Record<Estado, string> = {
  recebido: "bg-primary",
  em_analise: "bg-[var(--warning)]",
  concluido: "bg-success",
  arquivado: "bg-muted-foreground",
};

const formatoData = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "medium",
  timeZone: "America/Sao_Paulo",
});

export function MimoFeedbacksPage() {
  const [cursores, setCursores] = useState<(CursorFeedbackMimo | null)[]>([null]);
  const cursor = cursores.at(-1) ?? null;
  const [filtro, setFiltro] = useState<Estado>("recebido");
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const cliente = useQueryClient();
  const listar = useServerFn(listarFeedbacksMimo);
  const alterar = useServerFn(alterarFeedbackMimo);
  const lista = useQuery({
    queryKey: [...CHAVE_FEEDBACKS_MIMO, cursor],
    queryFn: () => listar({ data: { cursor } }),
  });
  const mudanca = useMutation({
    mutationFn: (entrada: Parameters<typeof alterar>[0]) => alterar(entrada),
    onSettled: () => cliente.invalidateQueries({ queryKey: CHAVE_FEEDBACKS_MIMO }),
  });
  const baixar = useServerFn(baixarAnexoFeedbackMimo);
  const download = useMutation({
    mutationFn: (entrada: Parameters<typeof baixar>[0]) => baixar(entrada),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const proximo = lista.data?.proximo;
  const visiveis = lista.data?.feedbacks.filter((f) => f.estado === filtro) ?? [];

  return (
    <section
      className="mx-auto max-w-6xl space-y-6 p-4 pb-24 md:p-8 md:pb-24"
      aria-labelledby="mimo-feedbacks-titulo"
    >
      <MimoCabecalho
        id="mimo-feedbacks-titulo"
        faixa="Gestão"
        titulo="Feedbacks"
        icon={MessageSquare}
        descricao="Sugestões da equipe MiMo para o painel."
      />
      {lista.isPending && <MimoCarregando />}
      {lista.isError && (
        <div className={cn(mimoCartao, "flex flex-wrap items-center gap-3")}>
          <p role="alert" className="text-sm text-destructive">
            {lista.error.message}
          </p>
          <Button onClick={() => void lista.refetch()} variant="outline" size="sm">
            Tentar novamente
          </Button>
        </div>
      )}
      {mudanca.isError && (
        <MimoAviso tom="erro" role="alert">
          {mudanca.error.message}
        </MimoAviso>
      )}
      {download.isError && (
        <MimoAviso tom="erro" role="alert">
          {download.error.message}
        </MimoAviso>
      )}
      {lista.data?.feedbacks.length === 0 && (
        <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
          <div className="max-w-md">
            <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
              <MessageSquare aria-hidden="true" className="size-6" />
            </div>
            <p className="font-medium">Ainda não há sugestões.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Use o botão Dar feedback para enviar a primeira.
            </p>
          </div>
        </div>
      )}
      {lista.data && lista.data.feedbacks.length > 0 && (
        <div className="space-y-3">
          <div role="group" aria-label="Filtrar por situação" className="flex flex-wrap gap-2">
            {estadosFeedbackMimo.map((estado) => (
              <Button
                key={estado}
                size="sm"
                variant={filtro === estado ? "default" : "outline"}
                className="rounded-full"
                aria-pressed={filtro === estado}
                onClick={() => setFiltro(estado)}
              >
                {rotuloFeedbackMimo[estado]}
                <span className="opacity-70">
                  {lista.data.feedbacks.filter((f) => f.estado === estado).length}
                </span>
              </Button>
            ))}
          </div>
          {visiveis.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Nenhum feedback em “{rotuloFeedbackMimo[filtro]}”.
            </p>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {visiveis.map((feedback) => {
                const aberto = abertoId === feedback.id;
                return (
                  <li key={feedback.id}>
                    <div className="flex items-center gap-3 px-3 py-2">
                      <button
                        type="button"
                        aria-expanded={aberto}
                        className="flex min-w-0 flex-1 items-center gap-3 py-1 text-left"
                        onClick={() => setAbertoId(aberto ? null : feedback.id)}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-2.5 shrink-0 rounded-full",
                            corEstadoFeedback[feedback.estado],
                          )}
                        />
                        <span
                          className={cn(
                            "min-w-0 text-sm font-semibold",
                            aberto ? "break-words" : "max-w-[45%] shrink-0 truncate",
                          )}
                        >
                          {feedback.titulo}
                        </span>
                        {!aberto && (
                          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                            {feedback.mensagem}
                          </span>
                        )}
                      </button>
                      {feedback.anexos?.length > 0 && (
                        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                          <Paperclip aria-hidden="true" className="size-3" />
                          {feedback.anexos.length}
                        </span>
                      )}
                      <time
                        dateTime={feedback.created_at}
                        className="hidden shrink-0 text-xs text-muted-foreground sm:block"
                      >
                        {formatoData.format(new Date(feedback.created_at))}
                      </time>
                      {lista.data.podeGerenciar && (
                        <select
                          aria-label={`Status de ${feedback.titulo}`}
                          className="shrink-0 rounded-md border border-border bg-transparent px-1.5 py-1 text-xs"
                          value={feedback.estado}
                          disabled={mudanca.isPending}
                          onChange={(e) =>
                            mudanca.mutate({
                              data: {
                                id: feedback.id,
                                versao: feedback.versao,
                                estado: lerEstadoFeedbackMimo(e.target.value),
                              },
                            })
                          }
                        >
                          {estadosFeedbackMimo.map((estado) => (
                            <option key={estado} value={estado}>
                              {rotuloFeedbackMimo[estado]}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    {aberto && (
                      <div className="space-y-2 px-8 pb-4">
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                          {feedback.mensagem}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {feedback.anexos?.map((arquivo) => (
                            <Button
                              key={arquivo}
                              variant="outline"
                              size="sm"
                              className="h-auto max-w-full whitespace-normal break-all text-left"
                              disabled={download.isPending}
                              onClick={() =>
                                download.mutate({ data: { feedbackId: feedback.id, arquivo } })
                              }
                            >
                              <Paperclip aria-hidden="true" className="size-4 shrink-0" />
                              {arquivo.slice(2)}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {(cursores.length > 1 || proximo) && (
        <nav aria-label="Paginação dos feedbacks" className="flex flex-wrap justify-end gap-2">
          <Button
            variant="outline"
            disabled={cursores.length < 2}
            onClick={() => setCursores((c) => c.slice(0, -1))}
          >
            Anterior
          </Button>
          <Button
            variant="outline"
            disabled={!proximo}
            onClick={() => {
              if (proximo) setCursores((c) => [...c, proximo]);
            }}
          >
            Próxima
          </Button>
        </nav>
      )}
    </section>
  );
}
