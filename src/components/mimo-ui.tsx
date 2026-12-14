import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Peças visuais compartilhadas das telas /mimo. Usam só os tokens do tema (styles.css). */

export const mimoCartao =
  "rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-card)]";

/** Campo nativo (select) com a mesma aparência dos Inputs do painel. */
export const mimoCampo =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export type MimoTom = "ativo" | "atencao" | "erro" | "neutro";

const TOM_SELO: Record<MimoTom, string> = {
  ativo: "bg-success/15 text-success",
  atencao: "bg-accent text-[var(--warning)]",
  erro: "bg-destructive/10 text-destructive",
  neutro: "bg-muted text-muted-foreground",
};

const TOM_AVISO: Record<MimoTom, string> = {
  ativo: "border-success/30 bg-success/10",
  atencao: "border-accent-foreground/20 bg-accent/60",
  erro: "border-destructive/30 bg-destructive/10 text-destructive",
  neutro: "border-border bg-muted/50",
};

interface MimoCabecalhoProps {
  /** Faixa amarela acima do título, como as etiquetas do site. */
  faixa: string;
  titulo: string;
  descricao?: ReactNode;
  icon?: LucideIcon;
  /** Para o aria-labelledby da seção. */
  id?: string;
  children?: ReactNode;
}

export function MimoCabecalho({
  faixa,
  titulo,
  descricao,
  icon: Icon,
  id,
  children,
}: MimoCabecalhoProps) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 max-w-2xl">
        <p className="inline-block rounded-full bg-accent px-3 py-1 text-xs font-medium uppercase tracking-wider text-accent-foreground">
          {faixa}
        </p>
        <div className="mt-3 flex items-center gap-3">
          {Icon && (
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
              <Icon aria-hidden="true" className="size-5" />
            </span>
          )}
          <h1 id={id} className="text-2xl font-semibold sm:text-3xl">
            {titulo}
          </h1>
        </div>
        {descricao && <p className="mt-2 text-sm text-muted-foreground">{descricao}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function MimoSelo({
  tom = "neutro",
  className,
  children,
}: {
  tom?: MimoTom;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium",
        TOM_SELO[tom],
        className,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

export function MimoAviso({
  tom = "neutro",
  role = "status",
  className,
  children,
}: {
  tom?: MimoTom;
  role?: "status" | "alert";
  className?: string;
  children: ReactNode;
}) {
  return (
    <p role={role} className={cn("rounded-xl border px-4 py-3 text-sm", TOM_AVISO[tom], className)}>
      {children}
    </p>
  );
}

export function MimoIndicador({ rotulo, valor }: { rotulo: string; valor: ReactNode }) {
  return (
    <div className="rounded-xl bg-muted/60 px-4 py-3">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="mt-1 font-display text-2xl tabular-nums">{valor}</dd>
    </div>
  );
}

/** Bloco recolhível para o que é consulta eventual (regras, detalhes técnicos). */
export function MimoRecolhivel({
  titulo,
  className,
  children,
  aoAlternar,
}: {
  titulo: ReactNode;
  className?: string;
  children: ReactNode;
  /** Avisa quando abre ou fecha (para carregar o conteúdo só ao abrir). */
  aoAlternar?: (aberto: boolean) => void;
}) {
  return (
    <details
      className={cn("rounded-2xl border border-border bg-card text-sm", className)}
      onToggle={aoAlternar && ((e) => aoAlternar(e.currentTarget.open))}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-5 py-4 font-medium transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {titulo}
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 [details[open]>summary>&]:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="space-y-3 border-t border-border px-5 py-4">{children}</div>
    </details>
  );
}

/** Recolhível que só monta (e só consulta) o conteúdo na primeira vez que é aberto. */
export function MimoSobDemanda({
  titulo,
  className,
  children,
}: {
  titulo: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <MimoRecolhivel titulo={titulo} className={className} aoAlternar={(a) => a && setAberto(true)}>
      {aberto && children}
    </MimoRecolhivel>
  );
}
