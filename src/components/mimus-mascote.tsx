import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ButtonHTMLAttributes,
} from "react";
import { topoSeguroMimus } from "@/lib/mimus-movimento";
import { cn } from "@/lib/utils";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { chatAberto: boolean };

export const MimusMascote = forwardRef<HTMLButtonElement, Props>(function MimusMascote(
  { chatAberto, className, ...props },
  ref,
) {
  const botao = useRef<HTMLButtonElement>(null);
  const [topoMobile, setTopoMobile] = useState<number | null>(null);
  const [ocultoMobile, setOcultoMobile] = useState(false);
  useImperativeHandle(ref, () => botao.current as HTMLButtonElement);

  useEffect(() => {
    const medir = () => {
      if (innerWidth >= 768) {
        setTopoMobile(null);
        setOcultoMobile(false);
        return;
      }
      const barras = document.querySelectorAll<HTMLElement>("[data-mimo-toolbar]");
      const base = Math.max(0, ...Array.from(barras, (barra) => barra.getBoundingClientRect().bottom));
      const topo = topoSeguroMimus(innerWidth, innerHeight, base);
      setTopoMobile(topo);
      setOcultoMobile(topo === null);
    };
    const quadro = requestAnimationFrame(medir);
    const observador = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    document.querySelectorAll<HTMLElement>("[data-mimo-toolbar]").forEach((barra) =>
      observador?.observe(barra),
    );
    addEventListener("resize", medir);
    return () => {
      cancelAnimationFrame(quadro);
      observador?.disconnect();
      removeEventListener("resize", medir);
    };
  }, []);

  return (
    <button
      {...props}
      ref={botao}
      type="button"
      aria-label={chatAberto ? "Fechar conversa com o Mimus" : "Abrir conversa com o Mimus"}
      hidden={ocultoMobile}
      data-posicao-pronta={topoMobile !== null || undefined}
      className={cn(
        "fixed right-[max(0.75rem,env(safe-area-inset-right))] z-40 grid size-[4.75rem] place-items-center rounded-2xl border border-orange-500/35 bg-background/90 shadow-[0_10px_28px_-10px_rgba(234,88,12,0.75)] backdrop-blur-sm outline-none transition-[transform,opacity,box-shadow] duration-200 hover:scale-105 hover:shadow-[0_12px_32px_-8px_rgba(234,88,12,0.8)] focus-visible:scale-105 focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 motion-reduce:transition-none md:top-[max(1rem,env(safe-area-inset-top))]",
        topoMobile === null && "max-md:opacity-0",
        className,
      )}
      style={topoMobile === null ? undefined : { top: topoMobile }}
    >
      <span aria-hidden="true" className="absolute inset-1 rounded-xl bg-orange-400/10" />
      <img
        src="/mimo/mimus-pixel.png"
        alt=""
        draggable={false}
        width={256}
        height={256}
        className="relative size-[4.35rem] object-contain [image-rendering:pixelated]"
      />
      <span className="sr-only">Mimus</span>
    </button>
  );
});
