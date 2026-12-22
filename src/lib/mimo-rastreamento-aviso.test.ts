import { describe, expect, it } from "vitest";
import {
  canalAviso,
  chavesAviso,
  decidirAviso,
  linkRastreio,
  textoAvisoCliente,
} from "./mimo-rastreamento-aviso";

const base = { numero: 42, cliente: "Empório Sintético" };

describe("texto do aviso", () => {
  it("faturado traz NF quando houver e o prazo de saída", () => {
    expect(textoAvisoCliente({ ...base, status: "faturado", nf: "1234" })).toBe(
      [
        "Olá, Empório Sintético! Aqui é da MiMo.",
        "Seu pedido nº 42 foi faturado (NF 1234).",
        "Ele sai para entrega em até 3 dias úteis. Assim que for despachado, mandamos aqui o código de rastreio.",
      ].join("\n"),
    );
    expect(textoAvisoCliente({ ...base, status: "faturado", nf: " " })).toContain(
      "Seu pedido nº 42 foi faturado.\n",
    );
  });

  it("enviado traz código, link, previsão e transportadora", () => {
    expect(
      textoAvisoCliente({
        ...base,
        status: "enviado",
        transportadora: "Correios",
        prazo: "Até 7 dias úteis",
        codigos: ["AB123456789BR"],
        atendimento: "5511988887777",
      }),
    ).toBe(
      [
        "Olá, Empório Sintético! Aqui é da MiMo.",
        "Seu pedido nº 42 foi enviado pela transportadora Correios.",
        "Código de rastreio: AB123456789BR",
        "Acompanhe: https://rastreamento.correios.com.br/app/index.php?objetos=AB123456789BR",
        "Previsão de entrega: até 7 dias úteis após o envio.",
        "Qualquer dúvida, é só responder esta mensagem.",
      ].join("\n"),
    );
  });

  it("vários códigos: link só para os que têm rastreio público", () => {
    const texto = textoAvisoCliente({
      ...base,
      status: "enviado",
      codigos: ["AB123456789BR", "JAD-9"],
    });
    expect(texto).toContain(
      "Códigos de rastreio:\nAB123456789BR: https://rastreamento.correios.com.br/app/index.php?objetos=AB123456789BR\nJAD-9\n",
    );
  });

  it("sem código: avisa mesmo assim com o telefone do atendimento", () => {
    const texto = textoAvisoCliente({
      ...base,
      status: "enviado",
      prazo: "Prazo a confirmar",
      atendimento: "5511988887777",
    });
    expect(texto).toContain(
      "O código de rastreio ainda não está disponível. Para acompanhar a entrega, fale com o nosso atendimento: (11) 98888-7777.",
    );
    expect(texto).not.toContain("Previsão");
    expect(textoAvisoCliente({ ...base, status: "enviado" })).toContain(
      "fale com o nosso atendimento por este WhatsApp.",
    );
  });

  it("sem nome do cliente e com muitos códigos fica no limite da fila", () => {
    const codigos = Array.from({ length: 100 }, (_, i) => `XX${String(i).padStart(9, "0")}BR`);
    const texto = textoAvisoCliente({ numero: 1, cliente: " ", status: "enviado", codigos });
    expect(texto.startsWith("Olá! Aqui é da MiMo.")).toBe(true);
    expect(texto.length).toBeLessThanOrEqual(2000);
    expect(linkRastreio("JAD-9")).toBeNull();
  });
});

describe("canal do aviso", () => {
  it("conversa do lead pela fila quando há telefone e linha própria", () => {
    expect(canalAviso("5511999990000", "", true)).toEqual({ tipo: "conversa" });
  });
  it("sem linha própria: WhatsApp manual no telefone do lead", () => {
    expect(canalAviso("5511999990000", "(21) 3333-4444", false)).toEqual({
      tipo: "telefone",
      telefone: "5511999990000",
    });
  });
  it("lead sem telefone: usa o telefone de faturamento do pedido", () => {
    expect(canalAviso(null, "(21) 3333-4444", true)).toEqual({
      tipo: "telefone",
      telefone: "552133334444",
    });
  });
  it("nenhum telefone válido", () => {
    expect(canalAviso("", "123", true)).toEqual({ tipo: "nenhum" });
  });
});

describe("controle contra envio duplicado", () => {
  it("lead sem nome não é cumprimentado pelo telefone; códigos além de 10 são avisados", () => {
    expect(textoAvisoCliente({ numero: 1, cliente: "5511999990000", status: "faturado" })).toMatch(/^Olá! Aqui é da MiMo\./);
    const codigos = Array.from({ length: 12 }, (_, i) => `COD${i}`);
    expect(textoAvisoCliente({ numero: 1, cliente: "Ana", status: "enviado", codigos })).toContain("E mais 2 código(s)");
  });
  it("chaves fixas por pedido e status, no formato UUID", async () => {
    const a = await chavesAviso("p1", "faturado");
    expect(a).toEqual(await chavesAviso("p1", "faturado"));
    expect(a).toHaveLength(3);
    expect(new Set(a).size).toBe(3);
    for (const c of a)
      expect(c).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const outras = [
      ...(await chavesAviso("p1", "enviado")),
      ...(await chavesAviso("p2", "faturado")),
    ];
    expect(outras.some((c) => a.includes(c))).toBe(false);
  });

  const chaves = ["k0", "k1", "k2"];
  const agora = Date.parse("2026-12-21T12:00:00Z");
  const linha = (solicitacao: string, estado: string, reservada_em: string | null = null) => ({
    solicitacao,
    estado,
    reservada_em,
  });

  it("primeiro aviso usa a primeira chave", () => {
    expect(decidirAviso(chaves, [], agora)).toEqual({ situacao: "enviar", chave: "k0" });
  });
  it("já enviado ou incerto nunca reenvia", () => {
    expect(decidirAviso(chaves, [linha("k0", "falha"), linha("k1", "enviada")], agora)).toEqual({
      situacao: "enviado",
    });
    expect(decidirAviso(chaves, [linha("k0", "incerta")], agora).situacao).toBe("incerto");
    expect(decidirAviso(chaves, [linha("k0", "enviando")], agora).situacao).toBe("incerto");
  });
  it("reserva recente segura; reserva vencida ou falha libera a próxima chave", () => {
    expect(
      decidirAviso(chaves, [linha("k0", "reservada", "2026-12-21T11:59:00Z")], agora).situacao,
    ).toBe("em_andamento");
    expect(
      decidirAviso(
        chaves,
        [linha("k0", "reservada", "2026-12-21T11:50:00Z"), linha("k1", "cancelada")],
        agora,
      ),
    ).toEqual({ situacao: "enviar", chave: "k2" });
  });
  it("esgota depois de três falhas e ignora outras solicitações", () => {
    expect(
      decidirAviso(
        chaves,
        [linha("k0", "falha"), linha("k1", "falha"), linha("k2", "falha")],
        agora,
      ),
    ).toEqual({ situacao: "esgotado" });
    expect(decidirAviso(chaves, [linha("x", "enviada")], agora)).toEqual({
      situacao: "enviar",
      chave: "k0",
    });
  });
});
