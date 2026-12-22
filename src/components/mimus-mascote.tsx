import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { MARGEM_MIMUS, TAMANHO_MIMUS, topoSeguroMimus } from "@/lib/mimus-movimento";
import { cn } from "@/lib/utils";

const CHAVE_POSICAO = "mimo:mimus-posicao";
const LIMIAR_ARRASTO = 5;
const PASSO_TECLADO = 24;
const SETAS: Record<string, [number, number]> = {
  ArrowLeft: [-PASSO_TECLADO, 0],
  ArrowRight: [PASSO_TECLADO, 0],
  ArrowUp: [0, -PASSO_TECLADO],
  ArrowDown: [0, PASSO_TECLADO],
};

type Posicao = { x: number; y: number };

const limitar = (valor: number, tela: number) =>
  Math.max(MARGEM_MIMUS, Math.min(tela - TAMANHO_MIMUS - MARGEM_MIMUS, valor));

// No CSS, para o Mimus continuar visível quando a janela encolhe, sem perder o lugar escolhido.
const dentroDaTela = (valor: number, tela: "100vw" | "100dvh") =>
  `max(${MARGEM_MIMUS}px, min(${valor}px, calc(${tela} - ${TAMANHO_MIMUS + MARGEM_MIMUS}px)))`;

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { chatAberto: boolean };

export const MimusMascote = forwardRef<HTMLButtonElement, Props>(function MimusMascote(
  { chatAberto, className, onClick, ...props },
  ref,
) {
  const botao = useRef<HTMLButtonElement>(null);
  const [topoMobile, setTopoMobile] = useState<number | null>(null);
  const [ocultoMobile, setOcultoMobile] = useState(false);
  const [posicao, setPosicao] = useState<Posicao | null>(null);
  const arrasto = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const arrastou = useRef(false);
  useImperativeHandle(ref, () => botao.current as HTMLButtonElement);

  useEffect(() => {
    try {
      const salva = JSON.parse(localStorage.getItem(CHAVE_POSICAO) ?? "null");
      if (Number.isFinite(salva?.x) && Number.isFinite(salva?.y)) setPosicao(salva);
    } catch {
      // Sem armazenamento, o Mimus fica no canto padrão.
    }
  }, []);

  function mover(x: number, y: number) {
    const nova = { x: limitar(x, innerWidth), y: limitar(y, innerHeight) };
    setPosicao(nova);
    try {
      localStorage.setItem(CHAVE_POSICAO, JSON.stringify(nova));
    } catch {
      // Sem armazenamento, a posição vale até recarregar.
    }
  }

  function aoPressionar(e: PointerEvent<HTMLButtonElement>) {
    arrastou.current = false;
    if (e.button !== 0) return;
    const { offsetLeft, offsetTop } = e.currentTarget;
    arrasto.current = {
      x: e.clientX,
      y: e.clientY,
      dx: e.clientX - offsetLeft,
      dy: e.clientY - offsetTop,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function aoArrastar(e: PointerEvent<HTMLButtonElement>) {
    const inicio = arrasto.current;
    if (!inicio) return;
    if (Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) > LIMIAR_ARRASTO)
      arrastou.current = true;
    if (arrastou.current) mover(e.clientX - inicio.dx, e.clientY - inicio.dy);
  }

  function aoTeclar(e: KeyboardEvent<HTMLButtonElement>) {
    const seta = SETAS[e.key];
    if (!seta) return;
    e.preventDefault();
    mover(e.currentTarget.offsetLeft + seta[0], e.currentTarget.offsetTop + seta[1]);
  }

  useEffect(() => {
    const medir = () => {
      if (innerWidth >= 768) {
        setTopoMobile(null);
        setOcultoMobile(false);
        return;
      }
      const barras = document.querySelectorAll<HTMLElement>("[data-mimo-toolbar]");
      const base = Math.max(
        0,
        ...Array.from(barras, (barra) => barra.getBoundingClientRect().bottom),
      );
      const topo = topoSeguroMimus(innerWidth, innerHeight, base);
      setTopoMobile(topo);
      setOcultoMobile(topo === null);
    };
    const quadro = requestAnimationFrame(medir);
    const observador = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    document
      .querySelectorAll<HTMLElement>("[data-mimo-toolbar]")
      .forEach((barra) => observador?.observe(barra));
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
      title="Arraste (ou use as setas do teclado) para mudar o Mimus de lugar"
      onPointerDown={aoPressionar}
      onPointerMove={aoArrastar}
      onPointerUp={() => (arrasto.current = null)}
      onPointerCancel={() => {
        arrasto.current = null;
        arrastou.current = false;
      }}
      onKeyDown={aoTeclar}
      onClick={(e) => {
        // Soltar depois de arrastar também gera um clique, que não deve abrir a conversa.
        if (arrastou.current) arrastou.current = false;
        else onClick?.(e);
      }}
      aria-label={chatAberto ? "Fechar conversa com o Mimus" : "Abrir conversa com o Mimus"}
      hidden={ocultoMobile && !posicao}
      data-posicao-pronta={topoMobile !== null || undefined}
      className={cn(
        "fixed touch-none select-none active:cursor-grabbing right-[max(0.75rem,env(safe-area-inset-right))] z-40 grid size-[4.75rem] place-items-center rounded-2xl border border-orange-500/35 bg-background/90 shadow-[0_10px_28px_-10px_rgba(234,88,12,0.75)] backdrop-blur-sm outline-none transition-[transform,opacity,box-shadow] duration-200 hover:scale-105 hover:shadow-[0_12px_32px_-8px_rgba(234,88,12,0.8)] focus-visible:scale-105 focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 motion-reduce:transition-none md:top-[max(1rem,env(safe-area-inset-top))]",
        topoMobile === null && !posicao && "max-md:opacity-0",
        className,
      )}
      style={
        posicao
          ? {
              left: dentroDaTela(posicao.x, "100vw"),
              top: dentroDaTela(posicao.y, "100dvh"),
              right: "auto",
            }
          : topoMobile === null
            ? undefined
            : { top: topoMobile }
      }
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
