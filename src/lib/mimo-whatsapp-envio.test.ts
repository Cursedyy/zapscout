import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import { caminhoComprovanteSuframa } from "./mimo-suframa";
import { enviarMensagemComercialMimo, propostaDoLeadMimo } from "./mimo-whatsapp-envio.server";
import { CATALOGO_CHAT_MIMO, conteudoRecebidoMimo, legendaPropostaChatMimo } from "./mimo-whatsapp";

const api = vi.hoisted(() => ({
  operar: vi.fn(), worker: vi.fn(), token: vi.fn(), enviar: vi.fn(), enviarPdf: vi.fn(),
  catalogo: vi.fn(), bucket: vi.fn(), assinar: vi.fn(), linhaPessoal: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { storage: { from: (bucket: string) => { api.bucket(bucket); return { createSignedUrl: api.assinar }; } } },
}));
vi.mock("./mimo-agente-db.server", () => ({
  operarConversaComercial: api.operar, workerAgente: api.worker,
  catalogoChatMimo: api.catalogo, suportaConversaPessoal: api.linhaPessoal,
}));
vi.mock("./mimo-whatsapp-remetente.server", () => ({ obterRemetenteAgente: api.token }));
vi.mock("./uazapi.server", () => ({ uazSendText: api.enviar, uazSendMedia: api.enviarPdf }));

const tarefa = { id: "10000000-0000-4000-8000-000000000001", reserva: "10000000-0000-4000-8000-000000000002" };
const reserva = { ...tarefa, estado: "reservada", telefone: "5511999990001",
  vinculo: "10000000-0000-4000-8000-000000000003", numeroComercial: "5511888880001" };
const responder = () => enviarMensagemComercialMimo("empresa", "vendedor", "lead", { texto: "Olá!" }, "solicitacao");
const enviarCatalogo = () => enviarMensagemComercialMimo("empresa", "vendedor", "lead", { tipo: "catalogo" }, "solicitacao", true);
const enviarProposta = () => enviarMensagemComercialMimo("empresa", "vendedor", "lead",
  { tipo: "proposta", arquivo: "empresa/pedido/v1-sintetica.pdf", numero: "MIMO-000123-V1-01" }, "solicitacao");

afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MIMO_TIRA_PERSISTENCIA", "ativa");
  api.operar.mockResolvedValueOnce(reserva).mockResolvedValueOnce(true);
  api.token.mockResolvedValue("sintetico");
  api.worker.mockResolvedValue(true);
  api.linhaPessoal.mockResolvedValue(true);
  api.catalogo.mockResolvedValue("empresa/arquivo.pdf");
  api.assinar.mockResolvedValue({ data: { signedUrl: "https://storage.example.invalid/pdf" }, error: null });
});

it("envia o PDF publicado pela linha do vendedor e registra o título no histórico", async () => {
  api.enviarPdf.mockResolvedValue({ id: "5511888880001:pdf-aceito" });
  expect(await enviarCatalogo()).toEqual({ estado: "enviada", identidade: { messageId: "pdf-aceito", vinculoId: reserva.vinculo }, numeroSaida: reserva.numeroComercial });
  expect(api.bucket).toHaveBeenCalledExactlyOnceWith("mimo-agente-materiais");
  expect(api.assinar).toHaveBeenCalledExactlyOnceWith("empresa/arquivo.pdf", 90, { download: "Catalogo-MiMo.pdf" });
  expect(api.operar.mock.calls[0]).toEqual(["empresa", "vendedor", "lead", "reservar", { texto: CATALOGO_CHAT_MIMO, solicitacao: "solicitacao" }]);
  expect(api.token).toHaveBeenCalledExactlyOnceWith("empresa", reserva.vinculo, "vendedor");
  expect(api.enviarPdf).toHaveBeenCalledExactlyOnceWith("sintetico", reserva.telefone, "https://storage.example.invalid/pdf", { type: "document", caption: CATALOGO_CHAT_MIMO });
  expect(api.enviar).not.toHaveBeenCalled();
  expect(api.worker).toHaveBeenCalledExactlyOnceWith("enviada", { ...tarefa, messageId: "pdf-aceito" });
});

it("preserva o atendimento quando falta catálogo e cancela quando ele deixa de estar publicado", async () => {
  api.catalogo.mockResolvedValueOnce(null);
  expect(await enviarCatalogo()).toEqual({ estado: "catalogo_indisponivel" });
  expect(api.operar).not.toHaveBeenCalled();
  expect(api.assinar).not.toHaveBeenCalled();
  api.catalogo.mockResolvedValueOnce("empresa/arquivo.pdf").mockResolvedValueOnce(null);
  expect(await enviarCatalogo()).toEqual({ estado: "catalogo_indisponivel" });
  expect(api.operar).toHaveBeenCalledTimes(1);
  expect(api.worker).toHaveBeenCalledExactlyOnceWith("cancelar", tarefa);
  expect(api.enviarPdf).not.toHaveBeenCalled();
});

it("reconhece a legenda do PDF no eco da API sem interpretar anexos recebidos", () => {
  const evento = { fromMe: true, wasSentByApi: true, messageType: "DocumentMessage", text: CATALOGO_CHAT_MIMO };
  expect(conteudoRecebidoMimo(evento, "")).toBe(CATALOGO_CHAT_MIMO);
  expect(conteudoRecebidoMimo({ ...evento, fromMe: false }, CATALOGO_CHAT_MIMO)).toBe("[anexo indisponivel]");
});

it("envia o PDF emitido da proposta sem consultar o catálogo e registra a legenda no histórico", async () => {
  api.enviarPdf.mockResolvedValue({ id: "5511888880001:proposta-aceita" });
  expect(await enviarProposta()).toEqual({ estado: "enviada", identidade: { messageId: "proposta-aceita", vinculoId: reserva.vinculo }, numeroSaida: reserva.numeroComercial });
  expect(api.bucket).toHaveBeenCalledExactlyOnceWith("mimo-propostas");
  expect(api.assinar).toHaveBeenCalledExactlyOnceWith("empresa/pedido/v1-sintetica.pdf", 90, { download: "Proposta-MiMo-MIMO-000123-V1-01.pdf" });
  expect(api.catalogo).not.toHaveBeenCalled();
  expect(api.operar.mock.calls[0]).toEqual(["empresa", "vendedor", "lead", "reservar", { texto: "Proposta MiMo (PDF) · MIMO-000123-V1-01", solicitacao: "solicitacao" }]);
  expect(api.token).toHaveBeenCalledExactlyOnceWith("empresa", reserva.vinculo, "vendedor");
  expect(api.enviarPdf).toHaveBeenCalledExactlyOnceWith("sintetico", reserva.telefone, "https://storage.example.invalid/pdf",
    { type: "document", caption: "Proposta MiMo (PDF) · MIMO-000123-V1-01", docName: "Proposta-MiMo-MIMO-000123-V1-01.pdf" });
  expect(api.enviar).not.toHaveBeenCalled();
  expect(api.worker).toHaveBeenCalledExactlyOnceWith("enviada", { ...tarefa, messageId: "proposta-aceita" });
});

it("sem o PDF da proposta não reserva nem envia", async () => {
  api.assinar.mockResolvedValueOnce({ data: null, error: { message: "Object not found" } });
  expect(await enviarProposta()).toEqual({ estado: "proposta_indisponivel" });
  api.assinar.mockRejectedValueOnce(new Error("rede"));
  expect(await enviarProposta()).toEqual({ estado: "proposta_indisponivel" });
  expect(api.operar).not.toHaveBeenCalled();
  expect(api.enviarPdf).not.toHaveBeenCalled();
});

const [empresa, lead, outroLead, pedido, propostaId] = [1, 2, 3, 4, 5].map((n) => `20000000-0000-4000-8000-00000000000${n}`);
const emitida = { arquivo: `${empresa}/${pedido}/v1-sintetica.pdf`, numero: "MIMO-000123-V1-01", pedido_id: pedido };
/** PostgREST sintético: cada tabela devolve as linhas dadas, e as consultas ficam registradas. */
function banco(tabelas: Record<string, unknown[]>) {
  const consultas: URL[] = [];
  const db = createClient<Database>("https://mimo.example.invalid", "chave-sintetica", {
    auth: { persistSession: false },
    global: { fetch: async (entrada) => {
      const url = new URL(String(entrada));
      consultas.push(url);
      return Response.json(tabelas[url.pathname.split("/").pop() ?? ""] ?? []);
    } },
  });
  return { db, consultas };
}

it("resolve a proposta emitida para o próprio lead, sempre dentro da empresa", async () => {
  const { db, consultas } = banco({ mimo_tira_propostas: [emitida], mimo_tira_pedidos_seguros: [{ lead_id: lead }] });
  expect(await propostaDoLeadMimo(db, empresa, lead, propostaId)).toEqual({ arquivo: emitida.arquivo, numero: emitida.numero });
  expect(consultas.map((u) => [u.pathname.split("/").pop(), u.searchParams.get("empresa_id"), u.searchParams.get("id")])).toEqual([
    ["mimo_tira_propostas", `eq.${empresa}`, `eq.${propostaId}`],
    ["mimo_tira_pedidos_seguros", `eq.${empresa}`, `eq.${pedido}`],
  ]);
});

it.each<[string, Record<string, unknown[]>]>([
  ["pedido de outro lead", { mimo_tira_propostas: [emitida], mimo_tira_pedidos_seguros: [{ lead_id: outroLead }] }],
  ["pedido que a pessoa não enxerga", { mimo_tira_propostas: [emitida] }],
  ["proposta inexistente", { mimo_tira_pedidos_seguros: [{ lead_id: lead }] }],
  ["arquivo de outra empresa", { mimo_tira_propostas: [{ ...emitida, arquivo: `${outroLead}/${pedido}/v1.pdf` }], mimo_tira_pedidos_seguros: [{ lead_id: lead }] }],
  ["outro documento do mesmo bucket", { mimo_tira_propostas: [{ ...emitida, arquivo: caminhoComprovanteSuframa(empresa, lead, propostaId) }], mimo_tira_pedidos_seguros: [{ lead_id: lead }] }],
])("recusa a proposta: %s", async (_, tabelas) => {
  await expect(propostaDoLeadMimo(banco(tabelas).db, empresa, lead, propostaId)).rejects.toThrow("Proposta indisponível para este lead.");
});

it("com o Tira-pedido desligado não consulta a proposta", async () => {
  vi.stubEnv("MIMO_TIRA_PERSISTENCIA", "");
  const { db, consultas } = banco({ mimo_tira_propostas: [emitida], mimo_tira_pedidos_seguros: [{ lead_id: lead }] });
  await expect(propostaDoLeadMimo(db, empresa, lead, propostaId)).rejects.toThrow("aguardando ativação");
  expect(consultas).toEqual([]);
});

it("guarda a legenda da proposta no eco da API e nenhum outro texto de anexo", () => {
  const legenda = legendaPropostaChatMimo("MIMO-000123-V1-01");
  const evento = { fromMe: true, wasSentByApi: true, messageType: "DocumentMessage", content: { caption: legenda } };
  expect(conteudoRecebidoMimo(evento, "")).toBe("Proposta MiMo (PDF) · MIMO-000123-V1-01");
  expect(conteudoRecebidoMimo({ ...evento, fromMe: false }, legenda)).toBe("[anexo indisponivel]");
  expect(conteudoRecebidoMimo({ ...evento, wasSentByApi: false }, legenda)).toBe("[anexo indisponivel]");
  for (const parecida of ["Proposta MiMo (PDF)", legendaPropostaChatMimo(""), legendaPropostaChatMimo("mimo-1"), legendaPropostaChatMimo("A".repeat(41)), `Segue ${legenda}`, `${legenda} confira`, `${legenda}\nconfira`])
    expect(conteudoRecebidoMimo({ ...evento, content: { caption: parecida } }, parecida), parecida).toBe("[anexo indisponivel]");
});

it("envia ao destinatário da reserva e grava o mesmo identificador usado pelo webhook", async () => {
  api.enviar.mockResolvedValueOnce({ id: "5511888880001:aceite-1" });
  expect(await responder()).toEqual({ estado: "enviada", identidade: { messageId: "aceite-1", vinculoId: reserva.vinculo }, numeroSaida: reserva.numeroComercial });
  expect(api.enviar).toHaveBeenCalledExactlyOnceWith("sintetico", reserva.telefone, "Olá!");
  expect(api.worker).toHaveBeenCalledExactlyOnceWith("enviada", { ...tarefa, messageId: "aceite-1" });
});

it("usa a linha própria por padrão e nunca consulta a linha de entrada", async () => {
  api.enviar.mockResolvedValueOnce({ id: "5511888880001:admin-1" });
  await enviarMensagemComercialMimo("empresa", "administrador", "lead", { texto: "Olá!" }, "solicitacao");
  expect(api.linhaPessoal).toHaveBeenCalledWith("empresa", "administrador");
  expect(api.token).toHaveBeenCalledWith("empresa", reserva.vinculo, "administrador");
});

it("preserva o estado incerto após timeout e deduplica novas chamadas com a mesma solicitação", async () => {
  api.operar.mockResolvedValueOnce({ estado: "incerta" });
  api.enviar.mockRejectedValueOnce(new Error("timeout"));
  expect(await responder()).toEqual({ estado: "incerta" });
  expect(await responder()).toEqual({ estado: "incerta" });
  expect(api.enviar).toHaveBeenCalledTimes(1);
  expect(api.worker).toHaveBeenCalledExactlyOnceWith("incerta", tarefa);
});

it("encerra a tentativa antes de enviar quando a conexão comercial está indisponível", async () => {
  api.token.mockResolvedValueOnce(null);
  expect(await responder()).toEqual({ estado: "linha_indisponivel" });
  expect(api.enviar).not.toHaveBeenCalled();
  expect(api.worker).toHaveBeenCalledExactlyOnceWith("falha", tarefa);
});
