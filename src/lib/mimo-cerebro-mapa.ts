import { z } from "zod";
import { atualizaMapaCerebro } from "./mimo-acesso";

/**
 * Structure of the agent's brain (the Obsidian vault): note names, each note's area and the links.
 * Uploaded from the vault's `_sistema/grafo/grafo.json` and drawn as the "Caderno" map
 * (/mimo/mapa-cerebro). Each note's `texto` feeds the Mimus only and never goes back to the browser;
 * unknown keys (summaries, blocks) are dropped before upload.
 */
export const mapaCerebroSchema = z.object({
  gerado_em: z.string().max(40).default(""),
  notas: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(200),
        area: z.string().trim().max(80).nullable(),
        pasta: z.boolean().default(false),
        texto: z.string().max(20000).optional(),
      }),
    )
    .min(1)
    .max(2000),
  arestas: z.array(z.tuple([z.string().max(200), z.string().max(200)])).max(20000),
});
export type MapaCerebro = z.infer<typeof mapaCerebroSchema>;

/** Areas any role reads through the Mimus; decisions, pending items, tests and sources are management only. */
const AREAS_TODOS_OS_CARGOS = ["1 Produtos", "2 Respostas", "3 Regras", "4 Fluxo"];

/** The brain's notes as one text for the Mimus prompt, limited to what the role may read. */
export const textoCerebroMimus = (mapa: MapaCerebro, papel: string) =>
  mapa.notas
    .filter(
      (n) =>
        n.texto && n.area && (atualizaMapaCerebro(papel) || AREAS_TODOS_OS_CARGOS.includes(n.area)),
    )
    .map((n) => `## ${nomeAreaCerebro(n.area)}: ${n.id}\n${n.texto}`)
    .join("\n\n");

/** Area label without its sorting number: "3 Regras" → "Regras". */
export const nomeAreaCerebro = (area: string | null) =>
  area ? area.replace(/^\d+\s+/, "") : "Início";

/** Ink tones of the "Caderno" model, one per area in order (the vault has 8). */
const TINTAS = [
  "#292524",
  "#44403C",
  "#292524",
  "#57534E",
  "#78716C",
  "#44403C",
  "#57534E",
  "#A8A29E",
];

export type NoMapa = {
  i: number;
  id: string;
  area: string | null;
  hub: boolean;
  grau: number;
  viz: Set<number>;
  x: number;
  y: number;
  cor: string;
};
export type LayoutCaderno = {
  areas: { area: string; nome: string; cor: string; hub: number | null; total: number }[];
  nos: NoMapa[];
  /** [from, to, kind]: 2 = Início↔area, 1 = area↔its note, 0 = any other link. */
  arestas: [number, number, 0 | 1 | 2][];
  inicio: number | null;
};

/**
 * Flat layout of the "Caderno" model in unit space: Início at the centre, each area's note on an
 * ellipse around it, and the area's notes in a golden-angle spiral around their area. Deterministic,
 * so the map never jumps between visits.
 */
export function layoutCaderno(m: MapaCerebro): LayoutCaderno {
  const areasNomes = [...new Set(m.notas.map((n) => n.area).filter((a): a is string => !!a))].sort(
    (a, b) => a.localeCompare(b, "pt-BR", { numeric: true }),
  );
  const corDe = (area: string | null) =>
    area ? TINTAS[areasNomes.indexOf(area) % TINTAS.length] : "#1C1917";
  const nos: NoMapa[] = m.notas.map((n, i) => ({
    i,
    id: n.id,
    area: n.area,
    hub: n.pasta || n.area === null,
    grau: 0,
    viz: new Set<number>(),
    x: 0,
    y: 0,
    cor: corDe(n.area),
  }));
  const porId = new Map(nos.map((n) => [n.id, n]));
  const inicio = nos.find((n) => n.area === null) ?? null;
  const arestas: LayoutCaderno["arestas"] = [];
  const vistas = new Set<string>();
  for (const [a, b] of m.arestas) {
    const x = porId.get(a),
      y = porId.get(b);
    if (!x || !y || x === y) continue;
    const k = x.i < y.i ? `${x.i}:${y.i}` : `${y.i}:${x.i}`;
    if (vistas.has(k)) continue;
    vistas.add(k);
    x.grau++;
    y.grau++;
    x.viz.add(y.i);
    y.viz.add(x.i);
    const tipo =
      x === inicio || y === inicio
        ? 2
        : (x.hub && x.area === y.area) || (y.hub && y.area === x.area)
          ? 1
          : 0;
    arestas.push([x.i, y.i, tipo]);
  }
  const areas = areasNomes.map((area, k) => {
    const hub = nos.find((n) => n.area === area && n.hub) ?? null;
    const membros = nos
      .filter((n) => n.area === area && !n.hub)
      .sort((p, q) => q.grau - p.grau || p.id.localeCompare(q.id));
    const ang = -Math.PI / 2 + (k * 2 * Math.PI) / Math.max(1, areasNomes.length);
    const cx = Math.cos(ang),
      cy = Math.sin(ang) * 0.74;
    if (hub) {
      hub.x = cx;
      hub.y = cy;
    }
    const n = membros.length,
      base = 0.085 + 0.19 * Math.sqrt(n / 28);
    membros.forEach((mb, j) => {
      const r = base * (0.42 + 0.58 * Math.sqrt((j + 1) / n)),
        t = j * 2.39996 + ang;
      mb.x = cx + Math.cos(t) * r * 1.15 + Math.cos(ang) * 0.05;
      mb.y = cy + Math.sin(t) * r * 0.9 + Math.sin(ang) * 0.04;
    });
    return { area, nome: nomeAreaCerebro(area), cor: corDe(area), hub: hub?.i ?? null, total: n };
  });
  return { areas, nos, arestas, inicio: inicio?.i ?? null };
}
