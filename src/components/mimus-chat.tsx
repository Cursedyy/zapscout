import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Bot, Loader2, Send, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { perguntarMimus } from "@/lib/mimus.functions";
import { telaMimusPorRota } from "@/lib/mimus-conhecimento";
import { cn } from "@/lib/utils";
import { MimusMascote } from "@/components/mimus-mascote";

type Mensagem = { role: "user" | "assistant"; content: string };

export function MimusChat({ rota }: { rota: string }) {
  const [aberto, setAberto] = useState(false);
  const [lado, setLado] = useState<"bottom" | "left" | "right">("bottom");
  const [pergunta, setPergunta] = useState("");
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const fim = useRef<HTMLDivElement>(null);
  const mascote = useRef<HTMLButtonElement>(null);
  const tituloId = useId();
  const perguntar = useServerFn(perguntarMimus);
  const tela = telaMimusPorRota(rota);

  useEffect(() => {
    if (aberto) requestAnimationFrame(() => input.current?.focus());
  }, [aberto]);
  useEffect(() => {
    const reduzirMovimento = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    fim.current?.scrollIntoView({
      behavior: reduzirMovimento ? "auto" : "smooth",
      block: "nearest",
    });
  }, [mensagens, carregando]);

  function alternar() {
    const botao = mascote.current?.getBoundingClientRect();
    // Sem altura para a conversa embaixo, no computador ela abre ao lado do Mimus.
    if (botao)
      setLado(
        innerWidth < 768 || innerHeight - botao.bottom >= 480
          ? "bottom"
          : botao.left > innerWidth / 2
            ? "left"
            : "right",
      );
    setAberto((valor) => !valor);
  }

  async function enviar(evento?: FormEvent) {
    evento?.preventDefault();
    const texto = pergunta.trim();
    if (!texto || carregando) return;
    // O servidor recusa mensagens acima de 2000 caracteres no histórico.
    const anteriores = mensagens
      .slice(-10)
      .map((m) => ({ ...m, content: m.content.slice(0, 2000) }));
    setPergunta("");
    setErro("");
    setMensagens((atuais) => [...atuais, { role: "user", content: texto }]);
    setCarregando(true);
    try {
      const resultado = await perguntar({
        data: { rota: tela.rota, pergunta: texto, historico: anteriores },
      });
      setMensagens((atuais) => [...atuais, { role: "assistant", content: resultado.resposta }]);
    } catch (falha) {
      const limite = falha instanceof Error && falha.message.includes("mimus_limite_atingido");
      setErro(
        limite
          ? "Você fez muitas perguntas agora. Tente novamente mais tarde."
          : "O Mimus não conseguiu responder agora. Tente de novo em instantes.",
      );
    } finally {
      setCarregando(false);
    }
  }

  return (
    <Popover
      open={aberto}
      onOpenChange={(valor) => {
        setAberto(valor);
        if (!valor) requestAnimationFrame(() => mascote.current?.focus());
      }}
    >
      <MimusMascote
        ref={mascote}
        chatAberto={aberto}
        onClick={alternar}
        // Em Leads o cabeçalho tem botões à direita: sem posição salva, o Mimus desce abaixo dele; no celular encosta na borda, fora da coluna do Enviar.
        className={
          rota === "/mimo/leads"
            ? "max-md:right-0 max-md:size-11 max-md:rounded-r-none md:top-[4.5rem]"
            : undefined
        }
      />
      <PopoverAnchor virtualRef={mascote} />
      <PopoverContent
        side={lado}
        align="end"
        sideOffset={12}
        collisionPadding={12}
        aria-labelledby={tituloId}
        onCloseAutoFocus={(evento) => {
          evento.preventDefault();
          mascote.current?.focus();
        }}
        className="flex h-[min(38rem,var(--radix-popover-content-available-height),calc(100dvh-1.5rem))] w-[min(26rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border-primary/20 p-0 shadow-2xl motion-reduce:animate-none"
      >
        <header className="relative border-b border-border bg-gradient-to-r from-primary/15 via-primary/5 to-transparent p-4 pr-14">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Bot aria-hidden="true" className="size-5" />
            </span>
            <div>
              <h2 id={tituloId} className="font-display text-lg font-semibold">
                Mimus
              </h2>
              <p className="text-xs text-muted-foreground">Seu guia nesta tela: {tela.nome}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Fechar conversa do Mimus"
            onClick={() => setAberto(false)}
            className="absolute right-2 top-2"
          >
            <X aria-hidden="true" className="size-5" />
          </Button>
        </header>
        <div
          aria-live="polite"
          aria-busy={carregando}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4"
        >
          {mensagens.length === 0 && (
            <div className="space-y-4">
              <div className="rounded-xl bg-muted/60 p-3 text-sm leading-relaxed">
                <p className="font-medium">Olá! Eu explico o painel em palavras simples.</p>
                <p className="mt-1 text-muted-foreground">
                  Você está em {tela.nome}. Escolha uma pergunta ou escreva a sua.
                </p>
              </div>
              <div className="grid gap-2">
                {tela.sugestoes.slice(0, 4).map((sugestao) => (
                  <button
                    key={sugestao}
                    type="button"
                    onClick={() => {
                      setPergunta(sugestao);
                      input.current?.focus();
                    }}
                    className="min-h-11 rounded-xl border border-border bg-card px-3 py-2 text-left text-sm transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {sugestao}
                  </button>
                ))}
              </div>
            </div>
          )}
          {mensagens.map((mensagem, indice) => (
            <div
              key={`${mensagem.role}-${indice}`}
              className={cn("flex gap-2", mensagem.role === "user" && "justify-end")}
            >
              <span
                className={cn(
                  "mt-1 grid size-7 shrink-0 place-items-center rounded-full",
                  mensagem.role === "assistant"
                    ? "bg-primary text-primary-foreground"
                    : "order-2 bg-muted text-muted-foreground",
                )}
              >
                {mensagem.role === "assistant" ? (
                  <Bot aria-hidden="true" className="size-4" />
                ) : (
                  <UserRound aria-hidden="true" className="size-4" />
                )}
              </span>
              <p
                className={cn(
                  "max-w-[82%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm leading-relaxed",
                  mensagem.role === "assistant"
                    ? "rounded-tl-sm bg-muted"
                    : "rounded-tr-sm bg-primary text-primary-foreground",
                )}
              >
                {mensagem.content}
              </p>
            </div>
          ))}
          {carregando && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none"
              />{" "}
              Mimus está pensando…
            </div>
          )}
          {erro && (
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              {erro}
            </p>
          )}
          <div ref={fim} />
        </div>
        <form onSubmit={enviar} className="border-t border-border bg-background p-3">
          <label htmlFor={`${tituloId}-pergunta`} className="sr-only">
            Pergunte ao Mimus
          </label>
          <div className="flex items-end gap-2">
            <Textarea
              ref={input}
              id={`${tituloId}-pergunta`}
              value={pergunta}
              onChange={(e) => setPergunta(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void enviar();
                }
              }}
              maxLength={1200}
              rows={2}
              disabled={carregando}
              placeholder="O que você quer entender?"
              className="min-h-11 resize-none"
            />
            <Button
              type="submit"
              size="icon"
              disabled={carregando || !pergunta.trim()}
              aria-label="Enviar pergunta"
            >
              <Send aria-hidden="true" className="size-4" />
            </Button>
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            O Mimus pode errar. Confira decisões importantes com a equipe.
          </p>
        </form>
      </PopoverContent>
    </Popover>
  );
}
