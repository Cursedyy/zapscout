import { FONTE_MARCA_URL, TEMA_MIMO } from "@/lib/mimo-tema";

/** Caminho dentro do painel MiMo: decide o carregamento antes de o layout /mimo montar. */
export const ehCaminhoMimo = (pathname: string): boolean =>
  pathname === "/mimo" || pathname.startsWith("/mimo/");

/**
 * Carregamento de tela cheia com a identidade MiMo (ticket #67). Leva o próprio
 * data-theme: funciona mesmo quando o <html> ainda não recebeu o tema. Sem estado,
 * então já sai pronto no primeiro quadro (inclusive no HTML do servidor).
 */
export function MimoTelaCarregando({ texto = "Preparando o painel…" }: { texto?: string }) {
  return (
    <div
      data-theme={TEMA_MIMO}
      role="status"
      aria-live="polite"
      className="mimo-app fixed inset-0 z-[90] grid place-items-center bg-background"
    >
      <link rel="stylesheet" href={FONTE_MARCA_URL} />
      <div className="flex flex-col items-center">
        <img
          src="/mimo/logo-marca.png"
          alt="MiMo. Esse Pode!"
          width={172}
          height={147}
          className="h-28 w-auto"
        />
        <p className="font-display mt-6 text-base">{texto}</p>
        <div aria-hidden="true" className="mt-4 flex gap-2">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="size-2 rounded-full bg-primary motion-safe:animate-pulse"
              style={{ animationDelay: `${i * 0.2}s` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
