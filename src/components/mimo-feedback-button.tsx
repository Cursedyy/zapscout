import { useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageSquarePlus, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { enviarFeedbackMimo, prepararAnexoFeedbackMimo } from "@/lib/mimo-feedback.functions";
import { DicaMenu } from "./mimo-dica-menu";
import {
  BUCKET_FEEDBACK_ANEXOS,
  CHAVE_FEEDBACKS_MIMO,
  FEEDBACK_ANEXO_BYTES,
  FEEDBACK_ANEXOS_MAX,
  FEEDBACK_MENSAGEM_MAX,
  FEEDBACK_TITULO_MAX,
  novoFeedbackMimoSchema,
} from "@/lib/mimo-feedback";

/**
 * Flutuante ou, em Leads, dentro de `vaga` (rodapé do menu ou barra do celular), sem cobrir a conversa.
 * É sempre o mesmo botão: mudar de página não apaga o texto digitado.
 */
export function MimoFeedbackButton({
  vaga,
  soIcone = false,
}: {
  vaga?: HTMLElement | null;
  soIcone?: boolean;
}) {
  const celular = useIsMobile();
  const [aberto, setAberto] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [arquivos, setArquivos] = useState<File[]>([]);
  const envioId = useRef<string | null>(null);
  const formId = useId();
  const cliente = useQueryClient();
  const enviar = useServerFn(enviarFeedbackMimo);
  const preparar = useServerFn(prepararAnexoFeedbackMimo);
  const erroAnexos =
    arquivos.length > FEEDBACK_ANEXOS_MAX
      ? `Escolha até ${FEEDBACK_ANEXOS_MAX} arquivos.`
      : arquivos.some((a) => a.size > FEEDBACK_ANEXO_BYTES)
        ? "Cada arquivo pode ter até 20 MB."
        : null;
  const envio = useMutation({
    mutationFn: async (entrada: Parameters<typeof enviar>[0]) => {
      const salvo = await enviar(entrada);
      try {
        for (const [posicao, arquivo] of arquivos.entries()) {
          const p = await preparar({ data: { feedbackId: salvo.id, posicao, nome: arquivo.name } });
          const { error } = await supabase.storage
            .from(BUCKET_FEEDBACK_ANEXOS)
            .uploadToSignedUrl(p.caminho, p.token, arquivo);
          if (error) throw error;
        }
      } catch {
        throw new Error(
          "A sugestão foi salva, mas um anexo não foi enviado. Clique em enviar para tentar de novo.",
        );
      }
    },
    onSuccess: () => {
      setTitulo("");
      setMensagem("");
      setArquivos([]);
      envioId.current = null;
      setAberto(false);
      toast.success("Sugestão enviada.");
      void cliente.invalidateQueries({ queryKey: CHAVE_FEEDBACKS_MIMO });
    },
  });

  function enviarSugestao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (envio.isPending || erroAnexos) return;
    const resultado = novoFeedbackMimoSchema.safeParse({
      id: envioId.current ?? crypto.randomUUID(),
      titulo,
      mensagem,
    });
    if (!resultado.success) return;
    envioId.current = resultado.data.id;
    envio.mutate({ data: resultado.data });
  }

  const botao = (
    <DicaMenu texto={soIcone && "Dar feedback"}>
      <PopoverTrigger asChild>
        <Button
          variant={vaga ? "ghost" : "default"}
          className={cn(
            vaga
              ? "w-full justify-start"
              : "fixed right-4 bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4.75rem))] z-40 h-11 rounded-full px-4 shadow-lg sm:right-6",
            soIcone && "justify-center px-3",
          )}
        >
          <MessageSquarePlus aria-hidden="true" className="size-4" />
          <span className={cn(soIcone && "sr-only")}>Dar feedback</span>
        </Button>
      </PopoverTrigger>
    </DicaMenu>
  );

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      {vaga ? createPortal(botao, vaga) : botao}
      <PopoverContent
        side={vaga && !celular ? "right" : "top"}
        align="end"
        sideOffset={10}
        collisionPadding={12}
        aria-labelledby={`${formId}-titulo-painel`}
        aria-describedby={`${formId}-descricao`}
        className="max-h-[var(--radix-popover-content-available-height)] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl p-5"
      >
        <h2 id={`${formId}-titulo-painel`} className="text-lg font-semibold">
          Sugira uma melhoria
        </h2>
        <p id={`${formId}-descricao`} className="mt-1 text-sm text-muted-foreground">
          A equipe MiMo pode consultar as sugestões enviadas.
        </p>
        <form className="mt-4 space-y-3" onSubmit={enviarSugestao}>
          <div className="space-y-1.5">
            <Label htmlFor={`${formId}-titulo`}>Título</Label>
            <Input
              id={`${formId}-titulo`}
              value={titulo}
              maxLength={FEEDBACK_TITULO_MAX}
              required
              disabled={envio.isPending}
              onChange={(e) => {
                setTitulo(e.target.value);
                envioId.current = null;
                if (envio.isError) envio.reset();
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${formId}-mensagem`}>O que podemos melhorar?</Label>
            <Textarea
              id={`${formId}-mensagem`}
              value={mensagem}
              rows={4}
              maxLength={FEEDBACK_MENSAGEM_MAX}
              required
              disabled={envio.isPending}
              onChange={(e) => {
                setMensagem(e.target.value);
                envioId.current = null;
                if (envio.isError) envio.reset();
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${formId}-anexos`}>Anexos (opcional)</Label>
            <Input
              id={`${formId}-anexos`}
              type="file"
              multiple
              disabled={envio.isPending}
              // O campo é recriado ao reabrir o pop-up; a lista abaixo mostra o que está escolhido.
              onChange={(e) => {
                setArquivos(Array.from(e.target.files ?? []));
                if (envio.isError) envio.reset();
              }}
            />
            {arquivos.length > 0 && (
              <ul className="text-xs text-muted-foreground">
                {arquivos.map((a, i) => (
                  <li key={i} className="break-all">
                    {a.name}
                  </li>
                ))}
              </ul>
            )}
            <p
              className={erroAnexos ? "text-xs text-destructive" : "text-xs text-muted-foreground"}
            >
              {erroAnexos ?? `Qualquer tipo de arquivo, até ${FEEDBACK_ANEXOS_MAX} de 20 MB cada.`}
            </p>
          </div>
          {envio.isError && (
            <p role="alert" className="text-sm text-destructive">
              {envio.error.message}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button asChild variant="ghost" size="sm">
              <Link to="/mimo/feedbacks" onClick={() => setAberto(false)}>
                Ver feedbacks
              </Link>
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={envio.isPending || !!erroAnexos || !titulo.trim() || !mensagem.trim()}
            >
              <Send aria-hidden="true" className="size-4" />
              {envio.isPending ? "Enviando…" : "Enviar sugestão"}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
