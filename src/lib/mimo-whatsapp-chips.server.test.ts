import { expect, it, vi } from "vitest";
import { receberWhatsappMimo } from "./mimo-whatsapp.server";
const provider = vi.hoisted(() => ({
  status: vi.fn(async () => ({ status: "connected", profileNumber: "555381003562" })),
}));
vi.mock("./uazapi.server", () => ({ uazStatus: provider.status }));
type DB = Parameters<typeof receberWhatsappMimo>[0];

/** Chip 1 (recebe) e chip 2 da mesma empresa; o vendedor tem finalidade "fechamento". */
function dbMock(finalidade = "entrada") {
  const rpc = vi.fn(async () => ({ error: null }));
  const vinculo = {
    id: "v1",
    empresa_id: "e",
    owner_id: "owner",
    instancia_id: "i1",
    numero_comercial: "555381003562",
    finalidade,
  };
  const chips = [
    { id: "v1", numero_comercial: "555381003562" },
    { id: "v2", numero_comercial: "555381004693" },
  ];
  const db = {
    rpc,
    from: (t: string) => {
      let lista = false;
      const data = () =>
        t === "mimo_whatsapp_vinculos"
          ? lista
            ? chips
            : vinculo
          : t === "profiles"
            ? []
            : t === "uazapi_instancias"
              ? [{ id: "i1", user_id: "owner" }]
              : null;
      const q = {
        select: (c: string) => ((lista = c === "id,numero_comercial"), q),
        eq: () => q,
        not: () => q,
        maybeSingle: async () => ({ data: data(), error: null }),
        insert: async () => ({ error: null }),
        then: (r: (v: unknown) => unknown) =>
          Promise.resolve({ data: data(), error: null }).then(r),
      };
      return q;
    },
  };
  return { db: db as unknown as DB, rpc };
}

it("mensagem do outro chip de disparo (com ou sem nono dígito) não vira lead", async () => {
  for (const chatid of ["555381004693", "5553981004693"]) {
    const b = dbMock();
    expect(
      await receberWhatsappMimo(
        b.db,
        "owner",
        "token-teste",
        { id: "1", chatid, fromMe: false },
        "Bom dia!",
      ),
    ).toBe(true);
    expect(b.rpc).not.toHaveBeenCalled();
  }
});

it("eco do envio do próprio chip para o outro chip também é ignorado", async () => {
  const b = dbMock();
  await receberWhatsappMimo(
    b.db,
    "owner",
    "token-teste",
    { id: "2", chatid: "555381004693", fromMe: true },
    "Oi",
  );
  expect(b.rpc).not.toHaveBeenCalled();
});

it("loja que responde ao chip continua virando lead", async () => {
  const b = dbMock();
  await receberWhatsappMimo(
    b.db,
    "owner",
    "token-teste",
    { id: "3", chatid: "5511987654321", fromMe: false },
    "Oi",
  );
  expect(b.rpc).toHaveBeenCalledWith(
    "mimo_receber_whatsapp",
    expect.objectContaining({ _telefone: "5511987654321" }),
  );
  // E a resposta vai para o agente das redes.
  expect(b.rpc).toHaveBeenCalledWith(
    "mimo_redes_receber",
    expect.objectContaining({ _vinculo: "v1", _telefone: "5511987654321", _texto: "Oi" }),
  );
});

it("mensagem que sai do chip para a loja passa pelo eco do agente das redes", async () => {
  const b = dbMock();
  await receberWhatsappMimo(
    b.db,
    "owner",
    "token-teste",
    { id: "5", chatid: "5511987654321", fromMe: true },
    "Oi, aqui é a Ana",
  );
  expect(b.rpc).toHaveBeenCalledWith(
    "mimo_redes_eco",
    expect.objectContaining({ _telefone: "5511987654321" }),
  );
  expect(b.rpc).not.toHaveBeenCalledWith("mimo_redes_receber", expect.anything());
});

it("SAIR no chip registra a saída e não chama o agente das redes", async () => {
  const b = dbMock();
  await receberWhatsappMimo(
    b.db,
    "owner",
    "token-teste",
    { id: "6", chatid: "5511987654321", fromMe: false },
    "SAIR",
  );
  expect(b.rpc).toHaveBeenCalledWith("mimo_prospeccao_registrar_saida", expect.anything());
  expect(b.rpc).not.toHaveBeenCalledWith("mimo_redes_receber", expect.anything());
});

it("número de vendedor não entra no filtro", async () => {
  const b = dbMock("fechamento");
  await receberWhatsappMimo(
    b.db,
    "owner",
    "token-teste",
    { id: "4", chatid: "555381004693", fromMe: false },
    "Oi",
  );
  expect(b.rpc).toHaveBeenCalled();
  expect(b.rpc).not.toHaveBeenCalledWith("mimo_redes_receber", expect.anything());
});
