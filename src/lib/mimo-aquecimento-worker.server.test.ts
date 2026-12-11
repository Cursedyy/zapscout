import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
import {
  processarAquecimento,
  type DependenciasAquecimento,
  type MensagemAgendada,
  type NovaMensagem,
} from "./mimo-aquecimento.server";

// Sexta 11/12/2026, 10:00 em São Paulo.
const AGORA = new Date("2026-12-11T13:00:00Z");
const A = { id: "a", numero: "555381003562" };
const B = { id: "b", numero: "555381004693" };
type Linha = NovaMensagem & { id: string; estado: string; motivo?: string; messageId?: string };

function cenario(
  o: {
    sorteios?: number[];
    cfg?: { ativo: boolean; ate: string } | null;
    chips?: (typeof A)[];
    agora?: Date;
  } = {},
) {
  const linhas: Linha[] = [];
  const sorteios = [...(o.sorteios ?? [])];
  const enviar = vi.fn(async () => ({ id: "msg-1" }));
  let n = 0;
  const deps: DependenciasAquecimento = {
    agora: () => o.agora ?? AGORA,
    sortear: () => sorteios.shift() ?? 0,
    novoId: () => "conversa-1",
    configs: async () =>
      o.cfg === null
        ? null
        : [{ empresaId: "e", ...(o.cfg ?? { ativo: true, ate: "2026-12-18" }) }],
    chips: async () => o.chips ?? [A, B],
    proximaAgendada: async (_e, agora) =>
      (linhas.find(
        (l) => l.estado === "agendada" && new Date(l.agendada_para) <= agora,
      ) as unknown as MensagemAgendada) ?? null,
    reservar: async (id) => {
      const l = linhas.find((x) => x.id === id && x.estado === "agendada");
      if (l) l.estado = "enviando";
      return !!l;
    },
    uso: async () => new Map(),
    gravar: async (m, estado) => {
      const id = `m${++n}`;
      linhas.push({ ...m, id, estado });
      return id;
    },
    enviar,
    concluir: async (id, estado, extra = {}) => {
      Object.assign(
        linhas.find((l) => l.id === id)!,
        { estado, ...extra },
      );
    },
  };
  return { deps, linhas, enviar };
}

beforeEach(() => vi.clearAllMocks());

it("desligado, vencido, fora do horário ou com um chip só: não envia nada", async () => {
  for (const [c, esperado] of [
    [cenario({ cfg: { ativo: false, ate: "2026-12-18" } }), "desligado"],
    [cenario({ cfg: { ativo: true, ate: "2026-12-10" } }), "encerrado"],
    [cenario({ agora: new Date("2026-12-11T10:00:00Z") }), "fora_do_horario"],
    [cenario({ chips: [A] }), "sem_chips"],
    [cenario({ cfg: null }), "indisponivel"],
  ] as const) {
    expect(await processarAquecimento(c.deps)).toBe(esperado);
    expect(c.enviar).not.toHaveBeenCalled();
  }
});

it("abre conversa nova e agenda a resposta do outro chip", async () => {
  // sorteios: abrir? sim · de=a · para=b · frase · sem saudação · digitando · responder? sim · minutos · frase
  const c = cenario({ sorteios: [0.01, 0, 0, 0, 0.1, 0, 0.1, 0.5, 0] });
  expect(await processarAquecimento(c.deps)).toBe("enviada");
  expect(c.enviar).toHaveBeenCalledWith("e", A, B, expect.any(String), expect.any(Number));
  expect(c.linhas[0]).toMatchObject({
    passo: 1,
    de_vinculo: "a",
    para_vinculo: "b",
    estado: "enviada",
    messageId: "msg-1",
  });
  expect(c.linhas[1]).toMatchObject({
    passo: 2,
    de_vinculo: "b",
    para_vinculo: "a",
    estado: "agendada",
  });
  expect(new Date(c.linhas[1].agendada_para).getTime()).toBeGreaterThan(AGORA.getTime());
});

it("sem sorteio para abrir conversa, só espera", async () => {
  const c = cenario({ sorteios: [0.99] });
  expect(await processarAquecimento(c.deps)).toBe("aguardando");
  expect(c.enviar).not.toHaveBeenCalled();
});

it("resposta agendada sai antes de qualquer conversa nova", async () => {
  const c = cenario({ sorteios: [0, 0.99] });
  await c.deps.gravar(
    {
      empresa_id: "e",
      conversa: "k",
      passo: 2,
      de_vinculo: "b",
      para_vinculo: "a",
      texto: "Tudo certo!",
      agendada_para: "2026-12-11T12:55:00Z",
    },
    "agendada",
  );
  expect(await processarAquecimento(c.deps)).toBe("resposta");
  expect(c.enviar).toHaveBeenCalledWith("e", B, A, "Tudo certo!", expect.any(Number));
  expect(c.linhas).toHaveLength(1);
});

it("resposta atrasada demais ou de chip que saiu é cancelada sem enviar", async () => {
  const c = cenario();
  await c.deps.gravar(
    {
      empresa_id: "e",
      conversa: "k",
      passo: 2,
      de_vinculo: "b",
      para_vinculo: "a",
      texto: "Oi",
      agendada_para: "2026-12-11T09:00:00Z",
    },
    "agendada",
  );
  expect(await processarAquecimento(c.deps)).toBe("cancelada");
  expect(c.linhas[0].estado).toBe("cancelada");
  const d = cenario({ chips: [A, { id: "c", numero: "555399990000" }] });
  await d.deps.gravar(
    {
      empresa_id: "e",
      conversa: "k",
      passo: 2,
      de_vinculo: "b",
      para_vinculo: "a",
      texto: "Oi",
      agendada_para: "2026-12-11T12:58:00Z",
    },
    "agendada",
  );
  expect(await processarAquecimento(d.deps)).toBe("cancelada");
  expect(c.enviar).not.toHaveBeenCalled();
  expect(d.enviar).not.toHaveBeenCalled();
});

it("falha no envio fica registrada, não repete e encerra a conversa", async () => {
  const c = cenario({ sorteios: [0.01] });
  c.enviar.mockRejectedValueOnce(new Error("UAZAPI /send/text [500]: http"));
  expect(await processarAquecimento(c.deps)).toBe("falha");
  expect(c.enviar).toHaveBeenCalledTimes(1);
  expect(c.linhas).toHaveLength(1);
  expect(c.linhas[0]).toMatchObject({ estado: "falha", motivo: expect.stringContaining("500") });
});
