import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { diaLocal } from "@/lib/mimo-dashboard";
import { whatsappsParadosMimo } from "@/lib/mimo-whatsapp-parado.functions";
import { MimoAviso } from "./mimo-ui";

const CINCO_MINUTOS = 5 * 60_000;
const dia = (iso: string) => diaLocal(iso).slice(5).split("-").reverse().join("/");

/** Avisa a gestão quando o WhatsApp de um vendedor para de registrar: sem ele, o funil perde os contatos. */
export function MimoWhatsappParado() {
  const consultar = useServerFn(whatsappsParadosMimo);
  const q = useQuery({
    queryKey: ["mimo-whatsapps-parados"],
    queryFn: () => consultar(),
    staleTime: CINCO_MINUTOS,
    refetchInterval: CINCO_MINUTOS,
    retry: 1,
  });
  if (q.isError)
    return (
      <p className="text-xs text-muted-foreground">
        Não foi possível conferir agora se os WhatsApps dos vendedores estão registrando.
      </p>
    );
  return q.data?.map((n) => {
    const desde = n.ultimaMensagem
      ? `Última mensagem registrada em ${dia(n.ultimaMensagem)}.`
      : `Nenhuma mensagem registrada desde a conexão, em ${dia(n.confirmadoEm)}.`;
    return (
      <MimoAviso
        key={`${n.nome}-${n.final}`}
        tom={n.situacao === "caiu" ? "erro" : "atencao"}
        role="alert"
      >
        <strong>
          {n.situacao === "caiu"
            ? `O WhatsApp de ${n.nome} (final ${n.final}) está desconectado.`
            : `O WhatsApp de ${n.nome} (final ${n.final}) não registra conversas.`}
        </strong>{" "}
        {desde}{" "}
        {n.situacao === "caiu"
          ? `Os contatos feitos por esse número não entram no funil. Para voltar, ${n.nome} entra no painel com o próprio login, abre Atendimento › WhatsApp e lê o QR Code.`
          : `Confira com ${n.nome} se houve atendimento nesses dias. Se houve, é preciso conectar o número de novo em Atendimento › WhatsApp.`}
      </MimoAviso>
    );
  });
}
