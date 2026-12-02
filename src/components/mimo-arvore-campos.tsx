import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { dec, str } from "@/lib/mimo-arvore";

/** Valores da Árvore são decimais em texto ("0.1565" = 15,65%). Aqui só há apresentação/entrada. */
export const moeda = (v: string | null | undefined) =>
  v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const percentual = (v: string | null | undefined, casas = 1) =>
  v == null
    ? "—"
    : (Number(v) * 100).toLocaleString("pt-BR", {
        minimumFractionDigits: casas,
        maximumFractionDigits: casas,
      }) + "%";
/** Diferença em pontos percentuais, com sinal. */
export const pontos = (v: string | null | undefined) =>
  v == null
    ? "—"
    : (Number(v) * 100).toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
        signDisplay: "exceptZero",
      }) + " p.p.";
export const comSinal = (v: string | null | undefined, tipo: "moeda" | "pct") =>
  v == null
    ? "—"
    : tipo === "moeda"
      ? Number(v).toLocaleString("pt-BR", {
          style: "currency",
          currency: "BRL",
          signDisplay: "exceptZero",
        })
      : (Number(v) * 100).toLocaleString("pt-BR", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
          signDisplay: "exceptZero",
        }) + "%";

type Tipo = "moeda" | "pct" | "ajuste";

/** Texto digitado (pt-BR) → decimal do documento; null = vazio; undefined = inválido. */
export function lerNumero(texto: string, tipo: Tipo): string | null | undefined {
  const limpo = texto.replace(/R\$|%|\s/g, "");
  // Com vírgula, pontos são milhar ("1.234,56"); sem vírgula, um ponto é a casa decimal ("2.90").
  const t = limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
  if (t === "") return null;
  const negativo = t.startsWith("-");
  if (!/^-?\d{1,9}(\.\d{1,10})?$/.test(t) || (negativo && tipo !== "ajuste")) return undefined;
  if (tipo === "moeda") return str(dec(t));
  return str(dec(t) / 100n);
}

export function mostrarNumero(v: string | null, tipo: Tipo) {
  if (v === null) return "";
  const n = tipo === "moeda" ? Number(v) : Number(v) * 100;
  // Dinheiro sempre com centavos ("14,20"); até 4 casas para custos como 3,9124.
  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: tipo === "moeda" ? 2 : 0,
    maximumFractionDigits: tipo === "moeda" ? 4 : 3,
  });
}

/**
 * Campo numérico que aceita vírgula e só grava ao sair do campo (ou Enter), para a tabela não
 * recalcular a cada tecla. Valor inválido volta ao anterior.
 */
export function CampoNumero({
  valor,
  tipo,
  aoMudar,
  rotulo,
  permiteVazio = true,
  disabled = false,
  className,
}: {
  valor: string | null;
  tipo: Tipo;
  aoMudar: (v: string | null) => void;
  rotulo: string;
  permiteVazio?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [texto, setTexto] = useState(() => mostrarNumero(valor, tipo));
  const [invalido, setInvalido] = useState(false);
  useEffect(() => setTexto(mostrarNumero(valor, tipo)), [valor, tipo]);
  const confirmar = () => {
    const lido = lerNumero(texto, tipo);
    if (lido === undefined || (lido === null && !permiteVazio)) {
      setInvalido(true);
      setTexto(mostrarNumero(valor, tipo));
      return;
    }
    setInvalido(false);
    if (lido !== valor) aoMudar(lido);
  };
  return (
    <span className={cn("relative inline-flex items-center", className)}>
      {tipo === "moeda" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2 text-xs text-muted-foreground"
        >
          R$
        </span>
      )}
      <input
        inputMode="decimal"
        aria-label={rotulo}
        aria-invalid={invalido || undefined}
        value={texto}
        disabled={disabled}
        placeholder={permiteVazio ? "—" : "0"}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setTexto(mostrarNumero(valor, tipo));
        }}
        className={cn(
          "h-8 w-full rounded-md border border-input bg-background text-right text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid]:border-destructive",
          tipo === "moeda" ? "pl-7 pr-2" : "pl-2 pr-6",
        )}
      />
      {tipo !== "moeda" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2 text-xs text-muted-foreground"
        >
          %
        </span>
      )}
    </span>
  );
}
