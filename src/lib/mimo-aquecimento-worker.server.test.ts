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
    agendadas: async (_e, agora) =>
      linhas.filter(
        (l) => l.estado === "agendada" && new Date(l.agendada_para) <= agora,
      ) as unknown as MensagemAgendada[],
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
  expect(await processarAquecimento(c.deps)).toEqual({
    enviadas: 1,
    respostas: 0,
    falhas: 0,
    canceladas: 0,
  });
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

it("resposta agendada sai e ocupa os dois chips nesta execução", async () => {
  const c = cenario({ sorteios: [0.99, 0, 0.99] });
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
  expect(await processarAquecimento(c.deps)).toMatchObject({ respostas: 1, enviadas: 0 });
  expect(c.enviar).toHaveBeenCalledWith("e", B, A, "Tudo certo!", expect.any(Number));
  expect(c.linhas).toHaveLength(1);
});

it("resposta atrasada demais ou de chip que saiu é cancelada sem enviar", async () => {
  const c = cenario({ sorteios: [0.99] });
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
  expect(await processarAquecimento(c.deps)).toMatchObject({ canceladas: 1 });
  expect(c.linhas[0].estado).toBe("cancelada");
  const d = cenario({ chips: [A, { id: "c", numero: "555399990000" }], sorteios: [0.99] });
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
  expect(await processarAquecimento(d.deps)).toMatchObject({ canceladas: 1 });
  expect(c.enviar).not.toHaveBeenCalled();
  expect(d.enviar).not.toHaveBeenCalled();
});

it("falha no envio fica registrada, não repete e encerra a conversa", async () => {
  const c = cenario({ sorteios: [0.01] });
  c.enviar.mockRejectedValueOnce(new Error("UAZAPI /send/text [500]: http"));
  expect(await processarAquecimento(c.deps)).toMatchObject({ falhas: 1, enviadas: 0 });
  expect(c.enviar).toHaveBeenCalledTimes(1);
  expect(c.linhas).toHaveLength(1);
  expect(c.linhas[0]).toMatchObject({ estado: "falha", motivo: expect.stringContaining("500") });
});

it("erro ao registrar envio confirmado não vira falha do chip nem dispara nova tentativa", async () => {
  const c = cenario({ sorteios: [0.01] });
  const concluir = vi.fn().mockRejectedValueOnce(new Error("aquecimento_conclusao_falhou"));
  c.deps.concluir = concluir;

  await expect(processarAquecimento(c.deps)).rejects.toThrow("aquecimento_registro_falhou");
  expect(concluir).toHaveBeenCalledExactlyOnceWith("m1", "enviada", { messageId: "msg-1" });
  expect(c.linhas).toHaveLength(1);
  expect(c.linhas[0].estado).toBe("enviando");
  expect(c.enviar).toHaveBeenCalledTimes(1);
});

it("com muitos chips, várias conversas saem na mesma execução e nenhum chip entra em duas", async () => {
  const chips = Array.from({ length: 10 }, (_, i) => ({
    id: `c${i}`,
    numero: `5553981${String(i).padStart(6, "0")}`,
  }));
  // Toda tentativa abre conversa; demais sorteios aleatórios.
  let n = 0;
  const c = cenario({ chips });
  c.deps.sortear = () => (n++ % 2 === 0 ? 0.01 : Math.random());
  c.deps.novoId = () => `conversa-${n}`;
  const r = await processarAquecimento(c.deps);
  expect(typeof r === "object" && r.enviadas + r.falhas).toBeGreaterThanOrEqual(1);
  const aberturas = c.linhas.filter((l) => l.passo === 1);
  const usados = aberturas.flatMap((l) => [l.de_vinculo, l.para_vinculo]);
  expect(new Set(usados).size).toBe(usados.length);
  expect(aberturas.length).toBeLessThanOrEqual(5);
  expect(c.enviar).toHaveBeenCalledTimes(aberturas.length);
});

it("respostas pendentes de chips diferentes saem juntas; duas do mesmo chip, uma por vez", async () => {
  const C = { id: "c", numero: "555399990001" };
  const D = { id: "d", numero: "555399990002" };
  const c = cenario({ chips: [A, B, C, D], sorteios: [0, 0.99, 0, 0.99, 0.99, 0.99] });
  const base = { empresa_id: "e", passo: 2, texto: "Oi", agendada_para: "2026-12-11T12:58:00Z" };
  await c.deps.gravar({ ...base, conversa: "k1", de_vinculo: "b", para_vinculo: "a" }, "agendada");
  await c.deps.gravar({ ...base, conversa: "k2", de_vinculo: "d", para_vinculo: "c" }, "agendada");
  await c.deps.gravar({ ...base, conversa: "k3", de_vinculo: "a", para_vinculo: "c" }, "agendada");
  expect(await processarAquecimento(c.deps)).toMatchObject({ respostas: 2 });
  expect(c.linhas.map((l) => l.estado)).toEqual(["enviada", "enviada", "agendada"]);
});
