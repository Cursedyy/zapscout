import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "./ui/button";
import { mimoCampo } from "./mimo-ui";
import { cn } from "@/lib/utils";
import { aquecimentoAteCentralMimo } from "@/lib/mimo-central-disparos.functions";

const br = (iso: string) => iso.split("-").reverse().join("/");

/**
 * Data final do aquecimento, na Central. Ligar e desligar continua na seção do aquecimento
 * (Números de disparo); aqui só muda até quando ele vai. Fica no histórico da central.
 */
export function AquecimentoAte({
  ativo,
  ate,
  podeEditar,
  recarregar,
}: {
  ativo: boolean;
  ate: string | null;
  podeEditar: boolean;
  recarregar: () => Promise<void>;
}) {
  const salvar = useServerFn(aquecimentoAteCentralMimo);
  const [editando, setEditando] = useState(false),
    [valor, setValor] = useState(ate ?? ""),
    [erro, setErro] = useState(""),
    [ocupado, setOcupado] = useState(false);
  const trava = useRef(false);
  if (!ate) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      <span className={ativo ? "" : "text-muted-foreground"}>
        Aquecimento {ativo ? "ligado" : "desligado"} até {br(ate)}
      </span>
      {podeEditar && !editando && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setValor(ate);
            setErro("");
            setEditando(true);
          }}
        >
          Mudar data
        </Button>
      )}
      {editando && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valor || trava.current) return;
            trava.current = true;
            setOcupado(true);
            setErro("");
            salvar({ data: { ate: valor } })
              .then(async () => {
                setEditando(false);
                await recarregar();
              })
              .catch((x: unknown) =>
                setErro(x instanceof Error ? x.message : "Não foi possível salvar a data."),
              )
              .finally(() => {
                trava.current = false;
                setOcupado(false);
              });
          }}
        >
          <input
            type="date"
            aria-label="Aquecimento até"
            className={cn(mimoCampo, "w-40")}
            value={valor}
            onChange={(e) => setValor(e.target.value)}
          />
          <Button size="sm" type="submit" disabled={ocupado || !valor}>
            Salvar
          </Button>
          <Button
            size="sm"
            type="button"
            variant="outline"
            disabled={ocupado}
            onClick={() => setEditando(false)}
          >
            Cancelar
          </Button>
          {erro && <span className="text-destructive">{erro}</span>}
        </form>
      )}
    </div>
  );
}
