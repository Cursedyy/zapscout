import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BrainCircuit, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MimoAviso, MimoCabecalho, MimoRecolhivel, mimoCartao } from "@/components/mimo-ui";
import {
  layoutCaderno,
  mapaCerebroSchema,
  nomeAreaCerebro,
  type LayoutCaderno,
  type MapaCerebro,
} from "@/lib/mimo-cerebro-mapa";
import { carregarMapaCerebroMimo, salvarMapaCerebroMimo } from "@/lib/mimo-cerebro-mapa.functions";

const SERIFA = 'Georgia, "Times New Roman", serif';
const data = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Reads the vault's grafo.json and keeps names, areas, links and the texts the Mimus reads. */
async function lerArquivoMapa(arquivo: File): Promise<MapaCerebro> {
  if (arquivo.size > 5 * 1024 * 1024) throw Error("O arquivo do mapa precisa ter até 5 MB.");
  let bruto: unknown;
  try {
    bruto = JSON.parse(await arquivo.text());
  } catch {
    throw Error("Escolha o arquivo grafo.json do cofre.");
  }
  const ok = mapaCerebroSchema.safeParse(bruto);
  if (!ok.success) throw Error("Esse arquivo não é o grafo.json do cofre.");
  return ok.data;
}

export function MimoCerebroMapaPage() {
  const client = useQueryClient();
  const carregar = useServerFn(carregarMapaCerebroMimo);
  const salvar = useServerFn(salvarMapaCerebroMimo);
  const q = useQuery({ queryKey: ["mimo-cerebro-mapa"], queryFn: () => carregar() });
  const [aviso, setAviso] = useState("");
  const envio = useMutation({
    mutationFn: async (arquivo: File) => salvar({ data: await lerArquivoMapa(arquivo) }),
    onSuccess: (r) => {
      setAviso(`Mapa atualizado: ${r.notas} notas e ${r.ligacoes} ligações.`);
      void client.invalidateQueries({ queryKey: ["mimo-cerebro-mapa"] });
    },
    onError: (e) => setAviso(e instanceof Error ? e.message : "Não foi possível atualizar o mapa."),
  });
  const mapa = q.data?.mapa ?? null;

  return (
    <section
      className="mx-auto max-w-6xl space-y-5 px-4 py-6 md:px-8 md:py-8"
      aria-labelledby="mapa-titulo"
    >
      <MimoCabecalho
        faixa="Atendimento"
        id="mapa-titulo"
        titulo="Mapa do cérebro"
        icon={BrainCircuit}
        descricao="Tudo o que o agente sabe, por área: cada ponto é uma nota do cérebro e cada linha, uma ligação entre elas."
      />
      {q.isLoading && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Carregando o mapa…
        </p>
      )}
      {q.isError && (
        <MimoAviso tom="erro">Não foi possível carregar o mapa. Recarregue a página.</MimoAviso>
      )}
      {q.data && !q.data.pronto && (
        <MimoAviso tom="atencao">
          O banco ainda não tem o espaço do mapa. Falta aplicar o SQL do mapa do cérebro.
        </MimoAviso>
      )}
      {q.data?.pronto && !mapa && (
        <MimoAviso>
          {q.data.atualiza
            ? "O mapa ainda não foi enviado. Use “Atualizar o mapa” abaixo com o arquivo do cofre."
            : "O mapa ainda não foi enviado pela gestão."}
        </MimoAviso>
      )}
      {mapa && <Caderno mapa={mapa} atualizadoEm={q.data?.atualizadoEm ?? null} />}

      {q.data?.atualiza && (
        <MimoRecolhivel titulo="Atualizar o mapa">
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              O mapa se atualiza sozinho em até 10 minutos quando uma nota do cofre muda e o
              computador do cofre está ligado. Para enviar na hora, rode{" "}
              <code>node _sistema/gerar-grafo.mjs</code> nesse computador e escolha aqui o arquivo{" "}
              <code>Documentos\MiMo-cerebro\_sistema\grafo\grafo.json</code>. O mapa mostra só nomes
              e ligações; os textos das notas ficam no servidor, para o Mimus responder.
            </p>
            <label className="inline-flex">
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                disabled={envio.isPending || !q.data?.pronto}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) {
                    setAviso("");
                    envio.mutate(f);
                  }
                }}
              />
              <span
                className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-4 font-medium hover:bg-muted ${!q.data?.pronto ? "pointer-events-none opacity-50" : ""}`}
              >
                {envio.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Upload className="size-4" />
                )}
                Escolher grafo.json
              </span>
            </label>
            {aviso && <MimoAviso tom={envio.isError ? "erro" : "ativo"}>{aviso}</MimoAviso>}
          </div>
        </MimoRecolhivel>
      )}
    </section>
  );
}

function Caderno({ mapa, atualizadoEm }: { mapa: MapaCerebro; atualizadoEm: string | null }) {
  const L = useMemo(() => layoutCaderno(mapa), [mapa]);
  const palco = useRef<HTMLDivElement>(null);
  const tela = useRef<HTMLCanvasElement>(null);
  const pos = useRef<[number, number][]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [area, setArea] = useState<string | null>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = palco.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setTam({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const cv = tela.current;
    if (!cv || !tam.w) return;
    desenhar(cv, L, tam.w, tam.h, { hover, sel, area }, pos);
  }, [L, tam, hover, sel, area]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setSel(null);
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, []);

  const perto = (e: { clientX: number; clientY: number }) => {
    const r = tela.current!.getBoundingClientRect(),
      mx = e.clientX - r.left,
      my = e.clientY - r.top;
    let melhor: number | null = null,
      dmin = 14;
    pos.current.forEach(([x, y], i) => {
      // An area's name, under its dot, also selects it.
      const d = L.nos[i].hub
        ? Math.min(Math.hypot(x - mx, y - my), Math.hypot((x - mx) * 0.45, y + 22 - my))
        : Math.hypot(x - mx, y - my);
      if (d < dmin) {
        dmin = d;
        melhor = i;
      }
    });
    return melhor;
  };
  const no = sel !== null ? L.nos[sel] : null;
  const nomeNo = (i: number) => (L.nos[i].hub ? nomeAreaCerebro(L.nos[i].area) : L.nos[i].id);

  return (
    <div className={`${mimoCartao} relative overflow-hidden p-0`}>
      <div
        ref={palco}
        className="relative h-[min(72vh,760px)] min-h-[420px]"
        style={{
          backgroundColor: "#FBF8F1",
          backgroundImage: "radial-gradient(rgba(68,64,60,.22) 1px, transparent 1.3px)",
          backgroundSize: "18px 18px",
        }}
      >
        <canvas
          ref={tela}
          className="absolute inset-0 size-full"
          style={{ cursor: hover !== null ? "pointer" : "default", touchAction: "manipulation" }}
          role="img"
          aria-label={`Mapa com ${L.nos.length} notas do cérebro, agrupadas por área em volta do Início`}
          onPointerMove={(e) => setHover(perto(e))}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => setSel(perto(e))}
        />
        <div className="absolute bottom-3 left-3 flex max-w-[calc(100%-24px)] flex-wrap gap-1.5">
          {L.areas.map((a) => (
            <button
              key={a.area}
              type="button"
              aria-pressed={area === a.area}
              onClick={() => setArea(area === a.area ? null : a.area)}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full border bg-[#FFFCF7] px-3 text-xs font-medium text-[#1C1917] shadow-sm aria-pressed:border-[#FC6C12] aria-pressed:ring-1 aria-pressed:ring-[#FC6C12] focus-visible:outline-2 focus-visible:outline-[#FC6C12]"
              style={{ borderColor: area === a.area ? undefined : "#E7E2DA" }}
            >
              <i className="inline-block size-2.5 rounded-full" style={{ background: a.cor }} />
              {a.nome} <b className="font-medium text-[#6B6259]">{a.total}</b>
            </button>
          ))}
        </div>
        {no && (
          <aside
            className="absolute right-3 top-3 w-[min(300px,calc(100%-24px))] rounded-2xl border border-[#E7E2DA] bg-[#FFFCF7] p-4 text-[#1C1917] shadow-lg"
            aria-live="polite"
          >
            <button
              type="button"
              onClick={() => setSel(null)}
              aria-label="Fechar"
              className="absolute right-2 top-2 grid size-8 place-items-center rounded-full text-[#6B6259] hover:bg-[#F5F1EA]"
            >
              <X className="size-4" />
            </button>
            <p className="text-xs text-[#6B6259]">
              {no.area === null ? "Centro do cérebro" : no.hub ? "Área" : nomeAreaCerebro(no.area)}
            </p>
            <h2 className="pr-6 text-lg font-semibold leading-snug" style={{ fontFamily: SERIFA }}>
              {nomeNo(no.i)}
            </h2>
            <p className="text-xs text-[#6B6259]">
              {no.viz.size} {no.viz.size === 1 ? "ligação" : "ligações"}
            </p>
            <ul className="mt-2 max-h-56 overflow-auto text-sm">
              {[...no.viz]
                .sort((a, b) => nomeNo(a).localeCompare(nomeNo(b), "pt-BR"))
                .map((j) => (
                  <li key={j}>
                    <button
                      type="button"
                      onClick={() => setSel(j)}
                      className="w-full border-b border-dotted border-[#E7E2DA] py-1 text-left hover:text-[#FC6C12]"
                    >
                      {nomeNo(j)}
                    </button>
                  </li>
                ))}
            </ul>
          </aside>
        )}
      </div>
      <p className="border-t px-4 py-2 text-xs text-muted-foreground">
        {L.nos.length} notas · {L.arestas.length} ligações
        {mapa.gerado_em ? ` · cofre de ${mapa.gerado_em}` : ""}
        {atualizadoEm ? ` · enviado em ${data(atualizadoEm)}` : ""} · passe o mouse para ver o nome,
        clique para ver as ligações
      </p>
    </div>
  );
}

function desenhar(
  cv: HTMLCanvasElement,
  L: LayoutCaderno,
  W: number,
  H: number,
  e: { hover: number | null; sel: number | null; area: string | null },
  pos: React.MutableRefObject<[number, number][]>,
) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr;
  cv.height = H * dpr;
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const esc = Math.min(W / 2.55, (H - 70) / 1.9),
    cx = W / 2,
    cy = H / 2 - 18;
  pos.current = L.nos.map((n) => [cx + n.x * esc, cy + n.y * esc]);
  const P = pos.current;
  const f = e.sel ?? e.hover;
  const foco = f !== null || e.area !== null;
  const ativo = (i: number) =>
    !foco ||
    i === f ||
    (e.area !== null && L.nos[i].area === e.area) ||
    (f !== null && L.nos[f].viz.has(i));

  for (const [a, b, t] of L.arestas) {
    const liga = f !== null && (a === f || b === f);
    const vivo =
      !foco || liga || (e.area !== null && L.nos[a].area === e.area && L.nos[b].area === e.area);
    ctx.strokeStyle = liga
      ? "rgba(252,108,18,.85)"
      : `rgba(68,64,60,${(t === 2 ? 0.55 : t === 1 ? 0.32 : 0.09) * (vivo ? 1 : 0.35)})`;
    ctx.lineWidth = liga || t === 2 ? 1.4 : 0.8;
    ctx.beginPath();
    ctx.moveTo(P[a][0], P[a][1]);
    ctx.lineTo(P[b][0], P[b][1]);
    ctx.stroke();
  }
  for (const n of L.nos) {
    const r = n.i === L.inicio ? 11 : n.hub ? 7.5 : 3 + Math.min(n.grau, 12) * 0.16;
    ctx.globalAlpha = ativo(n.i) ? 1 : 0.22;
    ctx.fillStyle = n.i === f ? "#FC6C12" : n.cor;
    ctx.beginPath();
    ctx.arc(P[n.i][0], P[n.i][1], r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const rotulo = (txt: string, x: number, y: number, tam: number, cor: string, peso: number) => {
    ctx.font = `${peso} ${tam}px ${SERIFA}`;
    const w = ctx.measureText(txt).width;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.025);
    ctx.fillStyle = cor;
    ctx.beginPath();
    ctx.roundRect(-w / 2 - 6, -tam * 0.78, w + 12, tam * 1.18, 3);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#1C1917";
    ctx.textAlign = "center";
    ctx.fillText(txt, x, y);
  };
  for (const a of L.areas) {
    if (a.hub === null) continue;
    ctx.globalAlpha = ativo(a.hub) ? 1 : 0.35;
    rotulo(a.nome, P[a.hub][0], P[a.hub][1] + 24, 15, "#FFD2B0", 600);
  }
  ctx.globalAlpha = 1;
  if (L.inicio !== null) rotulo("Início", P[L.inicio][0], P[L.inicio][1] + 30, 17, "#FFB37A", 600);
  if (f !== null && !L.nos[f].hub)
    rotulo(L.nos[f].id, P[f][0], P[f][1] - 12, 14, "rgba(252,108,18,.28)", 500);
}
