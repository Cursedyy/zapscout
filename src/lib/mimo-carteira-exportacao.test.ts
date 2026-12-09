import { describe, expect, it } from "vitest";
import {
  classificarNumero,
  csvBaseCarteira,
  montarLinhasExportacao,
  type ContatoExportado,
  type UnidadeExportada,
  type VinculoExportado,
} from "./mimo-carteira-exportacao";

const unidade = (id: string, nome = `Loja ${id}`): UnidadeExportada => ({
  id,
  nome,
  rede: "Fitland",
  grupo: "",
  cnpj: "",
  cidade: "Pelotas",
  uf: "RS",
  canal: "",
  classe: "A",
  situacao: "Não abordado",
});

describe("classificarNumero", () => {
  it("should_classify_mobile_when_nine_follows_area_code", () => {
    expect(classificarNumero("(53) 99999-0000")).toBe("celular");
  });

  it("should_classify_landline_when_ten_digits", () => {
    expect(classificarNumero("5333334444")).toBe("fixo");
  });

  it("should_strip_country_code_before_classifying", () => {
    expect(classificarNumero("+55 53 99999-0000")).toBe("celular");
  });

  it("should_return_no_number_when_empty", () => {
    expect(classificarNumero("")).toBe("sem número");
  });

  it("should_return_invalid_when_length_is_wrong", () => {
    expect(classificarNumero("123")).toBe("inválido");
  });
});

describe("montarLinhasExportacao", () => {
  it("should_emit_one_row_per_unit_without_contacts", () => {
    const linhas = montarLinhasExportacao([unidade("u1")], [], []);
    expect(linhas).toHaveLength(1);
    expect(linhas[0][linhas[0].length - 1]).toBe("sem número");
  });

  it("should_emit_one_row_per_contact_link", () => {
    const contatos: ContatoExportado[] = [
      { id: "c1", nome: "Ana", telefone: "", whatsapp: "53999990000", email: "" },
      { id: "c2", nome: "Bruno", telefone: "5333334444", whatsapp: "", email: "" },
    ];
    const vinculos: VinculoExportado[] = [
      { unidade_id: "u1", contato_id: "c1", papel: "Proprietário" },
      { unidade_id: "u1", contato_id: "c2", papel: "Comprador" },
    ];
    const linhas = montarLinhasExportacao([unidade("u1")], contatos, vinculos);
    expect(linhas).toHaveLength(2);
    expect(linhas[0][14]).toBe("celular");
    expect(linhas[1][14]).toBe("fixo");
  });
});

describe("csvBaseCarteira", () => {
  it("should_neutralize_formula_cells_in_export", () => {
    const csv = csvBaseCarteira([
      ['=HYPERLINK("x")', "", "Loja", "", "", "", "", "", "", "", "", "", "", "", ""],
    ]);
    expect(csv).toContain("'=HYPERLINK");
  });

  it("should_write_bom_and_semicolon_header", () => {
    const csv = csvBaseCarteira([]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("Rede;Grupo;Unidade");
  });
});
