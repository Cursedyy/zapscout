import { beforeEach, expect, it, vi } from "vitest";
const modelo = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("./mimo-agente-modelo.server", () => ({ chamarModeloAgente: modelo }));
import { configAgenteSchema, configInicialAgente } from "./mimo-agente";
import { FORMULARIO_REPRESENTANTE_AGENTE } from "./mimo-agente-formularios";
import { PERGUNTA_ASSUNTO_AGENTE } from "./mimo-agente-opcoes";
import { EXPLICACAO_REPRESENTANTE, responderRepresentanteAgente } from "./mimo-agente-representante.server";
const perguntar = (content: string, catalogo = true) => responderRepresentanteAgente(configInicialAgente,
  [{ role: "assistant", content: FORMULARIO_REPRESENTANTE_AGENTE }, { role: "user", content }], {}, catalogo);
const json = (resposta: string) => modelo.mockResolvedValue({ texto: JSON.stringify({ resposta }), provedor: "claude" });
beforeEach(() => { modelo.mockReset(); });

it("caso real 07/12/2026: explica como funciona, sem escalar", async () => {
  expect(await perguntar("Mas gostaria de saber como funciona")).toMatchObject({
    resposta: EXPLICACAO_REPRESENTANTE, estado: "agente", encaminhar: false, motivo: "representante_respondido" });
});
it("comissão nunca recebe número inventado", async () => {
  const r = await perguntar("Qual a comissão?");
  expect(r.resposta).toContain("durante a seleção");
  expect(modelo).not.toHaveBeenCalled();
});
it("outra dúvida usa o modelo; resposta insegura ou falha cai na explicação", async () => {
  json("Sim, pode se cadastrar mesmo sem CORE informado.");
  expect((await perguntar("Posso atender duas cidades?")).resposta).toContain("pode se cadastrar");
  json("Você ganha 10% por venda");
  expect((await perguntar("E para o Nordeste?")).resposta).toBe(EXPLICACAO_REPRESENTANTE);
  modelo.mockImplementation(async () => { throw new Error("x"); });
  expect((await perguntar("E para o Nordeste?")).resposta).toBe(EXPLICACAO_REPRESENTANTE);
});
it("envia catálogo, oferece o menu a quem quer revender e só passa à equipe se pedirem uma pessoa", async () => {
  expect(await perguntar("Me envia o catálogo")).toMatchObject({ materialSolicitado: "catalogo", encaminhar: false });
  expect((await perguntar("Então quero revender")).resposta).toBe(PERGUNTA_ASSUNTO_AGENTE);
  expect(await perguntar("Quero falar com um atendente")).toMatchObject({ estado: "humano", encaminhar: true });
});
it("caso real 09/12/2026: 'Consumo próprio' depois do formulário recebe o site, sem passar pelo modelo", async () => {
  const c = configAgenteSchema.parse({ ...configInicialAgente, varejo: { url: "https://loja.exemplo.com.br/", cupom: "TESTE10", revisado: true } });
  const r = await responderRepresentanteAgente(c,
    [{ role: "assistant", content: FORMULARIO_REPRESENTANTE_AGENTE }, { role: "user", content: "Consumo próprio" }], {}, true);
  expect(r).toMatchObject({ estado: "agente", encaminhar: false });
  expect(r.resposta).toContain("https://loja.exemplo.com.br/");
  expect(modelo).not.toHaveBeenCalled();
});
it("'catalago' com erro de digitação também recebe o catálogo", async () => {
  expect(await perguntar("tem catalago?")).toMatchObject({ materialSolicitado: "catalogo" });
});
