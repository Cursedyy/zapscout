import { expect, it } from "vitest";
import {
  configInicialAgente, ofertaDeTerceirosAgente, ofertaDeTerceirosOrientadaAgente,
  respostaDeterministicaAgente, RESPOSTA_OFERTA_TERCEIROS_AGENTE,
} from "./mimo-agente";

const config = { ...configInicialAgente, tamanho: 350 };
const a = (content: string) => ({ role: "assistant" as const, content });
const u = (content: string) => ({ role: "user" as const, content });
const PROPAGANDA = [
  u("[imagem]"), u("[imagem]"), u("https://empresa-sintetica.example"),
  u("[anexo indisponivel]"), u("[anexo indisponivel]"),
];

it("propaganda de outra empresa na abertura não vira triagem nem encaminhamento (caso real)", () => {
  for (const temImagem of [false, true]) {
    const r = respostaDeterministicaAgente(config, PROPAGANDA, {}, false, true, temImagem);
    expect(r).toMatchObject({ resposta: RESPOSTA_OFERTA_TERCEIROS_AGENTE, estado: "agente", encaminhar: false, motivo: "" });
    expect(r?.resposta).not.toMatch(/nome|estado|ramo/);
  }
});

it("a resposta cabe no tamanho padrão e suspende os lembretes de revenda até o contato responder", () => {
  expect(RESPOSTA_OFERTA_TERCEIROS_AGENTE.length).toBeLessThanOrEqual(configInicialAgente.tamanho);
  const depois = [...PROPAGANDA, a(RESPOSTA_OFERTA_TERCEIROS_AGENTE)];
  expect(ofertaDeTerceirosOrientadaAgente(depois)).toBe(true);
  expect(ofertaDeTerceirosOrientadaAgente([...depois, u("Quero revender")])).toBe(false);
  expect(ofertaDeTerceirosOrientadaAgente(PROPAGANDA)).toBe(false);
});

it.each([
  ["interesse na MiMo junto com os arquivos", [...PROPAGANDA, u("Quero revender os produtos de vocês")]],
  ["pergunta do contato", [...PROPAGANDA, u("Vocês atendem Goiânia?")]],
  ["perfil social da própria loja", [u("[imagem]"), u("[imagem]"), u("https://instagram.com/loja.sintetica")]],
  ["link da própria MiMo", [u("[imagem]"), u("[imagem]"), u("https://mimoessepode.com.br/produto")]],
  ["um arquivo só com link", [u("[imagem]"), u("https://empresa-sintetica.example")]],
  ["arquivos sem link", [u("[imagem]"), u("[anexo indisponivel]"), u("[anexo indisponivel]")]],
  ["link sem arquivos", [u("https://empresa-sintetica.example")]],
  ["pedido de pessoa", [...PROPAGANDA, u("Quero falar com um atendente")]],
  ["conversa já iniciada", [u("Oi"), a("Como você se chama?"), ...PROPAGANDA]],
])("não trata como propaganda: %s", (_nome, conversa) => {
  expect(ofertaDeTerceirosAgente(conversa)).toBe(false);
});
