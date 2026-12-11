import { describe, expect, it } from "vitest";
import {
  configurarChipSchema,
  editarCampanhaSchema,
  partesDivisao,
  problemaMensagem,
  descreverJanela,
  janelaSchema,
  riscoChip,
  type EstadoEnvioChip,
} from "./mimo-central-disparos";

const agora = new Date("2026-12-11T15:00:00Z");
const envio = (estado: string, horasAtras = 1, saiu = false): EstadoEnvioChip => ({
  estado,
  motivo: "",
  reservado_em: new Date(agora.getTime() - horasAtras * 3_600_000).toISOString(),
  saiu_em: saiu ? agora.toISOString() : null,
});
const base = { status: "conectado" as const, falhasAquecimento24h: 0, limite: 5, agora };

describe("janela de envio", () => {
  it("aceita só dentro de seg–sex, 9h–18h, e ordena os dias", () => {
    expect(janelaSchema.parse({ dias: [3, 1, 1], inicio: 9, fim: 12 })).toEqual({
      dias: [1, 3],
      inicio: 9,
      fim: 12,
    });
    for (const j of [
      { dias: [6], inicio: 9, fim: 12 },
      { dias: [1], inicio: 8, fim: 12 },
      { dias: [1], inicio: 9, fim: 19 },
      { dias: [1], inicio: 12, fim: 12 },
      { dias: [], inicio: 9, fim: 12 },
    ])
      expect(janelaSchema.safeParse(j).success).toBe(false);
  });
  it("descreve para a tela", () => {
    expect(descreverJanela(null)).toBe("Seg a sex, 9h às 18h (regra geral)");
    expect(descreverJanela({ dias: [2, 4], inicio: 14, fim: 16 })).toBe("Ter, qui, 14h às 16h");
  });
  it("ajuste do chip precisa ter algo para mudar", () => {
    const id = crypto.randomUUID();
    expect(configurarChipSchema.safeParse({ vinculoId: id }).success).toBe(false);
    expect(configurarChipSchema.safeParse({ vinculoId: id, pausado: true }).success).toBe(true);
    expect(configurarChipSchema.safeParse({ vinculoId: id, janela: null }).success).toBe(true);
    expect(configurarChipSchema.safeParse({ vinculoId: id, limite: 3 }).success).toBe(false);
  });
});

describe("risco de bloqueio do chip", () => {
  it("baixo quando está tudo normal", () => {
    expect(riscoChip({ ...base, envios: [envio("enviada"), envio("pendente")] })).toEqual({
      nivel: "baixo",
      motivos: [],
    });
  });
  it("alto com 3 recusas seguidas, desconectado ou muito SAIR", () => {
    expect(
      riscoChip({
        ...base,
        envios: [envio("falha"), envio("falha"), envio("falha"), envio("enviada")],
      }).nivel,
    ).toBe("alto");
    expect(riscoChip({ ...base, status: "desconectado", envios: [] }).nivel).toBe("alto");
    const sair = [1, 2, 3, 4, 5].map((i) => envio("enviada", i, i <= 1));
    expect(riscoChip({ ...base, envios: sair }).motivos).toEqual(["1 de 5 pediram SAIR na semana"]);
  });
  it("médio com recusa recente, falha no aquecimento ou limite acima de 10", () => {
    expect(riscoChip({ ...base, envios: [envio("falha"), envio("enviada")] }).nivel).toBe("medio");
    expect(riscoChip({ ...base, envios: [], falhasAquecimento24h: 2 }).nivel).toBe("medio");
    expect(riscoChip({ ...base, envios: [], limite: 15 }).motivos).toEqual([
      "Limite de 15/dia (acima de 10)",
    ]);
    // Recusa antiga (mais de 24 h) não pesa.
    expect(riscoChip({ ...base, envios: [envio("falha", 30), envio("enviada", 40)] }).nivel).toBe(
      "baixo",
    );
  });
});

describe("campanhas", () => {
  it("texto precisa do SAIR e não pode ter preço", () => {
    expect(problemaMensagem("Olá! Somos a MiMo. Para sair, responda SAIR.")).toBe("");
    expect(problemaMensagem("Olá! Somos a MiMo, alimentos infantis saudáveis.")).toMatch(/SAIR/);
    expect(problemaMensagem("Kit por R$ 99,90! Para sair, responda SAIR.")).toMatch(/preço/);
    expect(problemaMensagem("curta sair")).toMatch(/20 a 1.500/);
  });
  it("divide em partes iguais, a primeira com a sobra", () => {
    expect(partesDivisao(122, 2)).toEqual([61, 61]);
    expect(partesDivisao(7, 3)).toEqual([3, 2, 2]);
  });
  it("limite só de 1 a 40 e edição precisa de algo", () => {
    const id = crypto.randomUUID();
    expect(
      editarCampanhaSchema.safeParse({ campanhaId: id, limiteDiario: 41, confirmado: true })
        .success,
    ).toBe(false);
    expect(
      editarCampanhaSchema.safeParse({ campanhaId: id, limiteDiario: 12, confirmado: true })
        .success,
    ).toBe(true);
    expect(editarCampanhaSchema.safeParse({ campanhaId: id, confirmado: false }).success).toBe(
      false,
    );
  });
});
