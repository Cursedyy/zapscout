import { useEffect } from "react";
import { toast } from "sonner";
import { MENSAGEM_VERSAO_NOVA } from "@/lib/versao-nova";

/**
 * O Vite dispara "vite:preloadError" quando um arquivo carregado sob demanda (tela, jsPDF...) não
 * existe mais porque o site foi publicado de novo. Em vez de só falhar, avisa e oferece recarregar.
 * Não recarrega sozinho para não perder o que está sendo digitado.
 */
export function AvisoVersaoNova() {
  useEffect(() => {
    const avisar = () =>
      toast.warning(MENSAGEM_VERSAO_NOVA, {
        id: "versao-nova",
        duration: Infinity,
        action: { label: "Recarregar", onClick: () => window.location.reload() },
      });
    window.addEventListener("vite:preloadError", avisar);
    return () => window.removeEventListener("vite:preloadError", avisar);
  }, []);
  return null;
}
