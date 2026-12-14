import { describe, expect, it } from "vitest";
import {
  eventoLigacaoMimo,
  ligacaoDeSaidaMimo,
  telefoneLigadorMimo,
} from "./mimo-ligacao-aviso.server";

describe("aviso de ligação MiMo", () => {
  it("reconhece evento de chamada e ignora mensagens", () => {
    expect(eventoLigacaoMimo("calls")).toBe(true);
    expect(eventoLigacaoMimo("call")).toBe(true);
    expect(eventoLigacaoMimo("call.offer")).toBe(true);
    expect(eventoLigacaoMimo("messages")).toBe(false);
    expect(eventoLigacaoMimo(undefined)).toBe(false);
  });

  it("pega o número do ligador em formatos diferentes", () => {
    expect(telefoneLigadorMimo({ call: { from: "5587981483005@s.whatsapp.net" } })).toBe("5587981483005");
    expect(telefoneLigadorMimo({ data: { chatid: "5587981483005@s.whatsapp.net" } })).toBe("5587981483005");
    expect(telefoneLigadorMimo({ from: "+55 87 98148-3005" })).toBe("5587981483005");
    expect(telefoneLigadorMimo({ from: "abc" })).toBeNull();
  });

  it("não trata ligação feita pela equipe como recebida", () => {
    expect(ligacaoDeSaidaMimo({ call: { fromMe: true } })).toBe(true);
    expect(ligacaoDeSaidaMimo({ fromMe: "true" })).toBe(true);
    expect(ligacaoDeSaidaMimo({ call: { fromMe: false } })).toBe(false);
  });
});
