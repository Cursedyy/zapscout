import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  encaixarMimusNaBorda,
  limitesMimus,
  limitarPontoMimus,
  posicoesPasseioMimus,
  TAMANHO_MIMUS,
  type PontoMimus,
} from "@/lib/mimus-movimento";
import { cn } from "@/lib/utils";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { chatAberto: boolean };
type Arraste = { pointerId: number; inicio: PontoMimus; origem: PontoMimus; moveu: boolean };

const PAUSA_APOS_INTERACAO = 5_000;
const INTERVALO_PASSEIO = 8_000;

export const MimusMascote = forwardRef<HTMLButtonElement, Props>(function MimusMascote(
  { chatAberto, className, onClick, onFocus, onBlur, onPointerEnter, onPointerLeave, ...props },
  ref,
) {
  const botao = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => botao.current as HTMLButtonElement);
  const [ponto, setPonto] = useState<PontoMimus>(() => ({
    x: typeof window === "undefined" ? 0 : limitesMimus(innerWidth, innerHeight).direita,
    y:
      typeof window === "undefined"
        ? 0
        : (limitesMimus(innerWidth, innerHeight).topo +
            limitesMimus(innerWidth, innerHeight).base) /
          2,
  }));
  const [interagindo, setInteragindo] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [oculta, setOculta] = useState(false);
  const [reduzirMovimento, setReduzirMovimento] = useState(false);
  const arraste = useRef<Arraste | null>(null);
  const suprimirClique = useRef(false);
  const pausaAte = useRef(0);
  const etapa = useRef(0);

  const pausarRecentemente = useCallback(() => {
    pausaAte.current = Date.now() + PAUSA_APOS_INTERACAO;
  }, []);

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const atualizar = () => setReduzirMovimento(media.matches);
    atualizar();
    media.addEventListener?.("change", atualizar);
    return () => media.removeEventListener?.("change", atualizar);
  }, []);

  useEffect(() => {
    const redimensionar = () => {
      const limites = limitesMimus(innerWidth, innerHeight);
      setPonto((atual) => encaixarMimusNaBorda(atual, limites));
    };
    const visibilidade = () => setOculta(document.hidden);
    redimensionar();
    visibilidade();
    addEventListener("resize", redimensionar);
    document.addEventListener("visibilitychange", visibilidade);
    return () => {
      removeEventListener("resize", redimensionar);
      document.removeEventListener("visibilitychange", visibilidade);
    };
  }, []);

  useEffect(() => {
    if (reduzirMovimento || interagindo || arrastando || chatAberto || oculta) return;
    const id = window.setInterval(() => {
      if (Date.now() < pausaAte.current) return;
      const posicoes = posicoesPasseioMimus(limitesMimus(innerWidth, innerHeight));
      etapa.current = (etapa.current + 1) % posicoes.length;
      setPonto(posicoes[etapa.current]);
    }, INTERVALO_PASSEIO);
    return () => clearInterval(id);
  }, [arrastando, chatAberto, interagindo, oculta, reduzirMovimento]);

  function iniciarArraste(evento: ReactPointerEvent<HTMLButtonElement>) {
    if (evento.button !== 0) return;
    evento.currentTarget.setPointerCapture(evento.pointerId);
    arraste.current = {
      pointerId: evento.pointerId,
      inicio: { x: evento.clientX, y: evento.clientY },
      origem: ponto,
      moveu: false,
    };
    setInteragindo(true);
    pausarRecentemente();
  }

  function mover(evento: ReactPointerEvent<HTMLButtonElement>) {
    const atual = arraste.current;
    if (!atual || atual.pointerId !== evento.pointerId) return;
    const dx = evento.clientX - atual.inicio.x;
    const dy = evento.clientY - atual.inicio.y;
    if (Math.hypot(dx, dy) > 5) {
      atual.moveu = true;
      setArrastando(true);
      setPonto(
        limitarPontoMimus(
          { x: atual.origem.x + dx, y: atual.origem.y + dy },
          limitesMimus(innerWidth, innerHeight),
        ),
      );
    }
  }

  function terminarArraste(evento: ReactPointerEvent<HTMLButtonElement>) {
    const atual = arraste.current;
    if (!atual || atual.pointerId !== evento.pointerId) return;
    if (atual.moveu) {
      suprimirClique.current = true;
      setPonto((valor) => encaixarMimusNaBorda(valor, limitesMimus(innerWidth, innerHeight)));
    }
    arraste.current = null;
    setArrastando(false);
    setInteragindo(false);
    pausarRecentemente();
  }

  return (
    <button
      {...props}
      ref={botao}
      type="button"
      aria-label="Abrir conversa com o Mimus"
      onClick={(evento) => {
        if (suprimirClique.current) {
          suprimirClique.current = false;
          evento.preventDefault();
          evento.stopPropagation();
          return;
        }
        onClick?.(evento);
      }}
      onFocus={(evento) => {
        setInteragindo(true);
        pausarRecentemente();
        onFocus?.(evento);
      }}
      onBlur={(evento) => {
        setInteragindo(false);
        pausarRecentemente();
        onBlur?.(evento);
      }}
      onPointerEnter={(evento) => {
        setInteragindo(true);
        onPointerEnter?.(evento);
      }}
      onPointerLeave={(evento) => {
        if (!arraste.current) setInteragindo(false);
        pausarRecentemente();
        onPointerLeave?.(evento);
      }}
      onPointerDown={iniciarArraste}
      onPointerMove={mover}
      onPointerUp={terminarArraste}
      onPointerCancel={terminarArraste}
      data-arrastando={arrastando || undefined}
      data-reduced-motion={reduzirMovimento || undefined}
      className={cn(
        "fixed z-40 grid touch-none select-none place-items-center rounded-full border border-primary/35 bg-gradient-to-br from-primary/25 via-card/95 to-secondary/25 shadow-[0_10px_30px_-8px_hsl(var(--primary)/0.65)] backdrop-blur-sm outline-none ring-offset-2 ring-offset-background transition-[transform,box-shadow,opacity] duration-[6000ms] ease-in-out hover:scale-110 hover:shadow-[0_14px_34px_-8px_hsl(var(--primary)/0.8)] focus-visible:scale-110 focus-visible:ring-2 focus-visible:ring-ring data-[arrastando]:scale-110 data-[arrastando]:cursor-grabbing data-[arrastando]:duration-0 motion-reduce:transition-none",
        className,
      )}
      style={{
        width: TAMANHO_MIMUS,
        height: TAMANHO_MIMUS,
        left: 0,
        top: 0,
        transform: `translate3d(${ponto.x}px, ${ponto.y}px, 0)`,
      }}
    >
      <span className="absolute inset-1 rounded-full bg-primary/10 blur-sm" aria-hidden="true" />
      <img
        src="/mimo/mimus-mascote-v1.png"
        alt=""
        draggable={false}
        width={1199}
        height={1312}
        className="relative h-[64px] w-auto object-contain drop-shadow-md"
      />
      <span className="sr-only">Mimus</span>
    </button>
  );
});
