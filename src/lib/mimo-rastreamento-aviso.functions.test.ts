import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { novoPedido } from "./mimo-pedido";
import { chavesAviso } from "./mimo-rastreamento-aviso";
import { avisarClienteMimo } from "./mimo-rastreamento.functions";

const f = vi.hoisted(() => ({
  acesso: vi.fn(),
  enviar: vi.fn(),
  fila: [] as unknown[],
  filaErro: false,
  erroEm: "",
  admin: null as unknown,
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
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
vi.mock("./mimo-tira.server", () => ({ exigirAtivacaoTira: () => undefined }));
vi.mock("./mimo-whatsapp-envio.server", () => ({ enviarMensagemComercialMimo: f.enviar }));

const empresa = "10000000-0000-4000-8000-000000000001";
const usuario = "20000000-0000-4000-8000-000000000001";
const lead = "30000000-0000-4000-8000-000000000001";
const pedidoId = "40000000-0000-4000-8000-000000000001";
const pedido = {
  id: pedidoId,
  empresa_id: empresa,
  lead_id: lead,
  numero: 42,
  versao: 3,
  documento: {
    ...novoPedido(),
    cliente: "Empório Sintético",
    status: "enviado",
    cotacaoId: "c1",
    cotacoes: [
      {
        id: "c1",
        modalidade: "PAC",
        prazo: "Até 7 dias úteis",
        modo: "remessa",
        valor: 100,
        valoresVolumes: {},
        assinatura: "a",
        registradaEm: "2026-12-20T12:00:00.000Z",
        oficial: true,
        transportadora: "Correios",
      },
    ],
  },
  pix: null,
  recebimentos: [],
  total: 100,
  produtos: 100,
  frete: 0,
  status: "enviado",
  created_at: "2026-12-18T12:00:00Z",
  updated_at: "2026-12-21T12:00:00Z",
};

const urls: string[] = [];
/** O vendedor não lê a tabela de linhas (política só do administrador): a RLS devolve lista vazia. */
const rotasDoUsuario = (url: RequestInfo | URL) =>
  String(url).includes("/mimo_whatsapp_vinculos") ? Promise.resolve(Response.json([])) : rotas(url);
async function rotas(entrada: RequestInfo | URL) {
  const url = String(entrada);
  urls.push(url);
  const tabela = new URL(url).pathname.split("/").pop();
  if (tabela === "mimo_agente_fila")
    return f.filaErro ? Response.json({ message: "x" }, { status: 500 }) : Response.json(f.fila);
  if (tabela === f.erroEm) return Response.json({ message: "x" }, { status: 500 });
  const dados: Record<string, unknown[]> = {
    mimo_tira_pedidos_seguros: [pedido],
    mimo_leads: [{ telefone_normalizado: "5511999990000" }],
    mimo_whatsapp_vinculos: [{ numero_comercial: "5511988887777" }],
    mimo_frenet_remessas: [{ codigo: "AB123456789BR" }],
  };
  return Response.json(dados[tabela ?? ""] ?? []);
}
const cliente = (rotas_ = rotas) =>
  createClient<Database>("https://mimo.example.invalid", "chave-sintetica", {
    global: { fetch: rotas_ },
    auth: { persistSession: false },
  });
const avisar = (data: { enviar: boolean; nf?: string }) =>
  (
    avisarClienteMimo as unknown as (args: unknown) => Promise<{
      situacao: string;
      estado: string | null;
      canal: { tipo: string };
    }>
  )({ context: { supabase: cliente(rotasDoUsuario), userId: usuario }, data: { pedidoId, status: "enviado", nf: "", ...data } });

beforeEach(() => {
  vi.resetAllMocks();
  urls.length = 0;
  f.fila = [];
  f.filaErro = false;
  f.erroEm = "";
  f.admin = cliente();
  f.acesso.mockResolvedValue({ empresaId: empresa, usuarioId: usuario, papel: "vendedor" });
  f.enviar.mockResolvedValue({ estado: "enviada" });
});

it("envia pela fila do painel, na conversa do lead, com a primeira chave do status", async () => {
  const r = await avisar({ enviar: true });
  const chaves = await chavesAviso(pedidoId, "enviado");
  expect(f.enviar).toHaveBeenCalledOnce();
  const [emp, ator, leadId, conteudo, chave, pessoal] = f.enviar.mock.calls[0];
  expect([emp, ator, leadId, chave, pessoal]).toEqual([empresa, usuario, lead, chaves[0], true]);
  expect(conteudo.texto).toContain("Código de rastreio: AB123456789BR");
  expect(conteudo.texto).toContain("Previsão de entrega: até 7 dias úteis após o envio.");
  expect(r).toMatchObject({ situacao: "enviado", estado: "enviada" });
  const fila = urls.find((u) => u.includes("/mimo_agente_fila"));
  expect(fila).toContain(`empresa_id=eq.${empresa}`);
  expect(decodeURIComponent(fila ?? "")).toContain(`solicitacao=in.(${chaves.join(",")})`);
});

it("prévia não envia", async () => {
  const r = await avisar({ enviar: false });
  expect(f.enviar).not.toHaveBeenCalled();
  expect(r).toMatchObject({ situacao: "enviar", canal: { tipo: "conversa" }, estado: null });
});

it("não reenvia aviso já enviado deste status", async () => {
  const [k0, k1] = await chavesAviso(pedidoId, "enviado");
  f.fila = [
    { solicitacao: k0, estado: "falha", reservada_em: null },
    { solicitacao: k1, estado: "enviada", reservada_em: null },
  ];
  expect(await avisar({ enviar: true })).toMatchObject({ situacao: "enviado", estado: null });
  expect(f.enviar).not.toHaveBeenCalled();
});

it("depois de uma falha usa a próxima chave", async () => {
  const [k0, k1] = await chavesAviso(pedidoId, "enviado");
  f.fila = [{ solicitacao: k0, estado: "falha", reservada_em: null }];
  await avisar({ enviar: true });
  expect(f.enviar.mock.calls[0][4]).toBe(k1);
});

it("sem conferir a fila não envia", async () => {
  f.filaErro = true;
  await expect(avisar({ enviar: true })).rejects.toThrow("avisos anteriores");
  expect(f.enviar).not.toHaveBeenCalled();
});

it.each(["mimo_leads", "mimo_whatsapp_vinculos", "mimo_frenet_remessas"])("sem ler %s não envia", async (tabela) => {
  f.erroEm = tabela;
  await expect(avisar({ enviar: true })).rejects.toThrow("Não foi possível conferir");
  expect(f.enviar).not.toHaveBeenCalled();
});

it("quem não envia pelo painel recebe o WhatsApp manual", async () => {
  f.acesso.mockResolvedValue({ empresaId: empresa, usuarioId: usuario, papel: "administrativo" });
  expect(await avisar({ enviar: true })).toMatchObject({
    canal: { tipo: "telefone", telefone: "5511999990000" },
    estado: null,
  });
  expect(f.enviar).not.toHaveBeenCalled();
});
