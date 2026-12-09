import { expect, it } from "vitest";
import {
  configInicialAgente as base, encaminharNoLimiteAgente, finalizarResultadoAgente, ofertaVarejoAgente,
  problemaSiteVarejoAgente, respostaDeterministicaAgente, RETORNO_VAREJO_AGENTE, ultimaRespostaPermitidaAgente,
  type ResultadoAgente,
} from "./mimo-agente";
import { PERGUNTA_MINIMO_REDUZIDO_AGENTE } from "./mimo-agente-opcoes";

// Real conversation (Dec/2026), with synthetic data: the lead refused the minimum, got the retail offer,
// said the site did not open, and every later message got the same reminder or a loose question until the
// 16-message limit silenced the agent.
const config = {
  ...base, campos: ["cidade_uf", "revenda", "estabelecimento"] as typeof base.campos,
  varejo: { url: "https://loja.exemplo.com.br/", cupom: "CUPOMTESTE", revisado: true, cupomAutoaplicado: false },
  maxMensagens: 16,
};
const a = (content: string) => ({ role: "assistant" as const, content });
const u = (content: string) => ({ role: "user" as const, content });
const oferta = ofertaVarejoAgente(config, true)!;
const ateOferta = [
  u("Olá! Quero revender as barrinhas MiMo."), a("Como você se chama?"),
  u("Meu nome é Ana"), a("Nosso pedido mínimo para revender é de R$ 1.500,00. Você concorda com esse valor?"),
  u("Não concordo"), a(PERGUNTA_MINIMO_REDUZIDO_AGENTE),
  u("Não concordo"), a(oferta),
];
const rascunho = { resposta: "Você tem interesse em revender os produtos da MiMo?", dados: {}, encaminhar: false, motivo: "" };

it("a recusa do mínimo ainda recebe a oferta do site", () => {
  expect(oferta).toContain("CUPOMTESTE");
  expect(respostaDeterministicaAgente(config, ateOferta.slice(0, 7), {})?.resposta).toBe(oferta);
});

it.each(["Site indisponível", "Link não abri", "O site não abre", "Não consegui entrar", "Deu erro no cupom", "não tá funcionando"])(
  "'%s' depois da oferta vai para a equipe em vez de repetir o link",
  (texto) => {
    const conversa = [...ateOferta, u(texto)];
    for (const r of [respostaDeterministicaAgente(config, conversa, {})!,
      finalizarResultadoAgente(config, conversa, {}, rascunho, new Date(), false, true)]) {
      expect(r.estado).toBe("humano");
      expect(r.encaminhar).toBe(true);
      expect(r.motivo).toBe("consumo_proprio");
      expect(r.resposta).toContain("equipe da MiMo");
      expect(r.resposta).not.toContain("nome");
    }
  },
);

it("o lembrete do link vai uma vez; a mensagem seguinte vai para a equipe", () => {
  const lembrete = [...ateOferta, u("Pode conversar")];
  expect(respostaDeterministicaAgente(config, lembrete, {})?.resposta).toBe(RETORNO_VAREJO_AGENTE);
  for (const texto of ["Tentei abrir", "Outro assunto", "Pará", "Quantidade do produto."]) {
    const r = respostaDeterministicaAgente(config, [...lembrete, a(RETORNO_VAREJO_AGENTE), u(texto)], {})!;
    expect(r.estado).toBe("humano");
    expect(r.encaminhar).toBe(true);
    expect(r.resposta).not.toBe(RETORNO_VAREJO_AGENTE);
  }
});

it("frases comuns não contam como problema no site", () => {
  for (const texto of ["Sou de Curitiba/PR, sou professora", "Ok, obrigada", "Vou olhar o site", "Não concordo", "Padaria"])
    expect(problemaSiteVarejoAgente(texto)).toBe(false);
});

it("a última resposta antes do limite de mensagens avisa o encaminhamento", () => {
  const conversa = Array.from({ length: 15 }, (_, i) => [u(`mensagem ${i}`), a(`resposta ${i}`)]).flat();
  const r: ResultadoAgente = { resposta: "Qual é o seu ramo de atuação?", dados: {}, estado: "agente", encaminhar: false, motivo: "", resumo: "" };
  expect(ultimaRespostaPermitidaAgente(config, conversa.slice(0, 27))).toBe(false);
  expect(encaminharNoLimiteAgente(config, conversa.slice(0, 27), r)).toBe(r);
  const ultima = [...conversa, u("Quero mais informações")];
  expect(ultimaRespostaPermitidaAgente(config, ultima)).toBe(true);
  expect(encaminharNoLimiteAgente(config, ultima, r)).toMatchObject({
    estado: "humano", encaminhar: true, motivo: "limite_de_uso",
    resposta: expect.stringContaining("Vou encaminhar sua conversa à equipe da MiMo"),
  });
  const humano = { ...r, estado: "humano" as const, encaminhar: true, motivo: "suporte" };
  expect(encaminharNoLimiteAgente(config, ultima, humano)).toBe(humano);
});
