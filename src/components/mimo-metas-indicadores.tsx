import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Target } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MimoAviso } from "@/components/mimo-ui";
import {
  lerCampoMeta,
  textoCampoMeta,
  type CampoMeta,
  type MetasIndicadores,
} from "@/lib/mimo-metas-indicadores";
import { salvarMetasIndicadores } from "@/lib/mimo-metas-indicadores.functions";

export const CHAVE_METAS_INDICADORES = "mimo-metas-indicadores";

export type MetasDoMes = {
  competencia: string;
  metas: MetasIndicadores;
  versao: number;
  herdadaDe: string | null;
  migracaoPendente: boolean;
  podeEditar: boolean;
};

const nomeMes = (competencia: string) =>
  new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${competencia}T00:00:00Z`),
  );

/**
 * Botão "Metas" e o diálogo que edita as metas de um painel (cada painel passa os seus campos).
 * As metas valem para o mês e passam para os meses seguintes até alguém mudar.
 */
export function MimoMetasIndicadores({
  dados,
  campos,
  descricao,
  aoSalvar,
}: {
  dados: MetasDoMes;
  campos: CampoMeta[];
  descricao?: string;
  aoSalvar?: () => void;
}) {
  const salvar = useServerFn(salvarMetasIndicadores);
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (dados.migracaoPendente)
    return (
      <span className="text-xs text-muted-foreground">
        Metas ainda não disponíveis (falta aplicar a migração de metas).
      </span>
    );
  if (!dados.podeEditar) return null;

  const abrir = () => {
    setTextos(
      Object.fromEntries(campos.map((c) => [c.chave, textoCampoMeta(dados.metas[c.chave], c.tipo)])),
    );
    setErro(null);
    setAberto(true);
  };

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const metas: Record<string, number | null> = {};
    for (const campo of campos) {
      const valor = lerCampoMeta(textos[campo.chave] ?? "", campo.tipo);
      if (valor === undefined) {
        setErro(
          `Confira "${campo.rotulo}": use ${campo.tipo === "moeda" ? "um valor como 1.500,00" : "um número inteiro"}.`,
        );
        return;
      }
      metas[campo.chave] = valor;
    }
    setSalvando(true);
    setErro(null);
    try {
      await salvar({ data: { competencia: dados.competencia, versao: dados.versao, metas } });
      toast.success("Metas salvas");
      setAberto(false);
      void qc.invalidateQueries({ queryKey: [CHAVE_METAS_INDICADORES] });
      aoSalvar?.();
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Não foi possível salvar as metas.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={abrir}>
        <Target aria-hidden="true" className="size-4" /> Metas
      </Button>
      <Dialog open={aberto} onOpenChange={(v) => !salvando && setAberto(v)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="capitalize">Metas · {nomeMes(dados.competencia)}</DialogTitle>
            <DialogDescription>
              {descricao ?? "Valem para este mês e continuam nos meses seguintes até você mudar."} Deixe em
              branco para ficar sem meta.
              {dados.herdadaDe && ` Os valores abaixo vêm de ${nomeMes(dados.herdadaDe)}.`}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={enviar} className="space-y-3">
            {campos.map((campo) => (
              <div key={campo.chave} className="grid grid-cols-[1fr_9rem] items-center gap-3">
                <Label htmlFor={`meta-${campo.chave}`} className="text-sm font-normal">
                  {campo.rotulo}
                  {campo.ajuda && (
                    <span className="block text-xs text-muted-foreground">{campo.ajuda}</span>
                  )}
                </Label>
                <Input
                  id={`meta-${campo.chave}`}
                  inputMode={campo.tipo === "moeda" ? "decimal" : "numeric"}
                  placeholder={campo.tipo === "moeda" ? "R$ 0,00" : "0"}
                  className="text-right tabular-nums"
                  value={textos[campo.chave] ?? ""}
                  onChange={(e) => setTextos((t) => ({ ...t, [campo.chave]: e.target.value }))}
                />
              </div>
            ))}
            {erro && (
              <MimoAviso tom="erro" role="alert">
                {erro}
              </MimoAviso>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAberto(false)} disabled={salvando}>
                Cancelar
              </Button>
              <Button type="submit" disabled={salvando}>
                {salvando ? "Salvando…" : "Salvar metas"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
