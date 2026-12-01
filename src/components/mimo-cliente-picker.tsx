import { useId, useRef, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  detalheClienteTira,
  rotuloClienteTira,
  type ClienteTira,
} from "@/lib/mimo-tira-clientes";

/**
 * Campo único para achar o cliente/lead do pedido: digita-se nome, contato, telefone, estado ou
 * ramo e escolhe-se na lista, que mostra os dados de cada lead para não confundir homônimos.
 */
export function MimoClientePicker<T extends ClienteTira>({
  label,
  selecionado,
  rotuloSelecionado,
  opcoes,
  busca,
  onBusca,
  buscando = false,
  erro = false,
  disabled = false,
  onEscolher,
}: {
  label: string;
  selecionado: T | null;
  /** Nome gravado no pedido, usado quando o lead não está mais na lista carregada. */
  rotuloSelecionado: string;
  opcoes: T[];
  busca: string;
  onBusca: (v: string) => void;
  buscando?: boolean;
  erro?: boolean;
  disabled?: boolean;
  onEscolher: (cliente: T | null) => void;
}) {
  const id = useId();
  const caixa = useRef<HTMLDivElement>(null);
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const pesquisando = busca.trim().length >= 2;
  const nome = selecionado ? rotuloClienteTira(selecionado) : rotuloSelecionado;
  const detalhe = selecionado ? detalheClienteTira(selecionado) : "";
  const escolher = (c: T) => {
    onEscolher(c);
    onBusca("");
    setAberto(false);
  };
  const mover = (passo: number) => {
    if (!opcoes.length) return;
    const proximo = (ativo + passo + opcoes.length) % opcoes.length;
    setAtivo(proximo);
    document.getElementById(`${id}-op-${proximo}`)?.scrollIntoView?.({ block: "nearest" });
  };
  return (
    <div
      ref={caixa}
      className="relative grid min-w-0 gap-1.5 text-sm sm:col-span-2"
      onBlur={(e) => {
        if (!caixa.current?.contains(e.relatedTarget as Node | null)) setAberto(false);
      }}
    >
      <span>{label}</span>
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          role="combobox"
          aria-label={label}
          aria-expanded={aberto}
          aria-controls={`${id}-lista`}
          aria-autocomplete="list"
          aria-activedescendant={aberto && opcoes[ativo] ? `${id}-op-${ativo}` : undefined}
          autoComplete="off"
          disabled={disabled}
          className="h-10 pl-9 pr-9"
          placeholder={nome || "Buscar por nome, contato, telefone, estado ou ramo"}
          value={aberto ? busca : nome}
          onFocus={() => {
            setAberto(true);
            setAtivo(0);
          }}
          onClick={() => setAberto(true)}
          onChange={(e) => {
            onBusca(e.target.value);
            setAberto(true);
            setAtivo(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              if (aberto) mover(1);
              else setAberto(true);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              mover(-1);
            } else if (e.key === "Enter" && aberto && opcoes[ativo]) {
              e.preventDefault();
              escolher(opcoes[ativo]);
            } else if (e.key === "Escape" && aberto) {
              e.preventDefault();
              setAberto(false);
            }
          }}
        />
        {selecionado && !disabled && (
          <button
            type="button"
            aria-label="Limpar cliente escolhido"
            className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={() => {
              onEscolher(null);
              onBusca("");
            }}
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      {!aberto && detalhe && <p className="text-xs text-muted-foreground">{detalhe}</p>}
      {aberto && !disabled && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg">
          <p role="status" className="border-b border-border px-3 py-2 text-xs text-muted-foreground">
            {erro
              ? "Não foi possível buscar clientes. Tente de novo."
              : buscando
                ? "Buscando clientes…"
                : pesquisando
                  ? opcoes.length
                    ? `${opcoes.length} encontrado(s)${opcoes.length >= 50 ? ". Digite mais para afinar" : ""}`
                    : "Nenhum lead encontrado. Confira a escrita ou use “Novo lead”."
                  : "Leads mais recentes. Digite nome, contato, telefone, estado ou ramo para buscar em todos."}
          </p>
          <ul id={`${id}-lista`} role="listbox" aria-label={label} className="max-h-72 overflow-y-auto py-1">
            {opcoes.map((c, i) => {
              const detalheOpcao = detalheClienteTira(c);
              return (
                <li
                  key={c.id}
                  id={`${id}-op-${i}`}
                  role="option"
                  aria-selected={c.id === selecionado?.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-2 px-3 py-2",
                    i === ativo && "bg-accent",
                  )}
                  onMouseEnter={() => setAtivo(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => escolher(c)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{rotuloClienteTira(c)}</span>
                    {detalheOpcao && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {detalheOpcao}
                      </span>
                    )}
                  </span>
                  {c.id === selecionado?.id && <Check aria-hidden className="mt-0.5 size-4 shrink-0" />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
