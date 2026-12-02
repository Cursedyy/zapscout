import { expect, it } from "vitest";
import { separarSobrepostas } from "./mimo-meta-ads-sobreposicao.server";

const linha = (chave: string, data_inicio = "2026-11-01", data_fim = data_inicio) => ({ chave, data_inicio, data_fim });
const porId = linha("2026-11-01|2026-11-01|1|2|3");
const porNome = linha("2026-11-01|2026-11-01|campanha|conjunto|anuncio");

it.each([
  ["API sobre planilha por nome", porId, porNome, 1],
  ["planilha por nome sobre API", porNome, porId, 1],
  ["mesma chave por ID atualiza", porId, porId, 0],
  ["planilha agregada do mês", porId, linha("x|y|1|2|3", "2026-11-01", "2026-11-30"), 1],
  ["outro dia não conflita", porId, linha("a|b|c|d|e", "2026-11-02"), 0],
])("%s", (_nome, nova, existente, esperado) => {
  expect(separarSobrepostas([nova], [existente]).sobrepostas).toBe(esperado);
});
