import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoAviso } from "@/components/mimo-ui";
import { avisarClienteMimo } from "@/lib/mimo-rastreamento.functions";
import { textoAvisoCliente, TENTATIVAS_AVISO, type StatusAviso } from "@/lib/mimo-rastreamento-aviso";

const SITUACAO = {
  enviado: "Cliente já avisado deste status pelo painel.",
  incerto:
    "O último aviso ficou sem confirmação do WhatsApp. Confira a conversa antes de avisar de novo.",
  em_andamento: "Um aviso deste pedido está sendo enviado agora.",
  esgotado: `As ${TENTATIVAS_AVISO} tentativas pelo painel falharam. Copie a mensagem e envie pelo WhatsApp.`,
} as const;
const RESULTADO: Record<string, string> = {
  enviada: "Aviso enviado ao cliente.",
  incerta: "O WhatsApp não confirmou o envio. Confira a conversa antes de tentar de novo.",
  em_andamento: "Há outro envio em andamento nesta conversa. Tente em instantes.",
  envio_pendente:
    "Há um envio sem confirmação nesta conversa. Confira a conversa, copie a mensagem e envie pelo seu WhatsApp.",
  linha_indisponivel:
    "Sua linha de fechamento está indisponível. Confira a conexão no menu WhatsApp.",
  destino_indisponivel: "Confira o telefone do lead deste pedido antes de enviar.",
  bloqueada: "Este cliente pediu para não receber mensagens.",
};

type Props = { pedidoId: string; status: StatusAviso };

export function MimoRastreamentoAviso({ pedidoId, status }: Props) {
  const [aberto, setAberto] = useState(false);
  return (
    <section className="border-t border-border pt-3 lg:col-span-3" aria-label="Aviso ao cliente">
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-expanded={aberto}
        onClick={() => setAberto(!aberto)}
      >
        {aberto ? "Ocultar aviso ao cliente" : "Avisar cliente"}
      </Button>
      {aberto && <Aviso pedidoId={pedidoId} status={status} />}
    </section>
  );
}

function Aviso({ pedidoId, status }: Props) {
  const avisar = useServerFn(avisarClienteMimo);
  const [nf, setNf] = useState("");
  const [copiado, setCopiado] = useState(false);
  const previa = useQuery({
    queryKey: ["mimo-aviso-cliente", pedidoId, status],
    queryFn: () => avisar({ data: { pedidoId, status, nf: "", enviar: false } }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const envio = useMutation({
    mutationFn: () => avisar({ data: { pedidoId, status, nf, enviar: true } }),
    onSuccess: () => void previa.refetch(),
  });

  if (previa.isPending)
    return (
      <p className="mt-3 text-sm text-muted-foreground" role="status">
        Preparando a mensagem…
      </p>
    );
  if (previa.isError)
    return (
      <MimoAviso tom="erro" role="alert" className="mt-3">
        {previa.error.message}
      </MimoAviso>
    );
  const { dados, canal, situacao } = previa.data;
  const texto = textoAvisoCliente({ ...dados, nf });
  const resultado = envio.data?.estado;

  return (
    <div className="mt-3 grid gap-3 text-sm">
      {dados.status === "faturado" && (
        <label className="grid max-w-xs gap-1">
          Número da NF (opcional)
          <Input
            value={nf}
            maxLength={20}
            onChange={(e) => setNf(e.target.value.replace(/[^0-9A-Za-z./-]/g, ""))}
          />
        </label>
      )}
      <p className="whitespace-pre-wrap rounded-xl bg-muted p-3" aria-label="Mensagem ao cliente">
        {texto}
      </p>
      {situacao !== "enviar" && <MimoAviso tom="atencao">{SITUACAO[situacao]}</MimoAviso>}
      {canal.tipo === "telefone" && situacao !== "enviado" && (
        <MimoAviso tom="atencao">
          Sem envio pelo painel (lead sem telefone ou sem linha de fechamento sua). Abra no WhatsApp
          ou copie a mensagem.
        </MimoAviso>
      )}
      {canal.tipo === "nenhum" && (
        <MimoAviso tom="atencao">Pedido sem telefone do cliente. Copie a mensagem.</MimoAviso>
      )}
      {resultado && (
        <MimoAviso tom={resultado === "enviada" ? "ativo" : "erro"} role="alert">
          {RESULTADO[resultado] ?? "Não foi possível enviar. Tente novamente."}
        </MimoAviso>
      )}
      {envio.isError && (
        <MimoAviso tom="erro" role="alert">
          {envio.error.message}
        </MimoAviso>
      )}
      <div className="flex flex-wrap gap-2">
        {canal.tipo === "conversa" && situacao === "enviar" && (
          <Button type="button" size="sm" disabled={envio.isPending} onClick={() => envio.mutate()}>
            {envio.isPending ? "Enviando…" : "Enviar pelo WhatsApp"}
          </Button>
        )}
        {canal.tipo === "telefone" && situacao !== "enviado" && (
          <Button asChild size="sm" variant="outline">
            <a
              href={`https://wa.me/${canal.telefone}?text=${encodeURIComponent(texto)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Abrir no WhatsApp
            </a>
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void navigator.clipboard.writeText(texto).then(() => setCopiado(true))}
        >
          {copiado ? "Mensagem copiada" : "Copiar mensagem"}
        </Button>
      </div>
    </div>
  );
}
