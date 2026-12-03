import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link2 } from "lucide-react";
import { toast } from "sonner";
import { criarLinkPedidoMimo } from "@/lib/mimo-pedido-publico.functions";
import { Button } from "./ui/button";

type Estado =
  | { tipo: "parado" }
  | { tipo: "gerando" }
  | { tipo: "copiado"; url: string; expiraEm: string }
  | { tipo: "copiar_manual"; url: string; expiraEm: string }
  | { tipo: "erro" };

const validade = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Gera um link de uso único para o próprio lead montar o pedido e copia para a área de transferência. */
export function BotaoLinkPedidoLead({
  leadId,
  variant = "outline",
}: {
  leadId: string;
  variant?: "outline" | "default" | "secondary";
}) {
  const criar = useServerFn(criarLinkPedidoMimo);
  const [estado, setEstado] = useState<Estado>({ tipo: "parado" });

  const gerar = async () => {
    setEstado({ tipo: "gerando" });
    let url: string;
    let expiraEm: string;
    try {
      const r = await criar({ data: { leadId } });
      url = `${window.location.origin}/mimo/pedido-publico?token=${r.token}`;
      expiraEm = r.expiraEm;
    } catch {
      setEstado({ tipo: "erro" });
      toast.error("Não foi possível gerar o link de pedido.");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setEstado({ tipo: "copiado", url, expiraEm });
      toast.success("Link copiado! Cole no WhatsApp do lead.");
    } catch {
      setEstado({ tipo: "copiar_manual", url, expiraEm });
    }
  };

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant={variant}
        onClick={() => void gerar()}
        disabled={estado.tipo === "gerando"}
      >
        <Link2 aria-hidden="true" />
        {estado.tipo === "gerando"
          ? "Gerando link…"
          : estado.tipo === "copiado" || estado.tipo === "copiar_manual"
            ? "Gerar outro link"
            : "Gerar link de pedido"}
      </Button>
      {estado.tipo === "copiado" && (
        <p
          role="status"
          className="rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm"
        >
          <strong>Link copiado.</strong> Cole no WhatsApp do lead. Vale até{" "}
          {validade(estado.expiraEm)} e só pode ser usado uma vez.
        </p>
      )}
      {estado.tipo === "copiar_manual" && (
        <div role="status" className="space-y-1 rounded-lg border px-3 py-2 text-sm">
          <p>
            <strong>Link gerado.</strong> Não deu para copiar automaticamente: selecione e copie
            abaixo. Vale até {validade(estado.expiraEm)} e só pode ser usado uma vez.
          </p>
          <input
            readOnly
            aria-label="Link de pedido do lead"
            value={estado.url}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded-md border bg-background px-2 py-1 font-mono text-xs"
          />
        </div>
      )}
      {estado.tipo === "erro" && (
        <p role="alert" className="text-sm text-destructive">
          Não foi possível gerar o link. Tente de novo em instantes.
        </p>
      )}
    </div>
  );
}
