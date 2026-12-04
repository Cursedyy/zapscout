import { describe, expect, it } from "vitest";
import {
  emailMeta,
  erroMeta,
  eventoCasavel,
  lerConfigConversoesMeta,
  montarEventoMeta,
  primeiroNomeMeta,
  sha256Meta,
  ufMeta,
  variantesTelefoneMeta,
} from "./mimo-meta-conversoes";
import { referenciaAnuncioMimo } from "./mimo-whatsapp";

const env = {
  MIMO_META_CAPI_TOKEN: "tok_sintetico",
  MIMO_META_DATASET_ID: "111",
  MIMO_META_WABA_ID: "222",
  MIMO_META_PAGE_ID: "333",
  MIMO_META_WHATSAPP_NUMERO: "+55 53 9128-0424",
};

describe("configuração", () => {
  it("exige token, dataset, WABA e página", () => {
    expect(lerConfigConversoesMeta({})).toBeNull();
    expect(lerConfigConversoesMeta({ ...env, MIMO_META_PAGE_ID: "" })).toBeNull();
    expect(lerConfigConversoesMeta(env)).toMatchObject({
      dataset: "111",
      waba: "222",
      pagina: "333",
      final8: "91280424",
      teste: null,
    });
  });
  it("usa o token do Meta Ads quando não há token próprio", () => {
    const { MIMO_META_CAPI_TOKEN: _t, ...resto } = env;
    expect(lerConfigConversoesMeta({ ...resto, MIMO_META_ADS_TOKEN: "ads" })?.token).toBe("ads");
  });
  it("aceita só código de teste simples", () => {
    expect(lerConfigConversoesMeta({ ...env, MIMO_META_CAPI_TESTE: "TEST123" })?.teste).toBe(
      "TEST123",
    );
    expect(lerConfigConversoesMeta({ ...env, MIMO_META_CAPI_TESTE: "a b" })?.teste).toBeNull();
  });
});

describe("dados do cliente", () => {
  it("celular brasileiro sai com e sem o 9", () => {
    expect(variantesTelefoneMeta("5553991280424")).toEqual(["5553991280424", "555391280424"]);
    expect(variantesTelefoneMeta("555391280424")).toEqual(["555391280424", "5553991280424"]);
    expect(variantesTelefoneMeta("555332221111")).toEqual(["555332221111"]);
    expect(variantesTelefoneMeta("14155550123")).toEqual([]);
    expect(variantesTelefoneMeta("351912345678")).toEqual(["351912345678"]);
    expect(variantesTelefoneMeta(null)).toEqual([]);
  });
  it("normaliza nome, UF e e-mail", () => {
    expect(primeiroNomeMeta("  João Ávila ")).toBe("joao");
    expect(primeiroNomeMeta("J")).toBeNull();
    expect(ufMeta("RS")).toBe("rs");
    expect(ufMeta("Rio Grande do Sul")).toBeNull();
    expect(emailMeta(" Compras@Loja.com ")).toBe("compras@loja.com");
    expect(emailMeta("sem-email")).toBeNull();
  });
});

describe("evento", () => {
  const cfg = lerConfigConversoesMeta(env)!;
  const lead = {
    telefone_normalizado: "5553991280424",
    nome_contato: "Maria Souza",
    email: "",
    estado: "RS",
  };
  it("compra leva valor em reais, hash do telefone e o click ID", async () => {
    const e = await montarEventoMeta(
      {
        id: "ev-1",
        lead_id: "lead-1",
        evento: "Purchase",
        ocorrido_em: "2026-12-04T15:00:00Z",
        valor: 1234.5,
        ctwa_clid: "ARAkLk",
      },
      lead,
      cfg,
    );
    expect(e).toMatchObject({
      event_name: "Purchase",
      event_time: 1796396400,
      event_id: "ev-1",
      action_source: "business_messaging",
      messaging_channel: "whatsapp",
      custom_data: { currency: "BRL", value: 1234.5 },
    });
    expect(e.user_data).toMatchObject({
      whatsapp_business_account_id: "222",
      page_id: "333",
      ctwa_clid: "ARAkLk",
    });
    expect(e.user_data.ph).toEqual([
      await sha256Meta("5553991280424"),
      await sha256Meta("555391280424"),
    ]);
    expect(e.user_data.fn).toEqual([await sha256Meta("maria")]);
    expect(e.user_data).not.toHaveProperty("em");
    expect(JSON.stringify(e)).not.toContain("5553991280424");
  });
  it("lead qualificado não leva valor nem click ID ausente", async () => {
    const e = await montarEventoMeta(
      {
        id: "ev-2",
        lead_id: "lead-1",
        evento: "QualifiedLead",
        ocorrido_em: "2026-12-04T15:00:00Z",
        valor: null,
        ctwa_clid: null,
      },
      lead,
      cfg,
    );
    expect(e).not.toHaveProperty("custom_data");
    expect(e.user_data).not.toHaveProperty("ctwa_clid");
  });
  it("sem telefone e sem click ID não envia", () => {
    expect(eventoCasavel({ ctwa_clid: null }, { telefone_normalizado: null })).toBe(false);
    expect(eventoCasavel({ ctwa_clid: "x" }, { telefone_normalizado: null })).toBe(true);
  });
  it("erro do Meta vem curto e sem token", () => {
    expect(
      erroMeta({ error: { message: "Invalid parameter access_token=abc123", code: 100 } }, 400),
    ).toBe("Invalid parameter access_token=*** (código 100)");
    expect(erroMeta(null, 502)).toBe("HTTP 502");
  });
});

describe("click ID do anúncio no WhatsApp", () => {
  const msg = (ref: Record<string, unknown>) => ({
    content: { text: "Oi", contextInfo: { externalAdReply: ref } },
  });
  const base = { sourceId: "ad_1", sourceUrl: "https://fb.me/x", sourceType: "ad" };
  it("guarda o ctwaClid da UAZAPI e o ctwa_clid da Cloud API", () => {
    expect(referenciaAnuncioMimo(msg({ ...base, ctwaClid: "ARAk_9-x.y~z" }))?.ctwa_clid).toBe(
      "ARAk_9-x.y~z",
    );
    expect(
      referenciaAnuncioMimo({
        referral: { source_id: "1", source_url: "https://fb.me/1", ctwa_clid: "Z1" },
      })?.ctwa_clid,
    ).toBe("Z1");
  });
  it("descarta click ID estranho e mantém o resto", () => {
    const r = referenciaAnuncioMimo(msg({ ...base, ctwaClid: "<script>" }));
    expect(r).toMatchObject({ id: "ad_1" });
    expect(r).not.toHaveProperty("ctwa_clid");
  });
});
