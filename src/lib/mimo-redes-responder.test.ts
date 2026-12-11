import { beforeEach, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  papel: "gestor",
  linha: { id: "c1", vinculo_id: "v1", telefone: "5541999990001" } as object | null,
  updates: [] as object[],
  inserts: [] as object[],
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
          select: async () => ({ data: estado.linha ? [estado.linha] : [], error: null }),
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
