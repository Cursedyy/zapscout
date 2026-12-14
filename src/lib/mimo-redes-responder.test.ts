import { beforeEach, describe, expect, it, vi } from "vitest";
import { mensagemComprasRedes } from "./mimo-redes-agente";

const estado = vi.hoisted(() => ({
  papel: "gestor",
  linha: { id: "c1", vinculo_id: "v1", telefone: "5541999990001" } as object | null,
  updates: [] as object[],
  inserts: [] as object[],
  conversa: {
    id: "c1",
    vinculo_id: "v1",
    contato_compras: { nome: "Mirian", telefone: "41 9-9912-6763" },
  } as object | null,
  saiu: false,
  rpcs: [] as object[],
  ultima: null as string | null,
}));
vi.mock("./mimo-leads.server", () => ({
  exigirMimo: async () => ({ papel: estado.papel, empresaId: "e1" }),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: async (nome: string, args: object) => {
      estado.rpcs.push({ nome, ...args });
      return { data: true, error: null };
    },
    from: (tabela: string) => ({
      update: (v: object) => {
        estado.updates.push({ tabela, ...v });
        const q = {
          eq: () => q,
          is: () => q,
          then: (r: (v: unknown) => unknown) => r({ error: null }),
          select: async () => ({ data: estado.linha ? [estado.linha] : [], error: null }),
        };
        return q;
      },
      select: () => {
        const q = {
          eq: () => q,
          order: () => q,
          limit: async () => ({
            data: estado.ultima ? [{ direcao: estado.ultima }] : [],
            error: null,
          }),
          maybeSingle: async () =>
            tabela === "mimo_prospeccao_saidas"
              ? { data: estado.saiu ? { telefone: "x" } : null, error: null }
              : { data: estado.conversa, error: null },
        };
        return q;
      },
      insert: async (v: object) => {
        estado.inserts.push({ tabela, ...v });
        return { error: null };
      },
    }),
  },
}));

const { assumirConversaRedes, chamarComprasRedes, responderConversaRedes } =
  await import("./mimo-redes-agente.server");
const ctx = { supabase: {} as never, userId: "u1" };

beforeEach(() => {
  estado.papel = "gestor";
  estado.linha = { id: "c1", vinculo_id: "v1", telefone: "5541999990001" };
  estado.updates = [];
  estado.inserts = [];
  estado.saiu = false;
  estado.rpcs = [];
  estado.ultima = null;
  estado.conversa = {
    id: "c1",
    vinculo_id: "v1",
    contato_compras: { nome: "Mirian", telefone: "41 9-9912-6763" },
  };
});

// Caso real, Cia da Saúde 14/12/2026: a loja pediu o catálogo com a conversa na equipe.
it("devolver ao agente agenda a resposta se a loja ficou esperando", async () => {
  estado.ultima = "recebida";
  await assumirConversaRedes(ctx, { id: "c1", para: "agente" });
  expect(estado.updates).toHaveLength(2);
  expect(estado.updates[0]).toMatchObject({ estado: "agente", proxima_em: null });
  expect(estado.updates[1]).toEqual({
    tabela: "mimo_redes_conversas",
    proxima_em: expect.any(String),
  });
});

it("não agenda se a equipe ou o agente falou por último, nem ao assumir", async () => {
  for (const ultima of ["equipe", "enviada", null]) {
    estado.ultima = ultima;
    estado.updates = [];
    await assumirConversaRedes(ctx, { id: "c1", para: "agente" });
    expect(estado.updates).toHaveLength(1);
  }
  estado.ultima = "recebida";
  estado.updates = [];
  await assumirConversaRedes(ctx, { id: "c1", para: "equipe" });
  expect(estado.updates).toHaveLength(1);
  expect(estado.updates[0]).toMatchObject({ estado: "equipe", proxima_em: null });
});

it("passa a conversa para a equipe, envia pelo chip e registra a mensagem", async () => {
  const enviar = vi.fn(async () => "msg-1");
  const token = vi.fn(async () => "tok");
  const r = await responderConversaRedes(
    ctx,
    { id: "c1", texto: "  Desculpe a confusão!  " },
    { token, enviar },
  );
  expect(r).toEqual({ id: "c1", enviada: true });
  expect(token).toHaveBeenCalledWith("e1", "v1");
  expect(enviar).toHaveBeenCalledWith("tok", "5541999990001", "Desculpe a confusão!");
  expect(estado.updates[0]).toMatchObject({
    tabela: "mimo_redes_conversas",
    estado: "equipe",
    pendente: "Desculpe a confusão!",
    proxima_em: null,
  });
  expect(estado.inserts[0]).toMatchObject({
    tabela: "mimo_redes_mensagens",
    conversa_id: "c1",
    direcao: "equipe",
    texto: "Desculpe a confusão!",
    message_id: "msg-1",
  });
});

it("recusa vendedor, conversa de outra empresa e chip desconectado", async () => {
  const enviar = vi.fn(async () => "x");
  estado.papel = "vendedor";
  await expect(
    responderConversaRedes(ctx, { id: "c1", texto: "oi" }, { enviar, token: async () => "t" }),
  ).rejects.toThrow("Acesso negado.");
  estado.papel = "administrador";
  estado.linha = null;
  await expect(
    responderConversaRedes(ctx, { id: "c1", texto: "oi" }, { enviar, token: async () => "t" }),
  ).rejects.toThrow("Conversa não encontrada.");
  estado.linha = { id: "c1", vinculo_id: "v1", telefone: "5541999990001" };
  await expect(
    responderConversaRedes(
      ctx,
      { id: "c1", texto: "oi" },
      {
        enviar,
        token: async () => {
          throw Error("x");
        },
      },
    ),
  ).rejects.toThrow(/não está conectado/);
  expect(enviar).not.toHaveBeenCalled();
});

it("chama o contato de compras pelo chip da conversa", async () => {
  const enviar = vi.fn(async () => "msg-2");
  const r = await responderConversaRedes(
    ctx,
    { id: "c1", texto: "Olá, Mirian!", para: "compras" },
    { enviar, token: async () => "tok" },
  );
  expect(r).toEqual({ id: "c1", enviada: true });
  expect(enviar).toHaveBeenCalledWith("tok", "5541999126763", "Olá, Mirian!");
  expect(estado.rpcs[0]).toEqual({
    nome: "mimo_redes_compras_registrar",
    _id: "c1",
    _texto: "Olá, Mirian!",
    _message_id: "msg-2",
    _ok: true,
    _autor: "u1",
  });
});

it("não chama contato que pediu para sair nem telefone inválido", async () => {
  const enviar = vi.fn(async () => "x");
  estado.saiu = true;
  await expect(
    responderConversaRedes(
      ctx,
      { id: "c1", texto: "oi", para: "compras" },
      { enviar, token: async () => "t" },
    ),
  ).rejects.toThrow(/pediu para não receber/);
  estado.saiu = false;
  estado.rpcs = [];
  estado.conversa = { id: "c1", vinculo_id: "v1", contato_compras: { telefone: "123" } };
  await expect(
    responderConversaRedes(
      ctx,
      { id: "c1", texto: "oi", para: "compras" },
      { enviar, token: async () => "t" },
    ),
  ).rejects.toThrow(/contato de compras válido/);
  expect(enviar).not.toHaveBeenCalled();
});

describe("chamada automática do contato de compras", () => {
  const reserva = {
    pular: false,
    id: "c1",
    empresa_id: "e1",
    vinculo_id: "v1",
    telefone: "5541999126763",
    nome: "Mirian Stresser",
    loja: "MUNDO VERDE AGUA VERDE CURITIBA",
    rede: "Mundo Verde",
  };

  it("manda a mensagem padrão pelo chip e registra", async () => {
    const enviar = vi.fn(async () => "m1");
    const registrar = vi.fn(async () => {});
    const r = await chamarComprasRedes({
      reservar: async () => reserva,
      token: async () => "tok",
      enviar,
      registrar,
    });
    expect(r).toBe("chamado");
    const texto =
      "Olá, Mirian! Tudo bem? Aqui é da equipe comercial da MiMo Esse Pode. A loja Mundo Verde Agua Verde Curitiba passou seu contato como responsável pelas compras. Somos fornecedores homologados da Mundo Verde, com alimentação saudável para crianças. Posso te enviar nosso catálogo?";
    expect(enviar).toHaveBeenCalledWith("tok", "5541999126763", texto);
    expect(registrar).toHaveBeenCalledWith("c1", texto, "m1", true);
    expect(texto).not.toMatch(/R\$|\d+[.,]\d{2}|reais|%/);
  });

  it("nada a fazer, pulado e falha de envio", async () => {
    const registrar = vi.fn(async () => {});
    const base = { token: async () => "tok", enviar: async () => "x", registrar };
    expect(await chamarComprasRedes({ ...base, reservar: async () => null })).toBe("ocioso");
    expect(
      await chamarComprasRedes({ ...base, reservar: async () => ({ pular: true, id: "c1" }) }),
    ).toBe("pulado");
    expect(registrar).not.toHaveBeenCalled();
    const r = await chamarComprasRedes({
      ...base,
      reservar: async () => reserva,
      token: async () => {
        throw Error("desconectado");
      },
    });
    expect(r).toBe("falha");
    expect(registrar).toHaveBeenCalledWith("c1", expect.any(String), null, false);
  });

  it("sem nome nem rede usa a versão neutra", () => {
    expect(mensagemComprasRedes({ nome: "", loja: "", rede: "" })).toBe(
      "Olá! Tudo bem? Aqui é da equipe comercial da MiMo Esse Pode. A loja passou seu contato como responsável pelas compras. Trabalhamos com alimentação saudável para crianças. Posso te enviar nosso catálogo?",
    );
  });
});
