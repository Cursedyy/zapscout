import { beforeEach, expect, it, vi } from "vitest";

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
}));
vi.mock("./mimo-leads.server", () => ({
  exigirMimo: async () => ({ papel: estado.papel, empresaId: "e1" }),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (tabela: string) => ({
      update: (v: object) => {
        estado.updates.push({ tabela, ...v });
        const q = {
          eq: () => q,
          then: (r: (v: unknown) => unknown) => r({ error: null }),
          select: async () => ({ data: estado.linha ? [estado.linha] : [], error: null }),
        };
        return q;
      },
      select: () => {
        const q = {
          eq: () => q,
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

const { responderConversaRedes } = await import("./mimo-redes-agente.server");
const ctx = { supabase: {} as never, userId: "u1" };

beforeEach(() => {
  estado.papel = "gestor";
  estado.linha = { id: "c1", vinculo_id: "v1", telefone: "5541999990001" };
  estado.updates = [];
  estado.inserts = [];
  estado.saiu = false;
  estado.conversa = {
    id: "c1",
    vinculo_id: "v1",
    contato_compras: { nome: "Mirian", telefone: "41 9-9912-6763" },
  };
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
  expect(estado.inserts[0]).toMatchObject({
    texto: "Para Mirian: Olá, Mirian!",
    direcao: "equipe",
  });
  expect(estado.updates[0]).toMatchObject({ motivo: "A equipe chamou Mirian pelo chip." });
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
