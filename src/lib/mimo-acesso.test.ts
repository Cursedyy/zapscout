import { describe, expect, it } from "vitest";
import { PAGINAS_POR_PAPEL, podeAbrirPagina, resolverAcessoMimo, rotuloCargo, veFinanceiroOmie, vePainelGeral } from "./mimo-acesso";

const mimo = { id: "1", nome: "MiMo", ativa: true };

describe("acesso MiMo", () => {
  it("vendedor acessa representantes e não acessa o agente de atendimento", () => {
    expect(podeAbrirPagina("vendedor", "/mimo/representantes")).toBe(true);
    expect(podeAbrirPagina("vendedor", "/mimo/agente")).toBe(false);
    expect(podeAbrirPagina("vendedor", "/mimo/influenciadores")).toBe(false);
    for (const papel of ["administrador", "gestor"] as const) {
      expect(podeAbrirPagina(papel, "/mimo/representantes")).toBe(true);
      expect(podeAbrirPagina(papel, "/mimo/agente")).toBe(true);
    }
  });
  it("consolida retorno no dashboard e não expõe a rota redundante", () => {
    for (const papel of ["administrador", "gestor", "vendedor", "marketing", "administrativo"] as const)
      expect(podeAbrirPagina(papel, "/mimo/retorno-campanhas")).toBe(false);
  });
  it.each(["administrador", "gestor", "vendedor"])("libera papel %s ativo", (papel) => {
    expect(resolverAcessoMimo(mimo, { papel, ativo: true }, "Ana")).toEqual({
      autorizado: true,
      empresa: "MiMo",
      nome: "Ana",
      papel,
      cargo: { administrador: "Administrador", gestor: "Gestor", vendedor: "Vendedor" }[papel],
    });
  });

  it("Líder de marketing (gestor com rótulo) tem todas as páginas do Gestor", () => {
    const acesso = resolverAcessoMimo(mimo, { papel: "gestor", ativo: true, cargo_rotulo: "lider_marketing" }, "Ana");
    expect(acesso).toEqual({ autorizado: true, empresa: "MiMo", nome: "Ana", papel: "gestor", cargo: "Líder de marketing" });
    if (!acesso.autorizado) throw Error("esperava acesso");
    for (const pagina of PAGINAS_POR_PAPEL.gestor) expect(podeAbrirPagina(acesso.papel, pagina)).toBe(true);
  });

  it("rótulo de Líder só vale junto com o papel gestor", () => {
    expect(rotuloCargo("gestor", null)).toBe("Gestor");
    expect(rotuloCargo("marketing", "lider_marketing")).toBe("Marketing");
  });

  it("nega usuário sem vínculo", () => {
    expect(resolverAcessoMimo(mimo, null, "Ana")).toEqual({ autorizado: false });
  });

  it("nega vínculo inativo", () => {
    expect(resolverAcessoMimo(mimo, { papel: "gestor", ativo: false }, "Ana")).toEqual({ autorizado: false });
  });

  it("nega empresa inativa", () => {
    expect(resolverAcessoMimo({ ...mimo, ativa: false }, { papel: "gestor", ativo: true }, "Ana")).toEqual({
      autorizado: false,
    });
  });
  it("autoriza rastreamento para operação e mantém marketing sem acesso", () => {
    for (const papel of ["administrador", "gestor", "vendedor", "administrativo"] as const) {
      expect(podeAbrirPagina(papel, "/mimo/rastreamento")).toBe(true);
    }
    expect(podeAbrirPagina("marketing", "/mimo/rastreamento")).toBe(false);
  });
  it("vendedor não recebe o menu de relatórios gerais, que o servidor nega", () => {
    expect(podeAbrirPagina("vendedor", "/mimo/relatorios")).toBe(false);
    expect(vePainelGeral("vendedor")).toBe(false);
  });
  it("administrativo consulta inadimplência e relatórios Omie; custos e CFOP seguem com a gestão", () => {
    for (const pagina of ["/mimo/inadimplencia", "/mimo/relatorios-omie"]) {
      expect(podeAbrirPagina("administrativo", pagina)).toBe(true);
      for (const papel of ["vendedor", "marketing", "lider_marketing"] as const)
        expect(podeAbrirPagina(papel, pagina)).toBe(false);
    }
    for (const pagina of ["/mimo/omie", "/mimo/arvore-comercial", "/mimo/produtos", "/mimo/representantes-comerciais"])
      expect(podeAbrirPagina("administrativo", pagina)).toBe(false);
    expect(veFinanceiroOmie("administrativo")).toBe(true);
    expect(veFinanceiroOmie("vendedor")).toBe(false);
  });
  it("marketing e líder de marketing abrem exatamente as mesmas páginas", () => {
    expect([...PAGINAS_POR_PAPEL.marketing].sort()).toEqual([...PAGINAS_POR_PAPEL.lider_marketing].sort());
  });
});
