import { expect, it, vi } from "vitest";
import { alterarPedidoOmie, type ConfigOmie } from "./mimo-omie.server";

const cfg: ConfigOmie = {
  appKey: "app-sintetico",
  secret: "segredo-sintetico",
  empresaId: "10000000-0000-4000-8000-000000000001",
  modo: "simulacao",
};
const payload = {
  cabecalho: { codigo_pedido: 123 },
  det: [{ ide: { codigo_item: 1 }, produto: { cfop: "6.102" } }],
};
const resposta = (corpo: unknown, status = 200) =>
  vi.fn(
    async (_url: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify(corpo), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  );

it("chama AlterarPedidoVenda uma única vez e só aceita gravação confirmada do mesmo pedido", async () => {
  const ok = resposta({
    codigo_pedido: 123,
    codigo_status: "0",
    descricao_status: "Pedido alterado",
  });
  expect(await alterarPedidoOmie(cfg, 123, payload, ok)).toEqual({ tipo: "ok" });
  expect(ok).toHaveBeenCalledTimes(1);
  const [url, init] = ok.mock.calls[0];
  expect(url).toBe("https://app.omie.com.br/api/v1/produtos/pedido/");
  expect(init?.redirect).toBe("manual");
  const corpo = JSON.parse(String(init?.body));
  expect(corpo).toMatchObject({
    call: "AlterarPedidoVenda",
    app_key: "app-sintetico",
    param: [payload],
  });
  // Outro pedido na resposta, status diferente de "0" ou corpo vazio: sem confirmação.
  expect(
    await alterarPedidoOmie(
      cfg,
      123,
      payload,
      resposta({ codigo_pedido: 999, codigo_status: "0" }),
    ),
  ).toEqual({ tipo: "incerta" });
  expect(
    await alterarPedidoOmie(
      cfg,
      123,
      payload,
      resposta({ codigo_pedido: 123, codigo_status: "5" }),
    ),
  ).toEqual({ tipo: "incerta" });
  expect(await alterarPedidoOmie(cfg, 123, payload, resposta({}))).toEqual({ tipo: "incerta" });
});

it("recusa de validação devolve a mensagem do Omie sem credenciais; falha ambígua é incerta", async () => {
  const recusa = resposta(
    {
      faultcode: "SOAP-ENV:Client-103",
      faultstring: "ERROR: Tag [numero_pedido] não permitida. app-sintetico segredo-sintetico",
    },
    500,
  );
  const r = await alterarPedidoOmie(cfg, 123, payload, recusa);
  expect(r).toEqual({
    tipo: "recusada",
    mensagem: "ERROR: Tag [numero_pedido] não permitida. *** ***",
  });
  expect(
    await alterarPedidoOmie(
      cfg,
      123,
      payload,
      resposta({ faultcode: "SOAP-ENV:Server", faultstring: "x" }, 500),
    ),
  ).toEqual({ tipo: "incerta" });
  expect(await alterarPedidoOmie(cfg, 123, payload, resposta("<html>", 502))).toEqual({
    tipo: "incerta",
  });
  const rede = vi.fn(async () => {
    throw new Error("rede");
  });
  expect(await alterarPedidoOmie(cfg, 123, payload, rede as unknown as typeof fetch)).toEqual({
    tipo: "incerta",
  });
  expect(rede).toHaveBeenCalledTimes(1);
});

it("não envia nada se o corpo não for do pedido indicado", async () => {
  const nunca = resposta({});
  await expect(alterarPedidoOmie(cfg, 124, payload, nunca)).rejects.toThrow(/nada foi enviado/);
  expect(nunca).not.toHaveBeenCalled();
});
