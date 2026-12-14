import { expect, it } from "vitest";
import { whatsappsParados, type WhatsappVendedor } from "./mimo-whatsapp-parado";

const numero: WhatsappVendedor = {
  nome: "Vendedor",
  final: "0000",
  conexao: "conectado",
  ultimaMensagem: "2026-12-11T15:00:00Z",
  confirmadoEm: "2026-11-23T15:00:00Z",
};
const situacao = (n: Partial<WhatsappVendedor>, hoje: string) =>
  whatsappsParados([{ ...numero, ...n }], hoje)[0]?.situacao;

it("avisa na hora quando a conexão caiu, mesmo com mensagem recente", () => {
  expect(situacao({ conexao: "desconectado" }, "2026-12-11")).toBe("caiu");
});
it("silêncio só conta dias úteis inteiros: fim de semana e hoje ficam de fora", () => {
  expect(situacao({}, "2026-12-14")).toBeUndefined();
  expect(situacao({}, "2026-12-15")).toBeUndefined();
  expect(situacao({}, "2026-12-16")).toBe("silencio");
});
it("sem nenhuma mensagem, conta desde a confirmação do número", () => {
  expect(situacao({ ultimaMensagem: null }, "2026-12-14")).toBe("silencio");
  expect(
    situacao({ ultimaMensagem: null, confirmadoEm: "2026-12-14T12:00:00Z" }, "2026-12-15"),
  ).toBeUndefined();
});
it("falha do provedor não vira queda, mas o silêncio continua valendo", () => {
  expect(situacao({ conexao: "indisponivel" }, "2026-12-14")).toBeUndefined();
  expect(
    situacao({ conexao: "indisponivel", ultimaMensagem: "2026-12-04T15:00:00Z" }, "2026-12-14"),
  ).toBe("silencio");
});
