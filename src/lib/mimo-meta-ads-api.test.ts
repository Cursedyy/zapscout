import { expect, it, vi } from "vitest";
import { buscarInsightsMeta, lerConfigMeta } from "./mimo-meta-ads-api.server";

const config = { token: "segredo", conta: "123" };
const linha = (ad: string) => ({
  campaign_id: "1",
  campaign_name: "C",
  adset_id: "2",
  adset_name: "G",
  ad_id: ad,
  ad_name: "A",
  spend: "10.505",
  impressions: "100",
  reach: "80",
  inline_link_clicks: "5",
  account_currency: "BRL",
  date_start: "2026-11-01",
  date_stop: "2026-11-01",
  actions: [{ action_type: "lead", value: "3" }],
});
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

it("exige chave e conta numérica", () => {
  expect(lerConfigMeta({ MIMO_META_ADS_TOKEN: "t", MIMO_META_ADS_CONTA: "act_9" })).toEqual({
    token: "t",
    conta: "9",
  });
  expect(lerConfigMeta({ MIMO_META_ADS_TOKEN: "t", MIMO_META_ADS_CONTA: "x/y" })).toBeNull();
  expect(lerConfigMeta({})).toBeNull();
});

it("segue as páginas e converte as linhas", async () => {
  const requisitar = vi
    .fn()
    .mockResolvedValueOnce(
      resposta({ data: [linha("10")], paging: { next: "u", cursors: { after: "p2" } } }),
    )
    .mockResolvedValueOnce(resposta({ data: [linha("11")], paging: { cursors: { after: "p3" } } }));
  const r = await buscarInsightsMeta(config, Date.parse("2026-11-29T12:00:00Z"), requisitar);
  expect(r.map((l) => l.anuncio_id)).toEqual(["10", "11"]);
  expect(r[0]).toMatchObject({
    investimento: 10.51,
    leads_meta: 3,
    chave: "2026-11-01|2026-11-01|1|2|10",
  });
  expect(String(requisitar.mock.calls[1][0])).toContain("after=p2");
});

it("explica chave vencida sem expor o segredo", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const erro = await buscarInsightsMeta(config, Date.now(), async () =>
    resposta({ error: { code: 190 } }, 400),
  ).catch((e: Error) => e);
  expect(erro).toMatchObject({ message: expect.stringContaining("inválida ou venceu") });
  expect(JSON.stringify(log.mock.calls)).not.toContain("segredo");
  log.mockRestore();
});

it("recusa moeda diferente de real", async () => {
  await expect(
    buscarInsightsMeta(config, Date.now(), async () =>
      resposta({ data: [{ ...linha("1"), account_currency: "USD" }] }),
    ),
  ).rejects.toThrow("BRL");
});
