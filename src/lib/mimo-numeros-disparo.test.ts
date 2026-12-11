import { describe, expect, it } from "vitest";
import {
  numerosDisparo,
  proximoEspacoDisparo,
  type InstanciaPainel,
  type VinculoPainel,
} from "./mimo-numeros-disparo";

const inst = (id: string, tipo: string, status = "disconnected"): InstanciaPainel => ({
  id,
  nome: tipo,
  tipo,
  status,
});
const vinc = (
  id: string,
  instancia_id: string | null,
  finalidade: string | null,
  ativo = true,
  confirmado_em = "2026-12-01T00:00:00Z",
): VinculoPainel => ({
  id,
  instancia_id,
  numero_comercial: "5553900000000",
  finalidade,
  ativo,
  confirmado_em,
});

describe("proximoEspacoDisparo", () => {
  it("usa um espaço já criado e sem número ativo", () => {
    expect(
      proximoEspacoDisparo(
        [inst("a", "comercial_1"), inst("c", "comercial_3", "criacao_incerta")],
        [],
      ),
    ).toEqual({
      tipo: "usar",
      id: "a",
      espaco: "comercial_1",
    });
  });

  it("cria o próximo espaço quando os existentes estão ocupados ou travados", () => {
    const r = proximoEspacoDisparo(
      [inst("a", "comercial_1"), inst("c", "comercial_3", "criacao_incerta")],
      [vinc("v", "a", "entrada")],
    );
    expect(r).toEqual({ tipo: "criar", espaco: "comercial_2" });
  });

  it("reaproveita espaço cujo vínculo foi pausado", () => {
    expect(
      proximoEspacoDisparo([inst("a", "comercial_1")], [vinc("v", "a", "fechamento", false)]),
    ).toMatchObject({
      tipo: "usar",
      id: "a",
    });
  });

  it("ignora instâncias que não são espaços comerciais (principal, prospecção antiga)", () => {
    expect(proximoEspacoDisparo([inst("p", "prospeccao"), inst("x", "principal")], [])).toEqual({
      tipo: "criar",
      espaco: "comercial_1",
    });
  });

  it("avisa quando os três espaços acabaram, contando os travados", () => {
    const r = proximoEspacoDisparo(
      [
        inst("a", "comercial_1"),
        inst("b", "comercial_2"),
        inst("c", "comercial_3", "criacao_incerta"),
      ],
      [vinc("v1", "a", "entrada"), vinc("v2", "b", "entrada")],
    );
    expect(r).toEqual({ tipo: "esgotado", travados: 1 });
  });
});

describe("numerosDisparo", () => {
  it("lista só chips adicionais com finalidade entrada, do mais antigo ao mais novo", () => {
    const r = numerosDisparo([
      vinc("ia", null, "entrada"),
      vinc("vendedor", "b", "fechamento"),
      vinc("novo", "c", "entrada", true, "2026-12-11T00:00:00Z"),
      vinc("velho", "a", "entrada", false, "2026-12-02T00:00:00Z"),
    ]);
    expect(r.map((v) => v.id)).toEqual(["velho", "novo"]);
  });
});
