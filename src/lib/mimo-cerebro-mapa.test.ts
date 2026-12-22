import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  layoutCaderno,
  mapaCerebroSchema,
  nomeAreaCerebro,
  textoCerebroMimus,
} from "./mimo-cerebro-mapa";

// Same shape as the vault's _sistema/grafo/grafo.json, with the extra keys the upload must drop.
const bruto = {
  gerado_em: "10/12/2026, 16:42:10",
  agente: { commit: "x" },
  notas: [
    { id: "Início", area: null, pasta: false, resumo: "texto", blocos: [{ texto: "segredo" }] },
    { id: "1 Produtos", area: "1 Produtos", pasta: true, resumo: "" },
    { id: "Barrinhas", area: "1 Produtos", pasta: false },
    { id: "Geleias", area: "1 Produtos", pasta: false },
    { id: "3 Regras", area: "3 Regras", pasta: true },
    { id: "Alergias", area: "3 Regras", pasta: false },
  ],
  arestas: [
    ["Início", "1 Produtos"],
    ["Início", "3 Regras"],
    ["1 Produtos", "Barrinhas"],
    ["1 Produtos", "Geleias"],
    ["3 Regras", "Alergias"],
    ["Alergias", "Barrinhas"],
    ["Barrinhas", "Alergias"],
    ["Barrinhas", "Nota que não existe"],
  ],
};

describe("mapa do cérebro", () => {
  it("guarda só nomes, áreas e ligações do grafo.json", () => {
    const m = mapaCerebroSchema.parse(bruto);
    expect(Object.keys(m).sort()).toEqual(["arestas", "gerado_em", "notas"]);
    expect(m.notas[0]).toEqual({ id: "Início", area: null, pasta: false });
    expect(JSON.stringify(m)).not.toContain("segredo");
  });

  it("entrega ao Mimus só as áreas que o cargo pode ler", () => {
    const mapa = mapaCerebroSchema.parse({
      notas: [
        { id: "3 Regras", area: "3 Regras", pasta: true },
        { id: "Alergias", area: "3 Regras", texto: "texto da regra" },
        { id: "Meta de dezembro", area: "7 Decisões", texto: "texto da decisão" },
      ],
      arestas: [],
    });
    expect(textoCerebroMimus(mapa, "vendedor")).toBe("## Regras: Alergias\ntexto da regra");
    expect(textoCerebroMimus(mapa, "gestor")).toContain("texto da decisão");
  });

  it("recusa arquivos que não são o grafo do cofre", () => {
    expect(mapaCerebroSchema.safeParse({ notas: [] }).success).toBe(false);
    expect(mapaCerebroSchema.safeParse({ nome: "x" }).success).toBe(false);
  });

  it("desenha o Início no centro, as áreas em volta e ignora ligações repetidas ou soltas", () => {
    const L = layoutCaderno(mapaCerebroSchema.parse(bruto));
    expect(L.areas.map((a) => [a.nome, a.total])).toEqual([
      ["Produtos", 2],
      ["Regras", 1],
    ]);
    expect(L.arestas).toHaveLength(6);
    const inicio = L.nos[L.inicio!];
    expect([inicio.x, inicio.y]).toEqual([0, 0]);
    const tipos = Object.fromEntries(
      L.arestas.map(([a, b, t]) => [`${L.nos[a].id}-${L.nos[b].id}`, t]),
    );
    expect(tipos).toMatchObject({
      "Início-1 Produtos": 2,
      "1 Produtos-Barrinhas": 1,
      "Alergias-Barrinhas": 0,
    });
    for (const n of L.nos) expect(Math.hypot(n.x, n.y)).toBeLessThan(1.4);
    expect(layoutCaderno(mapaCerebroSchema.parse(bruto)).nos.map((n) => [n.x, n.y])).toEqual(
      L.nos.map((n) => [n.x, n.y]),
    );
  });

  it("mostra o nome da área sem o número", () => {
    expect(nomeAreaCerebro("6 Pendências")).toBe("Pendências");
    expect(nomeAreaCerebro(null)).toBe("Início");
  });

  it("deixa a tabela do mapa fechada para o navegador", () => {
    const sql = readFileSync("docs/migracoes-preparadas/mimo-cerebro-mapa.sql", "utf8");
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/REVOKE ALL ON public\.mimo_cerebro_mapa FROM PUBLIC, anon, authenticated/);
    expect(sql).not.toMatch(/GRANT[^;]*\b(anon|authenticated)\b/);
  });
});
