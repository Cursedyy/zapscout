import { describe, expect, it } from "vitest";
import {
  detalheClienteTira,
  filtrarClientesTira,
  filtroOrCliente,
  rotuloClienteTira,
  telefoneExibidoTira,
  tokensBuscaCliente,
  type ClienteTira,
} from "./mimo-tira-clientes";

const c = (p: Partial<ClienteTira> & { id: string }): ClienteTira => ({
  nome_empresa: "",
  nome_contato: "",
  telefone: "",
  responsavel_id: null,
  ...p,
});

const BASE = [
  c({ id: "1", nome_empresa: "5524999723063", nome_contato: "Marcos", telefone: "5524999723063", telefone_normalizado: "5524999723063", estado: "RJ", ramo: "Logística" }),
  c({ id: "2", nome_empresa: "Empório São João", nome_contato: "Ana Paula", telefone: "(11) 98888-7777", telefone_normalizado: "5511988887777", estado: "SP", ramo: "Empório" }),
  c({ id: "3", nome_empresa: "🤍🤍", nome_contato: "Raiane", telefone: "5511977776666", estado: "SP", ramo: "casa" }),
  c({ id: "4", nome_empresa: "Mercado Paulista", nome_contato: "", telefone: "", estado: "PR", ramo: "Mercado" }),
];

describe("busca de cliente no Tira-pedido", () => {
  it("separa as palavras, sem acento nem pontuação", () => {
    expect(tokensBuscaCliente("  Empório  São João ")).toEqual(["emporio", "sao", "joao"]);
    expect(tokensBuscaCliente("(24) 99972-3063")).toEqual(["24", "999723063"]);
    expect(tokensBuscaCliente("a%b_c,(d)")).toEqual(["abcd"]);
    expect(tokensBuscaCliente("   ")).toEqual([]);
  });

  it("monta o filtro do banco tolerando acentos, só com caracteres seguros", () => {
    expect(filtroOrCliente("logistica")).toBe(
      "nome_empresa.ilike.*l_g_st___*,nome_contato.ilike.*l_g_st___*,ramo.ilike.*l_g_st___*,estado.ilike.*l_g_st___*,telefone.ilike.*l_g_st___*",
    );
    expect(filtroOrCliente("999723063")).toBe(
      "telefone_normalizado.ilike.*999723063*,telefone.ilike.*999723063*,nome_empresa.ilike.*999723063*",
    );
  });

  it("acha pelo ramo sem acento, pelo contato, pelo telefone e pelo estado", () => {
    expect(filtrarClientesTira(BASE, "logistica").map((x) => x.id)).toEqual(["1"]);
    expect(filtrarClientesTira(BASE, "ana").map((x) => x.id)).toEqual(["2"]);
    expect(filtrarClientesTira(BASE, "raiane").map((x) => x.id)).toEqual(["3"]);
    expect(filtrarClientesTira(BASE, "(24) 99972-3063").map((x) => x.id)).toEqual(["1"]);
    expect(filtrarClientesTira(BASE, "98888 7777").map((x) => x.id)).toEqual(["2"]);
    expect(filtrarClientesTira(BASE, "emporio sp").map((x) => x.id)).toEqual(["2"]);
    expect(filtrarClientesTira(BASE, "sp").map((x) => x.id)).toEqual(["2", "3"]);
    expect(filtrarClientesTira(BASE, "nada disso")).toEqual([]);
    expect(filtrarClientesTira(BASE, "")).toBe(BASE);
  });

  it("põe primeiro quem começa pelo que foi digitado e não repete o mesmo lead", () => {
    // "pau": Mercado Paulista só contém; Ana Paula também só contém; "Paulo" começa.
    const lista = [...BASE, c({ id: "5", nome_empresa: "Paulo Doces" }), c({ id: "5", nome_empresa: "Paulo Doces" })];
    expect(filtrarClientesTira(lista, "pau").map((x) => x.id)).toEqual(["5", "2", "4"]);
  });

  it("mostra o contato quando a empresa é só número ou emoji", () => {
    expect(rotuloClienteTira(BASE[0])).toBe("Marcos");
    expect(rotuloClienteTira(BASE[2])).toBe("Raiane");
    expect(rotuloClienteTira(BASE[1])).toBe("Empório São João");
    expect(rotuloClienteTira(c({ id: "x", nome_empresa: "5511900000000" }))).toBe("5511900000000");
    expect(rotuloClienteTira(c({ id: "x" }))).toBe("Sem nome");
  });

  it("detalha contato, telefone, estado e ramo sem repetir o nome", () => {
    expect(detalheClienteTira(BASE[0])).toBe("(24) 99972-3063 · RJ · Logística");
    expect(detalheClienteTira(BASE[1])).toBe("Ana Paula · (11) 98888-7777 · SP · Empório");
    expect(detalheClienteTira(BASE[3])).toBe("PR · Mercado");
    expect(detalheClienteTira(c({ id: "x", nome_empresa: "Loja", nome_contato: "loja" }))).toBe("");
  });

  it("formata telefone com ou sem 55", () => {
    expect(telefoneExibidoTira("5524999723063")).toBe("(24) 99972-3063");
    expect(telefoneExibidoTira("1133334444")).toBe("(11) 3333-4444");
    expect(telefoneExibidoTira("123")).toBe("123");
  });
});
