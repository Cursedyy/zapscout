import { beforeEach, describe, expect, it, vi } from "vitest";

type Linha = Record<string, unknown>;
const e = vi.hoisted(() => ({
  tabelas: {} as Record<string, Record<string, unknown>[]>,
  rpcs: [] as { nome: string; args: Record<string, unknown> }[],
  texto: vi.fn(),
  grupo: vi.fn(),
  confirmar: vi.fn(),
}));
vi.mock("./uazapi.server", () => ({
  uazSendText: e.texto,
  uazEnviarGrupoQuentes: e.grupo,
  uazConfirmarGrupoQuentes: e.confirmar,
}));
vi.mock("./mimo-whatsapp-remetente.server", () => ({ obterRemetenteAgente: async () => "tok-ag" }));
vi.mock("./mimo-prospeccao-remetente.server", () => ({
  tokenRemetenteProspeccao: async () => "tok-chip",
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: async (nome: string, args: Record<string, unknown>) => {
      e.rpcs.push({ nome, args });
      return { data: true, error: null };
    },
    from: (tabela: string) => {
      const filtros: ((l: Linha) => boolean)[] = [];
      let mudanca: Linha | null = null;
      const linhas = () => (e.tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l)));
      const q: Record<string, unknown> = {
        eq: (k: string, v: unknown) => (filtros.push((l) => l[k] === v), q),
        is: (k: string, v: unknown) => (filtros.push((l) => l[k] === v), q),
        in: (k: string, v: unknown[]) => (filtros.push((l) => v.includes(l[k])), q),
        gte: (k: string, v: string) => (filtros.push((l) => String(l[k]) >= v), q),
        update: (v: Linha) => ((mudanca = v), q),
        insert: async (v: Linha[]) => {
          const em = new Date().toISOString();
          (e.tabelas[tabela] ??= []).push(...v.map((x) => ({ created_at: em, ...x })));
          return { error: null };
        },
        maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown) => {
          const data = linhas();
          if (mudanca) for (const l of data) Object.assign(l, mudanca);
          return Promise.resolve({ data, error: null }).then(ok);
        },
      };
      for (const m of ["select", "order", "range", "limit"]) q[m] = () => q;
      return q;
    },
  },
}));

import { executarRetornoRedes } from "./mimo-redes-retorno.server";
import {
  dentroDoHorarioRedes,
  esperaSemEquipeRedes,
  lembreteCatalogoRedes,
  type LinhaRedes,
} from "./mimo-redes-retorno";

// Quarta-feira, 15h em Brasília.
const AGORA = new Date("2026-12-23T18:00:00Z");
const antes = (min: number) => new Date(AGORA.getTime() - min * 60_000).toISOString();
const linha = (x: Partial<LinhaRedes> = {}): LinhaRedes => ({
  id: "c1",
  empresa_id: "e1",
  vinculo_id: "v1",
  unidade_id: "u1",
  telefone: "5511900000001",
  estado: "agente",
  motivo: "",
  catalogo_enviado: true,
  contato_compras: null,
  compras_chamado_em: null,
  proxima_em: null,
  reserva: null,
  origem_id: null,
  updated_at: antes(125),
  ...x,
});
const msg = (direcao: string, texto: string, min: number) => ({ direcao, texto, em: antes(min) });
const catalogo = [msg("recebida", "sou eu mesmo", 130), msg("enviada", "Segue o catálogo!", 125)];

describe("lembrete do catálogo", () => {
  it("sai 2 horas depois, uma vez, só com a loja em silêncio", () => {
    const texto = lembreteCatalogoRedes(linha(), catalogo, AGORA);
    expect(texto).toMatch(/Conseguiu ver o nosso catálogo/);
    const cedo = [catalogo[0], msg("enviada", "Segue o catálogo!", 119)];
    expect(lembreteCatalogoRedes(linha(), cedo, AGORA)).toBeNull();
    const velho = [catalogo[0], msg("enviada", "Segue o catálogo!", 49 * 60)];
    expect(lembreteCatalogoRedes(linha(), velho, AGORA)).toBeNull();
    const respondeu = [...catalogo, msg("recebida", "que legal", 10)];
    expect(lembreteCatalogoRedes(linha(), respondeu, AGORA)).toBeNull();
    const depois = new Date(AGORA.getTime() + 5 * 3_600_000);
    const lembrado = [...catalogo, msg("enviada", texto!, 0)];
    expect(lembreteCatalogoRedes(linha(), lembrado, depois)).toBeNull();
  });

  it("quem só tem resposta automática ouve a pergunta de quem compra", () => {
    const robo = [msg("recebida", "Seja bem-vindo! Em breve retornaremos.", 130), catalogo[1]];
    expect(lembreteCatalogoRedes(linha(), robo, AGORA)).toMatch(/compras da loja/);
  });

  it.each([
    { estado: "equipe" },
    { estado: "encerrada" },
    { catalogo_enviado: false },
    { motivo: "O lembrete do catálogo não foi confirmado." },
    { proxima_em: antes(-1) },
    { contato_compras: { telefone: "5511900000009" } },
  ])("não sai com %o", (x) => {
    expect(lembreteCatalogoRedes(linha(x), catalogo, AGORA)).toBeNull();
  });
});

describe("loja esperando a equipe", () => {
  const pedido = [msg("recebida", "manda a tabela", 6), msg("enviada", "A equipe vai chamar.", 5)];
  it("avisa quem ninguém da equipe atendeu", () => {
    expect(esperaSemEquipeRedes(linha({ estado: "equipe" }), pedido, AGORA)).toBe(antes(5));
    expect(esperaSemEquipeRedes(linha(), pedido, AGORA)).toBeNull();
    const atendida = [...pedido, msg("equipe", "Oi!", 3), msg("recebida", "ok", 1)];
    expect(esperaSemEquipeRedes(linha({ estado: "equipe" }), atendida, AGORA)).toBeNull();
  });
  it("com contato indicado, só se o chip não o chamou", () => {
    const c = { estado: "equipe", contato_compras: { telefone: "5511900000009" } };
    expect(esperaSemEquipeRedes(linha(c), pedido, AGORA)).toBeNull();
    const chamado = (min: number) => linha({ ...c, compras_chamado_em: antes(min) });
    expect(esperaSemEquipeRedes(chamado(2), pedido, AGORA)).toBeNull();
    expect(esperaSemEquipeRedes(chamado(11), pedido, AGORA)).toBe(antes(5));
  });
});

it("segunda a sábado, das 8h às 20h de Brasília", () => {
  expect(dentroDoHorarioRedes(AGORA)).toBe(true);
  expect(dentroDoHorarioRedes(new Date("2026-12-23T10:59:00Z"))).toBe(false);
  expect(dentroDoHorarioRedes(new Date("2026-12-23T23:00:00Z"))).toBe(false);
  expect(dentroDoHorarioRedes(new Date("2026-12-27T15:00:00Z"))).toBe(false);
});

describe("rodada", () => {
  const banco = (c: LinhaRedes, mensagens: typeof catalogo) => {
    e.tabelas = {
      mimo_redes_conversas: [{ ...c }],
      mimo_redes_mensagens: mensagens.map((m) => ({ ...m, conversa_id: c.id })),
      mimo_carteira_unidades: [
        { id: "u1", nome: "Loja Teste", rede: "Rede Teste", cidade: "Itajaí", uf: "SC" },
      ],
      empresa_membros: [{ user_id: "g1", empresa_id: "e1", ativo: true, papel: "gestor" }],
      mimo_agente_observacao_config: [
        { empresa_id: "e1", ativo: true, vinculo_id: "va", destino: "123@g.us" },
      ],
    };
  };
  beforeEach(() => {
    e.rpcs = [];
    e.texto.mockReset().mockResolvedValue({ id: "m1" });
    e.grupo.mockReset().mockResolvedValue({ id: "g1" });
    e.confirmar.mockReset().mockResolvedValue({ jid: "123@g.us", nome: "Vendas" });
  });
  const concluido = () =>
    e.rpcs.filter((r) => r.nome === "mimo_redes_concluir").map((r) => r.args._r);

  it("envia o lembrete pelo chip e registra", async () => {
    banco(linha(), catalogo);
    expect(await executarRetornoRedes(AGORA)).toEqual({ lembretes: 1, avisos: 0 });
    expect(e.texto).toHaveBeenCalledWith(
      "tok-chip",
      "5511900000001",
      expect.any(String),
      expect.anything(),
    );
    expect(concluido()).toEqual([expect.objectContaining({ envio: "enviada", estado: "agente" })]);
  });

  it("quem pediu SAIR não recebe, e envio incerto não repete", async () => {
    banco(linha(), catalogo);
    e.tabelas.mimo_prospeccao_saidas = [{ empresa_id: "e1", telefone: "551100000001" }];
    await executarRetornoRedes(AGORA);
    expect(e.texto).not.toHaveBeenCalled();
    banco(linha(), catalogo);
    e.texto.mockRejectedValue(Error("timeout"));
    await executarRetornoRedes(AGORA);
    expect(concluido()).toEqual([
      { envio: "cancelada", erro: "O lembrete do catálogo não foi confirmado." },
    ]);
  });

  it("avisa o grupo e o sino uma vez só; grupo fora do ar tenta de novo", async () => {
    banco(linha({ estado: "equipe", motivo: "Pediu tabela." }), [
      msg("recebida", "se poder ja enviar tabela de valores", 6),
      msg("enviada", "A equipe comercial vai chamar.", 5),
    ]);
    e.confirmar.mockRejectedValueOnce(Error("fora"));
    await executarRetornoRedes(AGORA);
    expect(e.grupo).not.toHaveBeenCalled();
    expect(e.tabelas.notificacoes).toHaveLength(1);
    await executarRetornoRedes(AGORA);
    await executarRetornoRedes(AGORA);
    expect(e.grupo).toHaveBeenCalledOnce();
    const texto = e.grupo.mock.calls[0][2] as string;
    expect(texto).toMatch(/Loja Teste/);
    expect(texto).toMatch(/Itajaí\/SC/);
    expect(texto).toMatch(/tabela de valores/);
    expect(texto).toMatch(/wa\.me\/5511900000001/);
    expect(e.tabelas.notificacoes).toHaveLength(2);
  });
});
