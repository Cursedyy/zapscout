import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { novoPedido } from "./mimo-pedido";
import { emitirPropostaMimo } from "./mimo-pedido.functions";
import { enviarMensagemLeadMimo } from "./mimo-whatsapp.functions";

const f = vi.hoisted(() => ({ acesso: vi.fn(), enviar: vi.fn(), admin: null as unknown }));
type Chamada = { data: unknown; context: unknown };
// A validação de entrada roda de verdade: é ela que barra o que o navegador não pode mandar.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validar = (v: unknown) => v;
    const b = {
      middleware: () => b,
      inputValidator: (fn: typeof validar) => {
        validar = fn;
        return b;
      },
      handler: (fn: (c: Chamada) => unknown) => async (c: Chamada) =>
        fn({ ...c, data: validar(c.data) }),
    };
    return b;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({
  get supabaseAdmin() {
    return f.admin;
  },
}));
vi.mock("./mimo-leads.server", () => ({ exigirMimo: f.acesso }));
vi.mock("./mimo-proposta", () => ({ gerarPdfProposta: async () => new Uint8Array([1]) }));
vi.mock("./mimo-whatsapp-envio.server", async (original) => ({
  ...(await original<typeof import("./mimo-whatsapp-envio.server")>()),
  enviarMensagemComercialMimo: f.enviar,
}));

const [empresa, usuario, lead, outroLead, pedidoId, propostaId, solicitacao] = [
  1, 2, 3, 4, 5, 6, 7,
].map((n) => `20000000-0000-4000-8000-00000000000${n}`);
const numero = "MIMO-000042-V1-01";
const arquivo = `${empresa}/${pedidoId}/v1-sintetica.pdf`;
let leadDoPedido = lead;
let registrada: Record<string, unknown> = {};

/** Supabase sintético. Como o de verdade, responde uma lista e só devolve objeto quando a chamada pede um. */
const banco = () =>
  createClient<Database>("https://mimo.example.invalid", "chave-sintetica", {
    auth: { persistSession: false },
    global: {
      fetch: async (entrada, opcoes) => {
        const { pathname } = new URL(String(entrada));
        if (pathname.startsWith("/storage/")) return Response.json({ Id: "1", Key: "1" });
        const recurso = pathname.split("/").pop() ?? "";
        if (recurso === "mimo_tira_proposta") registrada = JSON.parse(String(opcoes?.body));
        const linhas: Record<string, unknown[]> = {
          mimo_leads: [{ id: lead }],
          mimo_tira_pedidos_seguros: [
            {
              id: pedidoId,
              lead_id: leadDoPedido,
              numero: 42,
              versao: 1,
              documento: { ...novoPedido(), responsavelId: usuario },
            },
          ],
          mimo_tira_propostas: [{ arquivo, numero, pedido_id: pedidoId }],
          mimo_tira_proposta: [{ id: registrada._id, numero }],
        };
        const umSo = new Headers(opcoes?.headers).get("accept")?.includes("vnd.pgrst.object");
        return Response.json(umSo ? linhas[recurso][0] : linhas[recurso]);
      },
    },
  });
const chamar = (fn: unknown, data: unknown) =>
  (fn as (c: Chamada) => Promise<Record<string, unknown>>)({
    data,
    context: { supabase: banco(), userId: usuario },
  });
const pedidoDeEnvio = { leadId: lead, solicitacao, tipo: "proposta", propostaId };

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MIMO_TIRA_PERSISTENCIA", "ativa");
  leadDoPedido = lead;
  registrada = {};
  f.admin = banco();
  f.acesso.mockResolvedValue({ empresaId: empresa, usuarioId: usuario, papel: "vendedor" });
  f.enviar.mockResolvedValue({ estado: "enviada" });
});

it("emitir devolve o id e o número com que a proposta foi registrada", async () => {
  const r = await chamar(emitirPropostaMimo, { id: pedidoId, versao: 1 });
  expect(registrada._id).toMatch(/^[0-9a-f-]{36}$/);
  expect(r).toMatchObject({ id: registrada._id, numero, numeroPedido: 42 });
});

it("manda no chat o PDF registrado da proposta, pela linha de quem clicou", async () => {
  expect(await chamar(enviarMensagemLeadMimo, pedidoDeEnvio)).toEqual({ estado: "enviada" });
  expect(f.enviar).toHaveBeenCalledExactlyOnceWith(
    empresa,
    usuario,
    lead,
    { tipo: "proposta", arquivo, numero },
    solicitacao,
    true,
  );
});

it("não manda a proposta do pedido de outro lead", async () => {
  leadDoPedido = outroLead;
  await expect(chamar(enviarMensagemLeadMimo, pedidoDeEnvio)).rejects.toThrow(
    "Proposta indisponível para este lead.",
  );
  expect(f.enviar).not.toHaveBeenCalled();
});

it.each(["arquivo", "url", "numero", "caption", "texto"])(
  "recusa %s vindo do navegador",
  async (campo) => {
    await expect(
      chamar(enviarMensagemLeadMimo, { ...pedidoDeEnvio, [campo]: "sintetico" }),
    ).rejects.toThrow();
    expect(f.enviar).not.toHaveBeenCalled();
  },
);

it("catálogo e texto seguem como antes", async () => {
  await chamar(enviarMensagemLeadMimo, { leadId: lead, solicitacao, tipo: "catalogo" });
  await chamar(enviarMensagemLeadMimo, { leadId: lead, solicitacao, texto: " Olá! " });
  expect(f.enviar.mock.calls.map((c) => c[3])).toEqual([{ tipo: "catalogo" }, { texto: "Olá!" }]);
});
