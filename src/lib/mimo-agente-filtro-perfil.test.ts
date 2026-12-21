import { expect, it } from "vitest";
import {
  configInicialAgente,
  INICIO_SEM_NEGOCIO_AGENTE,
  representacaoAgente,
  repeticaoImediataAgente,
  respostaDeterministicaAgente,
  RESPOSTA_FORNECEDOR_AGENTE,
  type MensagemAgente,
  type ResultadoAgente,
} from "./mimo-agente";
import { escolhasDuplasAgente } from "./mimo-agente-escolhas";
import { FORMULARIO_INFLUENCER_AGENTE, FORMULARIO_REPRESENTANTE_AGENTE } from "./mimo-agente-formularios";
import { ABERTURA_AGENTE, PERGUNTA_NOME_AGENTE, textoOpcaoAgente } from "./mimo-agente-opcoes";
import { sequenciaInicialAgente } from "./mimo-agente-sequencia";

// Owner 21/12/2026: profile first; only resale with a business and distributors are qualified.
const c = { ...configInicialAgente, varejo: { url: "https://www.mimoessepode.com.br/", cupom: "MIMOCONSULTOR", cupomAutoaplicado: false, revisado: true } };
const u = (content: string): MensagemAgente => ({ role: "user", content });
const a = (content: string): MensagemAgente => ({ role: "assistant", content });
const toque = (id: string) => u(textoOpcaoAgente(id)!);
const turno = (m: MensagemAgente[]): ResultadoAgente | null =>
  escolhasDuplasAgente(m, {}) ?? sequenciaInicialAgente(m, {}) ?? respostaDeterministicaAgente(c, m, {});
const inicio = [u("Oi"), a(ABERTURA_AGENTE)];

it("fora do perfil sai na hora com o destino certo, sem qualificar nem encaminhar", () => {
  expect(turno([...inicio, toque("mimo_representacao")])).toMatchObject({ resposta: FORMULARIO_REPRESENTANTE_AGENTE, estado: "pausada" });
  expect(turno([...inicio, toque("mimo_influencia")])).toMatchObject({ resposta: FORMULARIO_INFLUENCER_AGENTE, estado: "pausada" });
  expect(turno([...inicio, toque("mimo_fornecedor")])).toMatchObject({ resposta: RESPOSTA_FORNECEDOR_AGENTE, encaminhar: false });
  const consumo = turno([...inicio, toque("mimo_consumo")]);
  expect(consumo).toMatchObject({ estado: "agente", encaminhar: false });
  expect(consumo?.resposta).toContain("https://www.mimoessepode.com.br/");
});

it.each(["estou desempregada, quero começar um negócio", "Não tenho empresa", "Quero começar a revender", "Procuro trabalho"])(
  "quem não vende nada hoje recebe site e formulário: %s", (texto) => {
    const r = turno([...inicio, u(texto)]);
    expect(r).toMatchObject({ estado: "agente", encaminhar: false });
    expect(r?.resposta.startsWith(INICIO_SEM_NEGOCIO_AGENTE)).toBe(true);
    expect(r?.resposta).toContain("https://www.mimoessepode.com.br/");
    expect(r?.resposta).toContain(FORMULARIO_REPRESENTANTE_AGENTE);
  });

it("revenda com negócio pergunta só o que falta (o ramo veio do menu)", () => {
  const m = [...inicio, toque("mimo_perfil_emporio")];
  expect(turno(m)?.resposta).toBe(PERGUNTA_NOME_AGENTE);
  m.push(a(PERGUNTA_NOME_AGENTE), u("Ana"));
  const estado = turno(m)!.resposta;
  expect(estado).toBe("Em qual estado você pretende revender?");
  m.push(a(estado), u("SP"));
  expect(turno(m)?.resposta).toContain("pedido mínimo");
});

it("revenda ou negócio que também fala em representante segue como revenda", () => {
  const m = [...inicio, toque("mimo_perfil_emporio"), a(PERGUNTA_NOME_AGENTE), u("Eva"), a("Em qual estado você pretende revender?"),
    u("Quero ser representante também")];
  expect(representacaoAgente(m, {})).toBeNull();
  expect(turno(m)?.resposta ?? "").not.toContain(FORMULARIO_REPRESENTANTE_AGENTE);
  // Os dois toques juntos (revenda + Representante) valem como revenda, sem pedir escolha única.
  expect(escolhasDuplasAgente([...inicio, toque("mimo_perfil_mercado"), toque("mimo_representacao")], {})).toBeNull();
});

it("mensagens seguidas não recebem a mesma pergunta duas vezes", () => {
  const m = [...inicio, u("Oi, tudo bem?")];
  const r = turno(m);
  expect(repeticaoImediataAgente(m, r)).toBe(true);
  const nome = [...inicio, toque("mimo_perfil_mercado"), a(PERGUNTA_NOME_AGENTE), u("Bom dia")];
  const pergunta = { resposta: PERGUNTA_NOME_AGENTE, dados: {}, estado: "agente" as const, encaminhar: false, motivo: "", resumo: "" };
  expect(repeticaoImediataAgente(nome, pergunta)).toBe(true);
  // Uma pergunta de verdade do lead ainda recebe resposta.
  expect(repeticaoImediataAgente([...nome.slice(0, -1), u("Qual o pedido mínimo?")], pergunta)).toBe(false);
});
