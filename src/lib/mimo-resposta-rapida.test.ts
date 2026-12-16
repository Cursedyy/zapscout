import { expect, it } from "vitest";
import { TRANSICAO_PILOTO_B } from "./mimo-agente-opcoes";
import { modelosMensagemMimo, passosFeitosPilotoB, passosPilotoB, RESPOSTA_RAPIDA_MIMO, respostaRapidaMimo } from "./mimo-resposta-rapida";
it("personaliza com nome/empresa do contexto explícito sem inferir o negócio", () => {
  const a = respostaRapidaMimo({ nomeContato: "Érica Lima", nomeEmpresa: "Empório A" });
  const b = respostaRapidaMimo({ nomeContato: "Bruno Silva", nomeEmpresa: "Mercado B" });
  expect(a.texto).toBe(
    "Olá, Érica! Posso te ajudar com o catálogo, as opções de produtos e as condições para o primeiro pedido de Empório A.",
  );
  expect(b.texto).toContain("Olá, Bruno!");
  expect(b.texto).toContain("Mercado B");
  expect(b.texto).not.toContain("Érica");
  expect(b.texto).not.toContain("Empório A");
});
it("preserva o modelo e avisa quando faltam campos", () => {
  const r = respostaRapidaMimo({});
  expect(r.texto).toBe(`Olá! ${RESPOSTA_RAPIDA_MIMO}`);
  expect(r.aviso).toContain("saudação neutra");
  expect(r.aviso).toContain("Empresa não informada");
});
it("não usa empresa como nome de pessoa e normaliza controles sem inserir conteúdo externo", () => {
  const r = respostaRapidaMimo({ nomeContato: "123", nomeEmpresa: " Mercado\nB " });
  expect(r.texto).toMatch(/^Olá! /);
  expect(r.texto).toContain("Mercado B");
  expect(r.texto).not.toContain("\n");
  expect(respostaRapidaMimo({ nomeEmpresa: "x".repeat(201) }).texto).toBe(
    `Olá! ${RESPOSTA_RAPIDA_MIMO}`,
  );
});
it("modelos saudam pelo primeiro nome e ficam neutros sem nome válido", () => {
  const dia = new Date("2026-12-15T12:00:00Z");
  expect(modelosMensagemMimo("Érica Lima", dia).filter((m) => !m.id.startsWith("piloto")).every((m) => m.texto.startsWith("Oi, Érica!"))).toBe(true);
  expect(modelosMensagemMimo("123", dia).filter((m) => !m.id.startsWith("piloto")).every((m) => m.texto.startsWith("Oi! "))).toBe(true);
});
it("a condição por volume some depois de 29/12 no horário de São Paulo", () => {
  const ids = (data: string) => modelosMensagemMimo("Ana", new Date(data)).map((m) => m.id);
  expect(ids("2026-12-30T02:59:00Z")).toContain("loja");
  expect(ids("2026-12-30T03:00:00Z")).not.toContain("loja");
});
it("roteiro do piloto A×B: 6 passos com o nome, sem as alegações pendentes de validação, até 31/12", () => {
  const modelos = modelosMensagemMimo("Ricardo Souza", new Date("2026-12-16T12:00:00Z")).filter((m) => m.id.startsWith("piloto"));
  expect(modelos.map((m) => m.id)).toEqual(["piloto1", "piloto2", "piloto3", "piloto4", "piloto5", "piloto6"]);
  expect(modelos[0].texto).toContain("boa tarde, Ricardo!");
  const tudo = modelos.map((m) => m.texto).join(" ");
  expect(tudo).not.toMatch(/maior portf|50%|Top 100|vegano/i);
  expect(modelosMensagemMimo("123", new Date("2026-12-16T12:00:00Z"))[0].texto).toMatch(/^Bom dia\/boa tarde! /);
  expect(modelosMensagemMimo("Ana", new Date("2027-01-01T03:00:00Z")).some((m) => m.id.startsWith("piloto"))).toBe(false);
});

it("faixa do piloto B: conta os passos enviados depois da passagem, mesmo com o texto editado", () => {
  const agora = new Date("2026-12-16T15:00:00Z");
  const env = (texto: string, minuto: number, direcao = "enviada") =>
    ({ texto, direcao, contato_em: new Date(Date.parse("2026-12-16T14:00:00Z") + minuto * 60_000).toISOString() });
  const passos = passosPilotoB("Ana");
  const passagem = env(`Perfeito, Ana! Segue nosso catálogo. ${TRANSICAO_PILOTO_B}`, 0);
  expect(passos.map((p) => p.titulo)).toEqual(["Apresentação", "Diferenciais", "Inovação", "Oportunidades", "Proposta", "Pagamento"]);
  expect(passosFeitosPilotoB([env(passos[0].texto, 1)], agora)).toBeNull();
  expect(passosFeitosPilotoB([env(TRANSICAO_PILOTO_B, 0, "recebida")], agora)).toBeNull();
  expect(passosFeitosPilotoB([passagem], agora)).toBe(0);
  expect(passosFeitosPilotoB([env(passos[0].texto, -5), passagem], agora)).toBe(0);
  expect(passosFeitosPilotoB([env("Oi, tudo bem? Posso ajudar com o atendimento?", 1), passagem], agora)).toBe(0);
  // Cada passo reconhece só a si mesmo, sem confundir com outro.
  passos.forEach((p, i) => expect(passosFeitosPilotoB([env(p.texto, 2), passagem], agora)).toBe(i + 1));
  expect(passosFeitosPilotoB([env("Boa tarde, Ana! Sou o Matheus, consultor de vendas da MiMo. Vou acompanhar o teu atendimento. Já trabalham com alimentação infantil?", 3), passagem], agora)).toBe(1);
  expect(passosFeitosPilotoB([passagem], new Date("2027-01-01T03:00:00Z"))).toBeNull();
});
