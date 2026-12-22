import { describe, expect, it } from "vitest";
import { configAgenteSchema, INICIO_SEM_NEGOCIO_AGENTE, semNegocioAgente, type DadosAgente, type MensagemAgente } from "./mimo-agente";
import { ABERTURA_AGENTE, PERGUNTA_NOME_AGENTE, PERGUNTA_RAMO_AGENTE, PERGUNTA_UF_REVENDA_AGENTE } from "./mimo-agente-opcoes";
import { dadosParaAvisoQuente, detectarLeadQuente, type MensagemObservada } from "./mimo-agente-quentes";

// Review of 22/12/2026: whoever the agent dismissed, or never told what they do, does not reach the sales group.
const u = (content: string): MensagemAgente => ({ role: "user", content });
const a = (content: string): MensagemAgente => ({ role: "assistant", content });
const c = configAgenteSchema.parse({});
const observar = (mensagens: MensagemAgente[]): MensagemObservada[] =>
  mensagens.map((m, i) => ({ id: `${i}`, direcao: m.role === "user" ? "recebida" : "enviada", texto: m.content }));
const dados: DadosAgente = { nome: { valor: "Ana", evidencia: "Ana" }, cidade_uf: { valor: "BA", evidencia: "Bahia" } };
const ANUNCIO = "Olá! Quero ser distribuidor MiMo no Nordeste, Centro-Oeste e Norte.";
const ateORamo = (abertura: string, perfil: string) => [u(abertura), a(ABERTURA_AGENTE), u(perfil), a(PERGUNTA_NOME_AGENTE),
  u("Ana"), a(PERGUNTA_UF_REVENDA_AGENTE), u("Bahia"), a(PERGUNTA_RAMO_AGENTE)];
/** What reaches the sales group: the data of the notice, or null when nothing goes out. */
const aviso = (mensagens: MensagemAgente[]) => {
  const sinal = detectarLeadQuente(observar(mensagens));
  return sinal.quente ? dadosParaAvisoQuente(sinal, dados) : null;
};

describe("saída 'sem negócio hoje' nunca vira lead quente", () => {
  const casos = ["Oi", ANUNCIO].flatMap((abertura) => ["Tenho outro negócio e quero revender", "Quero distribuir"].flatMap((perfil) =>
    ["Estou começando agora, não tenho loja", "Não tenho empresa, quero começar a revender em casa",
      "Quero começar a vender em casa", "Estou desempregada"].map((fala) => ({ abertura, perfil, fala }))));
  it.each(casos)("$abertura / $perfil / $fala", ({ abertura, perfil, fala }) => {
    const conversa = [...ateORamo(abertura, perfil), u(fala)];
    const saida = semNegocioAgente(c, conversa, dados)!;
    expect(saida.resposta.startsWith(INICIO_SEM_NEGOCIO_AGENTE)).toBe(true);
    const dispensado = [...conversa, a(saida.resposta)];
    expect(detectarLeadQuente(observar(dispensado)).quente).toBe(false);
    expect(detectarLeadQuente(observar([...dispensado, u("Ok, obrigada")])).quente).toBe(false);
    // Insisting without a business has no branch to show; coming back with one is a hot lead again.
    expect(aviso([...dispensado, u("Mas eu quero começar a revender")])).toBeNull();
    expect(aviso([...dispensado, u("Abri minha loja de roupas e quero revender")])?.estabelecimento?.valor)
      .toBe("Abri minha loja de roupas e quero revender");
  });
});

describe("querer ser distribuidor não é o ramo de atuação", () => {
  it.each([ANUNCIO, "Olá! Quero ser distribuidor MiMo no Sul.", "Olá! Quero ser distribuidor MiMo no Sudeste."])(
    "quem some na pergunta do ramo não vai ao grupo: %s", (abertura) => {
      const conversa = ateORamo(abertura, "Quero distribuir");
      expect(detectarLeadQuente(observar(conversa)).quente).toBe(true);
      expect(aviso(conversa)).toBeNull();
    });
  it.each(["Quero ser distribuidor, tenho uma loja de roupas", "Quero distribuir no meu mercado", "Tenho uma distribuidora de alimentos e quero revender"])(
    "com o ramo no texto continua indo: %s", (texto) => {
      expect(aviso([u(texto), a("Qual é o seu estado?"), u("Bahia")])?.estabelecimento?.valor).toBe(texto);
    });
});
