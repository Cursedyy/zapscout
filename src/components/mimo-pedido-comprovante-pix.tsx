import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Eye, Loader2, Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MimoAviso } from "@/components/mimo-ui";
import { supabase } from "@/integrations/supabase/client";
import { mimeDoArquivo } from "@/lib/mimo-credito-historico";
import {
  BUCKET_COMPROVANTE_PIX,
  TAMANHO_MAXIMO_COMPROVANTE,
  nomeExibidoComprovante,
} from "@/lib/mimo-comprovante-pix";
import {
  abrirComprovantePixMimo,
  conferirComprovantePixMimo,
  listarComprovantesPixMimo,
  prepararComprovantePixMimo,
  removerComprovantePixMimo,
} from "@/lib/mimo-comprovante-pix.functions";

export function ComprovantesPix({ pedidoId, gestao }: { pedidoId: string; gestao: boolean }) {
  const listar = useServerFn(listarComprovantesPixMimo);
  const preparar = useServerFn(prepararComprovantePixMimo);
  const conferir = useServerFn(conferirComprovantePixMimo);
  const abrir = useServerFn(abrirComprovantePixMimo);
  const remover = useServerFn(removerComprovantePixMimo);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const client = useQueryClient();
  // O Painel de pedidos mostra a contagem por pedido; ela é relida quando um anexo entra ou sai.
  const atualizar = async () => {
    await q.refetch();
    void client.invalidateQueries({ queryKey: ["mimo-comprovantes-pedidos"] });
  };
  const q = useQuery({
    queryKey: ["mimo-comprovante-pix", pedidoId],
    queryFn: () => listar({ data: { pedidoId } }),
  });

  const executar = async (fn: () => Promise<void>) => {
    setOcupado(true);
    setErro("");
    try {
      await fn();
    } catch (e) {
      setErro(e instanceof Error && e.message ? e.message : "Não foi possível concluir.");
    } finally {
      setOcupado(false);
    }
  };

  const enviar = (file: File) =>
    executar(async () => {
      const mime = mimeDoArquivo(file.name, file.type);
      if (!mime) throw Error("Envie um PDF, JPG ou PNG.");
      if (!file.size || file.size > TAMANHO_MAXIMO_COMPROVANTE)
        throw Error("O arquivo precisa ter até 10 MB.");
      const alvo = await preparar({
        data: { pedidoId, nome: file.name, mime, tamanho: file.size },
      });
      const up = await supabase.storage
        .from(BUCKET_COMPROVANTE_PIX)
        .uploadToSignedUrl(alvo.path, alvo.token, file, { contentType: mime });
      if (up.error) throw Error("Falha ao enviar o arquivo. Tente de novo.");
      await conferir({ data: { pedidoId, arquivo: alvo.arquivo } });
      await atualizar();
    });

  return (
    <div className="space-y-3 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Comprovante de pagamento</h3>
        <Button asChild size="sm" variant="outline">
          <label className="cursor-pointer focus-within:ring-2 focus-within:ring-ring">
            {ocupado ? (
              <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
            ) : (
              <Paperclip aria-hidden="true" />
            )}
            Anexar comprovante
            <input
              type="file"
              className="sr-only"
              accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
              disabled={ocupado}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void enviar(file);
              }}
            />
          </label>
        </Button>
      </div>
      {(erro || q.isError) && (
        <MimoAviso tom="erro" role="alert">
          {erro || q.error?.message}
        </MimoAviso>
      )}
      {q.data?.length ? (
        <ul className="space-y-1 text-sm">
          {q.data.map((c) => (
            <li key={c.arquivo} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 break-all">
                {nomeExibidoComprovante(c.arquivo)}
                {c.enviadoEm && (
                  <span className="text-muted-foreground">
                    {" "}
                    · {new Date(c.enviadoEm).toLocaleString("pt-BR")}
                  </span>
                )}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={ocupado}
                onClick={() => {
                  // A janela abre já no clique para o navegador não bloquear o pop-up.
                  const janela = window.open("", "_blank");
                  void executar(async () => {
                    try {
                      const { url } = await abrir({ data: { pedidoId, arquivo: c.arquivo } });
                      if (janela) janela.location.href = url;
                      else window.location.assign(url);
                    } catch (e) {
                      janela?.close();
                      throw e;
                    }
                  });
                }}
              >
                <Eye aria-hidden="true" />
                Ver
              </Button>
              {gestao && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={ocupado}
                  aria-label={`Remover ${nomeExibidoComprovante(c.arquivo)}`}
                  onClick={() => {
                    if (!window.confirm("Remover este comprovante?")) return;
                    void executar(async () => {
                      await remover({ data: { pedidoId, arquivo: c.arquivo } });
                      await atualizar();
                    });
                  }}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        q.data && <p className="text-sm text-muted-foreground">Nenhum comprovante anexado.</p>
      )}
      <p className="text-xs text-muted-foreground">
        Pix, entrada ou frete antecipado: PDF, JPG ou PNG até 10 MB. Anexar não confirma o
        recebimento.
      </p>
    </div>
  );
}
