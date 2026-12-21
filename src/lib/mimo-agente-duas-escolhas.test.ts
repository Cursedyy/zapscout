import { beforeEach, expect, it, vi } from "vitest";
import { configInicialAgente, finalizarResultadoAgente, respostaDeterministicaAgente } from "./mimo-agente";
import { escolhasDuplasAgente } from "./mimo-agente-escolhas";
import { FORMULARIO_INFLUENCER_AGENTE, FORMULARIO_REPRESENTANTE_AGENTE } from "./mimo-agente-formularios";
import {
  PERGUNTA_ASSUNTO_AGENTE,
  PERGUNTA_MARKETING_AGENTE,
  PERGUNTA_MINIMO_REVENDA_AGENTE,
  PERGUNTA_REVENDA_AGENTE,
  opcoesPerguntaAgente,
} from "./mimo-agente-opcoes";
const f = vi.hoisted(() => ({
  fila: vi.fn(), ficha: vi.fn(), modelo: vi.fn(), perfil: vi.fn(), processar: vi.fn(),
  remetente: vi.fn(), enviarTexto: vi.fn(), enviarMedia: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { storage: { from: () => ({}) } } }));
vi.mock("./mimo-agente-db.server", () => ({ workerAgente: f.fila }));
vi.mock("./mimo-agente-revenda.server", () => ({ lerFichaRevendaAgente: f.ficha }));
vi.mock("./mimo-agente-modelo.server", () => ({ gerarRespostaAgente: f.modelo }));
vi.mock("./mimo-agente-aprendizado.server", () => ({ lerAprendizadoAgente: f.perfil }));
vi.mock("./mimo-agente-processador.server", () => ({ processarRespostaAgente: f.processar }));
vi.mock("./mimo-whatsapp-remetente.server", () => ({ obterRemetenteAgente: f.remetente }));
vi.mock("./uazapi.server", () => ({
  uazSendText: f.enviarTexto, uazSendMedia: f.enviarMedia, uazPresence: vi.fn(),
  uazBuscarMensagemRecebida: vi.fn(), uazBaixarImagem: vi.fn(),
}));
import { executarAgenteMimo } from "./mimo-agente-worker.server";

// Conversa fictícia; os textos dos toques são os que os botões do menu de perfil gravam.
const a = (content: string) => ({ role: "assistant" as const, content });
const u = (content: string) => ({ role: "user" as const, content });
const REVENDEDOR = "Quero revender";
const INFLUENCIADOR = "Quero parceria como influenciador";
const inicio = [u("Oi"), a("Como você se chama?"), u("Ana"), a(`Prazer, Ana! ${PERGUNTA_ASSUNTO_AGENTE}`)];
// O caso relatado: Revendedor(a), pergunta do mínimo, e o toque em Influenciador(a) chega com o "Sim".
const relatado = [...inicio, u(REVENDEDOR), a(PERGUNTA_MINIMO_REVENDA_AGENTE), u(INFLUENCIADOR), u("Sim, concordo")];
const juntos = [...inicio, u(REVENDEDOR), u(INFLUENCIADOR)];
const id = "00000000-0000-4000-8000-000000000001";
beforeEach(() => { vi.resetAllMocks(); });

it.each([["o toque em Influenciador(a) chega com o Sim do pedido mínimo", relatado], ["os dois toques chegam juntos", juntos]])(
  "duas opções do menu de perfil pedem uma única escolha: %s",
  (_caso, mensagens) => {
    const r = respostaDeterministicaAgente(configInicialAgente, mensagens, {});
    expect(r).toMatchObject({ estado: "agente", encaminhar: false, motivo: "" });
    expect(r?.resposta).toContain("Revendedor(a) e Parceria/influência");
    expect(r?.resposta.endsWith(PERGUNTA_ASSUNTO_AGENTE)).toBe(true);
    expect(r?.resposta).not.toContain("influenciadores");
    // A pergunta repetida volta com os botões do menu de perfil.
    expect(opcoesPerguntaAgente(r!.resposta)).toHaveLength(9);
    // A resposta do modelo também não substitui o pedido de uma única escolha.
    expect(finalizarResultadoAgente(configInicialAgente, mensagens, {}, {
      resposta: FORMULARIO_INFLUENCER_AGENTE, dados: {}, encaminhar: false, motivo: "",
    }).resposta).toBe(r!.resposta);
  },
);

it("depois de perguntar de novo, vale a escolha única do lead", () => {
  const repetida = [...relatado, a(respostaDeterministicaAgente(configInicialAgente, relatado, {})!.resposta)];
  expect(respostaDeterministicaAgente(configInicialAgente, [...repetida, u(INFLUENCIADOR)], {}))
    .toMatchObject({ resposta: FORMULARIO_INFLUENCER_AGENTE, motivo: "parceria_influencia" });
  const revenda = [...repetida, u(REVENDEDOR)];
  expect(escolhasDuplasAgente(revenda, {})).toBeNull();
  expect(respostaDeterministicaAgente(configInicialAgente, revenda, {})?.resposta ?? "").not.toContain("influenciadores");
});

it("não pergunta de novo sem uma segunda escolha de perfil", () => {
  // O mesmo botão duas vezes.
  expect(escolhasDuplasAgente([...inicio, u(REVENDEDOR), u(REVENDEDOR)], {})).toBeNull();
  // Uma escolha só, seguida da resposta ao pedido mínimo.
  expect(escolhasDuplasAgente([...inicio, u(REVENDEDOR), a(PERGUNTA_MINIMO_REVENDA_AGENTE), u("Sim, concordo")], {})).toBeNull();
  // "Quero revender" como resposta aos botões de interesse em revenda não é segunda escolha.
  expect(escolhasDuplasAgente([...inicio, u("Consumo próprio"), a(PERGUNTA_REVENDA_AGENTE), u(REVENDEDOR)], {})).toBeNull();
  // "Sou influenciador(a)" como resposta à pergunta do marketing segue para o formulário.
  const marketing = [...inicio, u(REVENDEDOR), a(PERGUNTA_MARKETING_AGENTE), u(INFLUENCIADOR)];
  expect(escolhasDuplasAgente(marketing, {})).toBeNull();
  expect(respostaDeterministicaAgente(configInicialAgente, marketing, {})).toMatchObject({ resposta: FORMULARIO_INFLUENCER_AGENTE });
  // Sem menu de perfil na conversa.
  expect(escolhasDuplasAgente([u(REVENDEDOR), u(INFLUENCIADOR)], {})).toBeNull();
});

it("Distribuidor(a) depois do formulário de representante é escolha nova, não dupla (caso 04/12)", () => {
  const conversa = [...inicio, u("Quero ser representante"), a(FORMULARIO_REPRESENTANTE_AGENTE), u("Quero distribuir")];
  expect(escolhasDuplasAgente(conversa, {})).toBeNull();
  const r = respostaDeterministicaAgente(configInicialAgente, conversa, {});
  expect(r?.resposta ?? "").not.toContain("Recebi mais de uma resposta");
  expect(r?.resposta ?? "").not.toContain("representantes");
  expect(r?.motivo ?? "").not.toBe("representacao");
  // O mesmo vale depois do formulário de influenciador.
  expect(escolhasDuplasAgente([...inicio, u(INFLUENCIADOR), a(FORMULARIO_INFLUENCER_AGENTE), u(REVENDEDOR)], {})).toBeNull();
});

it("conversa em andamento não é reaberta por duas escolhas antigas", () => {
  const antiga = [...juntos, a(PERGUNTA_MINIMO_REVENDA_AGENTE), u("Sim, concordo")];
  expect(escolhasDuplasAgente(antiga, {})).toBeNull();
});

it("worker pede uma única escolha sem modelo e sem enviar o formulário de influenciador", async () => {
  f.fila.mockResolvedValue({
    id, reserva: id, empresa: id, conversa: id, telefone: "5511900000000", vinculo: id, config: configInicialAgente,
    dados: {}, mensagens: relatado, encerramentoRevenda: true, parceriaInfluencia: true,
  });
  let resultado: unknown;
  f.processar.mockImplementation(async (d) => { resultado = await d.gerar(); });
  await executarAgenteMimo();
  expect(resultado).toMatchObject({ estado: "agente", encaminhar: false, motivo: "" });
  expect((resultado as { resposta: string }).resposta.endsWith(PERGUNTA_ASSUNTO_AGENTE)).toBe(true);
  expect(f.modelo).not.toHaveBeenCalled();
});

// Caso 09/12/2026: Distribuidor(a) + Influenciador(a); o lead responde o estado, não o menu.
const DISTRIBUIR = "Quero distribuir";
const pedido = [...inicio, u(DISTRIBUIR), a("Em qual estado você pretende distribuir?"), u(INFLUENCIADOR),
  a(respostaDeterministicaAgente(configInicialAgente, [...inicio, u(DISTRIBUIR), u(INFLUENCIADOR)], {})!.resposta)];

it("estado respondido depois do pedido de escolha única repete o menu uma vez", () => {
  const r = respostaDeterministicaAgente(configInicialAgente, [...pedido, u("Minas Gerais")], {});
  expect(r).toMatchObject({ estado: "agente", encaminhar: false, motivo: "" });
  expect(r?.resposta.endsWith(PERGUNTA_ASSUNTO_AGENTE)).toBe(true);
  expect(opcoesPerguntaAgente(r!.resposta)).toHaveLength(9);
  // Depois da repetição não há laço: a próxima resposta segue o fluxo normal.
  const repetida = [...pedido, u("Minas Gerais"), a(r!.resposta)];
  expect(escolhasDuplasAgente([...repetida, u("Minas Gerais")], {})).toBeNull();
});

it("dizer o perfil por escrito depois do pedido vale como escolha", () => {
  expect(escolhasDuplasAgente([...pedido, u("sou distribuidor mesmo")], {})).toBeNull();
});
