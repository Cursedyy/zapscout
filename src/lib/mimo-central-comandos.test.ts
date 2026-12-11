import { describe, expect, it } from "vitest";
import {
  planejarComando,
  saidaComandoSchema,
  textoContextoComando,
  type ContextoComando,
} from "./mimo-central-comandos";

// Estado sintético: ids e finais fictícios.
const ctx: ContextoComando = {
  porChip: true,
  chips: [
    {
      ref: "C1",
      id: "v1",
      nome: "Chip 1",
      final: "1111",
      pausado: false,
      redesAgente: true,
      noAquecimento: true,
      janela: null,
    },
    {
      ref: "C2",
      id: "v2",
      nome: "Chip 2",
      final: "2222",
      pausado: true,
      redesAgente: true,
      noAquecimento: true,
      janela: null,
    },
    {
      ref: "C3",
      id: "v3",
      nome: "Lojas SP",
      final: "3333",
      pausado: false,
      redesAgente: false,
      noAquecimento: false,
      janela: null,
    },
  ],
  campanhas: [
    {
      ref: "K1",
      id: "k1",
      nome: "Bio Mundo · chip 3",
      vinculoId: "v3",
      estado: "ativa",
      fila: 120,
      limite: 5,
      janela: null,
    },
    {
      ref: "K2",
      id: "k2",
      nome: "Mundo Verde · piloto chip 1",
      vinculoId: "v1",
      estado: "pausada",
      fila: 7,
      limite: 5,
      janela: null,
    },
  ],
};
const acao = (a: Record<string, unknown>) =>
  saidaComandoSchema.parse({
    resposta: "ok",
    acoes: [{ chip: "", campanha: "", destino: "", ...a }],
  });

describe("caixa de comandos da central", () => {
  it("contexto para a IA tem só referências, nomes, finais e estados", () => {
    const t = textoContextoComando(ctx);
    expect(t).toContain(
      "C3: Lojas SP (final 3333) · disparos ativos · agente das redes desligado · fora do aquecimento",
    );
    expect(t).toContain('K1: "Bio Mundo · chip 3" · chip C3 · enviando · fila 120 · limite 5/dia');
  });

  it("chip: pausar e desligar o agente viram chamadas do botão", () => {
    expect(planejarComando(acao({ acao: "pausar_chip", chip: "c1" }), ctx).acoes[0]).toEqual({
      descricao: "Pausar os disparos do Chip 1 (final 1111)",
      aviso: "",
      chamada: { fn: "configurarChip", data: { vinculoId: "v1", pausado: true } },
    });
    expect(
      planejarComando(acao({ acao: "desligar_agente_redes", chip: "C2" }), ctx).acoes[0]!.chamada,
    ).toEqual({
      fn: "configurarChip",
      data: { vinculoId: "v2", redesAgente: false },
    });
  });

  it("referência inventada é recusada, nunca adivinhada", () => {
    const p = planejarComando(acao({ acao: "pausar_chip", chip: "C9" }), ctx);
    expect(p.acoes).toEqual([]);
    expect(p.recusadas[0]).toMatch(/não encontrado/);
  });

  it("limite: 1 a 40, aviso acima de 10, já confirmado pelo plano", () => {
    expect(
      planejarComando(acao({ acao: "limite_campanha", campanha: "K1", numero: 41 }), ctx)
        .recusadas[0],
    ).toMatch(/1 a 40/);
    const p = planejarComando(acao({ acao: "limite_campanha", campanha: "K1", numero: 12 }), ctx);
    expect(p.acoes[0]).toMatchObject({
      descricao: 'Mudar o limite de "Bio Mundo · chip 3" de 5 para 12/dia',
      aviso: expect.stringMatching(/risco de bloqueio/),
      chamada: {
        fn: "editarCampanha",
        data: { campanhaId: "k1", limiteDiario: 12, confirmado: true },
      },
    });
  });

  it("trocar chip exige campanha pausada, mas vale pausar antes no mesmo comando", () => {
    const so = planejarComando(
      acao({ acao: "trocar_chip_campanha", campanha: "K1", destino: "C1" }),
      ctx,
    );
    expect(so.recusadas[0]).toMatch(/Pause/);
    const ambos = planejarComando(
      saidaComandoSchema.parse({
        resposta: "",
        acoes: [
          { acao: "pausar_campanha", campanha: "K1" },
          { acao: "trocar_chip_campanha", campanha: "K1", destino: "C1" },
        ],
      }),
      ctx,
    );
    expect(ambos.acoes.map((a) => a.chamada.fn)).toEqual(["estadoCampanha", "trocarChipCampanha"]);
  });

  it("janela fora da regra é recusada; regra geral volta a null", () => {
    expect(
      planejarComando(
        acao({ acao: "janela_chip", chip: "C1", dias: [1, 6], inicio: 9, fim: 12 }),
        ctx,
      ).recusadas[0],
    ).toMatch(/Janela fora da regra/);
    expect(
      planejarComando(acao({ acao: "janela_campanha_regra_geral", campanha: "K2" }), ctx).acoes[0]!
        .chamada,
    ).toEqual({
      fn: "editarCampanha",
      data: { campanhaId: "k2", janela: null, confirmado: true },
    });
  });

  it("mover e dividir conferem a fila; dividir inclui o chip da campanha", () => {
    expect(
      planejarComando(acao({ acao: "mover_fila", campanha: "K2", destino: "K1", numero: 8 }), ctx)
        .recusadas[0],
    ).toMatch(/tem 7/);
    const d = planejarComando(
      acao({ acao: "dividir_fila", campanha: "K1", chips: ["C1", "C2"] }),
      ctx,
    );
    expect(d.acoes[0]!.chamada).toEqual({
      fn: "dividirFila",
      data: { campanhaId: "k1", vinculos: ["v3", "v1", "v2"], confirmado: true },
    });
  });

  it("sem a 0099, agente e aquecimento por chip ficam de fora", () => {
    const p = planejarComando(acao({ acao: "tirar_aquecimento", chip: "C1" }), {
      ...ctx,
      porChip: false,
    });
    expect(p.acoes).toEqual([]);
  });
});
