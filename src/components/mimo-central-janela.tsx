import { useState } from "react";
import { Button } from "./ui/button";
import { mimoCampo } from "./mimo-ui";
import { cn } from "@/lib/utils";
import { NOMES_DIAS, REGRA_GERAL, type Janela } from "@/lib/mimo-central-disparos";

/** Janela de envio (chip ou campanha): só estreita a regra geral, seg–sex das 9h às 18h. */
const HORAS = Array.from({ length: 10 }, (_, i) => 9 + i);
export function FormJanela({
  atual,
  ocupado,
  salvar,
}: {
  atual: Janela | null;
  ocupado: boolean;
  salvar: (janela: Janela | null) => void;
}) {
  const [j, setJ] = useState<Janela>(atual ?? REGRA_GERAL);
  const valida = j.dias.length > 0 && j.inicio < j.fim;
  return (
    <form
      className="space-y-2 rounded-lg border border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (valida) salvar(j);
      }}
    >
      <fieldset className="flex flex-wrap gap-3 text-sm">
        <legend className="mb-1 text-sm">Dias (a prospecção nunca envia sábado e domingo)</legend>
        {[1, 2, 3, 4, 5].map((dia) => (
          <label key={dia} className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={j.dias.includes(dia)}
              onChange={(e) =>
                setJ({
                  ...j,
                  dias: e.target.checked
                    ? [...j.dias, dia].sort((a, b) => a - b)
                    : j.dias.filter((x) => x !== dia),
                })
              }
            />
            {NOMES_DIAS[dia]}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-end gap-2 text-sm">
        <label className="space-y-1">
          <span className="block">Das</span>
          <select
            className={cn(mimoCampo, "w-24")}
            value={j.inicio}
            onChange={(e) => setJ({ ...j, inicio: Number(e.target.value) })}
          >
            {HORAS.slice(0, -1).map((h) => (
              <option key={h} value={h}>
                {h}h
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block">Até</span>
          <select
            className={cn(mimoCampo, "w-24")}
            value={j.fim}
            onChange={(e) => setJ({ ...j, fim: Number(e.target.value) })}
          >
            {HORAS.slice(1).map((h) => (
              <option key={h} value={h}>
                {h}h
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" type="submit" disabled={ocupado || !valida}>
          Salvar janela
        </Button>
        {atual && (
          <Button
            size="sm"
            type="button"
            variant="outline"
            disabled={ocupado}
            onClick={() => salvar(null)}
          >
            Voltar à regra geral
          </Button>
        )}
      </div>
      {!valida && (
        <p className="text-sm text-destructive">
          Escolha pelo menos um dia e uma hora final depois da inicial.
        </p>
      )}
    </form>
  );
}
