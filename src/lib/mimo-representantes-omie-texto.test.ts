import { describe, expect, it } from "vitest";
import { textoOmie } from "./mimo-omie-texto";
import { normalizarNotasOmie } from "./mimo-representantes-omie";
import { PERIODO_OMIE, notaSintetica } from "./mimo-representantes-omie.fixtures";
import { normalizarNotasRelatorios } from "./mimo-relatorios-omie";

describe("textoOmie", () => {
  it("converte as entidades HTML que o Omie devolve nos nomes", () => {
    expect(textoOmie("GIASSI &amp; CIA LTDA")).toBe("GIASSI & CIA LTDA");
    expect(textoOmie("D&#39;AVILA &quot;ME&quot; &lt;1&gt;")).toBe("D'AVILA \"ME\" <1>");
    expect(textoOmie("A&#x26;B&nbsp;C")).toBe("A&B C");
  });
  it("decodifica uma vez só e mantém o que não é entidade", () => {
    expect(textoOmie("A &amp;lt; B")).toBe("A &lt; B");
    expect(textoOmie("P&D Alimentos & Cia")).toBe("P&D Alimentos & Cia");
    expect(textoOmie("&foo; &#0; &#xD800;")).toBe("&foo; &#0; &#xD800;");
  });
});

describe("nomes de clientes nas notas do Omie", () => {
  const nota = { ...notaSintetica({ id: 1, cliente: 7, valor: 100, doc: "11222333000181" }) };
  nota.nfDestInt = { ...nota.nfDestInt, cRazao: "GIASSI &amp; CIA LTDA" };

  it("faturamento por representante mostra o & correto", () => {
    const { notas } = normalizarNotasOmie([nota], PERIODO_OMIE);
    expect(notas[0]?.razao).toBe("GIASSI & CIA LTDA");
  });

  it("relatórios do Omie mostram o & correto", () => {
    const comTotais = { ...nota, total: { ICMSTot: { ...nota.total.ICMSTot, vFrete: 0, vDesc: 0 } } };
    const r = normalizarNotasRelatorios([comTotais], { inicio: PERIODO_OMIE.de, fim: PERIODO_OMIE.ate });
    expect(r.notas[0]?.cliente).toBe("GIASSI & CIA LTDA");
  });
});
