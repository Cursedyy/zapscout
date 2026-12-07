import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { FileDown, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DESCONTO_SUFRAMA_BPS, dinheiro, type Suframa } from "@/lib/mimo-pedido";
import {
  deBase64,
  paraBase64,
  validarComprovante,
  LIMITE_COMPROVANTE_BYTES,
} from "@/lib/mimo-suframa";
import { abrirComprovanteSuframa, enviarComprovanteSuframa } from "@/lib/mimo-suframa.functions";

type Props = {
  leadId: string | null;
  valor: Suframa | undefined;
  desconto: number;
  editavel: boolean;
  onChange: (valor: Suframa | undefined) => void;
};

/** Desconto SUFRAMA com inscrição e comprovante em PDF; usado em Produtos (Desconto) e em Pagamento. */
export function SuframaPedido(props: Props) {
  const { leadId, valor, desconto, editavel, onChange } = props;
  const enviar = useServerFn(enviarComprovanteSuframa);
  const abrir = useServerFn(abrirComprovanteSuframa);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const campo = useRef<HTMLInputElement>(null);
  // O envio é assíncrono: ao terminar, aplica sobre o pedido atual, não sobre o de quando começou.
  const atual = useRef(props);
  atual.current = props;

  async function executar(fn: () => Promise<void>) {
    setErro("");
    setOcupado(true);
    try {
      await fn();
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      setErro(m && !/^[[{]/.test(m) ? m : "Não foi possível concluir. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }
  const anexar = (arquivo: File) =>
    executar(async () => {
      if (!leadId) throw new Error("Selecione o cliente antes de anexar.");
      if (arquivo.size > LIMITE_COMPROVANTE_BYTES)
        throw new Error("O comprovante precisa ter até 5 MB.");
      const bytes = new Uint8Array(await arquivo.arrayBuffer());
      validarComprovante(bytes);
      const { id } = await enviar({ data: { leadId, base64: paraBase64(bytes) } });
      const agora = atual.current;
      if (agora.leadId !== leadId || !agora.valor) return;
      agora.onChange({ ...agora.valor, comprovante: { id, nome: arquivo.name.slice(-160) } });
    });
  const baixar = (c: NonNullable<Suframa["comprovante"]>) =>
    executar(async () => {
      if (!leadId) return;
      const { base64 } = await abrir({ data: { leadId, id: c.id } });
      const url = URL.createObjectURL(new Blob([deBase64(base64)], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = c.nome;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

  return (
    <section
      aria-label="Desconto SUFRAMA"
      className="grid gap-3 rounded-lg border border-border p-4 sm:col-span-2 sm:grid-cols-2"
    >
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input
          type="checkbox"
          disabled={!editavel}
          checked={!!valor}
          onChange={(e) =>
            onChange(e.target.checked ? { inscricao: "", bps: DESCONTO_SUFRAMA_BPS } : undefined)
          }
        />
        Cliente SUFRAMA · {DESCONTO_SUFRAMA_BPS / 100}% de desconto
      </label>
      {valor && (
        <>
          <label className="grid gap-2 text-sm">
            Inscrição SUFRAMA
            <Input
              inputMode="numeric"
              placeholder="9 dígitos"
              disabled={!editavel}
              value={valor.inscricao}
              onChange={(e) =>
                onChange({ ...valor, inscricao: e.target.value.replace(/[^0-9]/g, "").slice(0, 9) })
              }
            />
          </label>
          <div className="grid content-start gap-2 text-sm">
            Comprovante SUFRAMA (PDF)
            <div className="flex flex-wrap items-center gap-2">
              {valor.comprovante && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="max-w-full"
                  disabled={ocupado}
                  onClick={() => void baixar(valor.comprovante!)}
                >
                  <FileDown />
                  <span className="truncate">{valor.comprovante.nome}</span>
                </Button>
              )}
              {editavel && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={ocupado || !leadId}
                  onClick={() => campo.current?.click()}
                >
                  <Paperclip />
                  {ocupado ? "Aguarde…" : valor.comprovante ? "Trocar" : "Anexar PDF"}
                </Button>
              )}
              {editavel && valor.comprovante && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label="Remover comprovante"
                  disabled={ocupado}
                  onClick={() => onChange({ inscricao: valor.inscricao, bps: valor.bps })}
                >
                  <X />
                </Button>
              )}
              <input
                ref={campo}
                type="file"
                accept="application/pdf,.pdf"
                aria-label="Arquivo do comprovante SUFRAMA"
                className="hidden"
                onChange={(e) => {
                  const arquivo = e.target.files?.[0];
                  e.target.value = "";
                  if (arquivo) void anexar(arquivo);
                }}
              />
            </div>
            {!valor.comprovante && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                {leadId
                  ? "Anexe o comprovante de inscrição do cliente (até 5 MB)."
                  : "Selecione o cliente para anexar o comprovante."}
              </p>
            )}
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Desconto SUFRAMA: {dinheiro(desconto)}, aplicado antes do Pix e do desconto do pedido. O
            frete fica de fora.
          </p>
        </>
      )}
      {erro && (
        <p role="alert" className="text-sm text-destructive sm:col-span-2">
          {erro}
        </p>
      )}
    </section>
  );
}
