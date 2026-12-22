import { describe, expect, it } from "vitest";
import {
  emailMeta,
  erroMeta,
  eventoCasavel,
  lerConfigConversoesMeta,
  montarEventoMeta,
  qualificadosPorEscalacao,
  primeiroNomeMeta,
  sha256Meta,
  ufMeta,
  variantesTelefoneMeta,
} from "./mimo-meta-conversoes";
import { referenciaAnuncioMimo } from "./mimo-whatsapp";
import { escalacaoQualificada } from "./mimo-agente-escalacoes.server";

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

describe("lead qualificado no momento da escalação", () => {
  const entrada = (lead_id: string, ctwa_clid: string | null = null) =>
    ({ lead_id, evento: "LeadSubmitted", ctwa_clid, anuncio_id: ctwa_clid ? "ad_1" : null });
  it("sai uma vez por lead, na hora do primeiro aviso, com o click ID da entrada", () => {
    const novos = qualificadosPorEscalacao(
      [
        { lead_id: "a", enviado_em: "2026-12-23T15:00:00.000Z" },
        { lead_id: "a", enviado_em: "2026-12-22T15:00:00.000Z" },
        { lead_id: "b", enviado_em: "2026-12-23T16:00:00.000Z" },
      ],
      [entrada("a", "clid_a"), entrada("b")],
    );
    expect(novos).toEqual([
      { lead_id: "a", evento: "QualifiedLead", chave: "QualifiedLead:a", ocorrido_em: "2026-12-22T15:00:00.000Z", ctwa_clid: "clid_a", anuncio_id: "ad_1" },
      { lead_id: "b", evento: "QualifiedLead", chave: "QualifiedLead:b", ocorrido_em: "2026-12-23T16:00:00.000Z", ctwa_clid: null, anuncio_id: null },
    ]);
  });
  it("lead fora do número dos anúncios (sem LeadSubmitted) ou já qualificado não entra", () => {
    expect(qualificadosPorEscalacao(
      [{ lead_id: "a", enviado_em: "2026-12-21T15:00:00Z" }, { lead_id: "c", enviado_em: "2026-12-21T15:00:00Z" }],
      [entrada("a"), { lead_id: "a", evento: "QualifiedLead", ctwa_clid: null, anuncio_id: null }],
    )).toEqual([]);
  });
  it("aviso de antes de 22/12 (sem a regra estrita de nome, estado e ramo) não vira lead qualificado", () => {
    expect(qualificadosPorEscalacao(
      [{ lead_id: "a", enviado_em: "2026-12-22T02:59:59.000Z" }, { lead_id: "b", enviado_em: "2026-12-22T03:00:00.000Z" }],
      [entrada("a"), entrada("b")],
    ).map((n) => n.lead_id)).toEqual(["b"]);
  });
  it("representante que voltou, suporte, consumo próprio e patrocínio não são lead qualificado", () => {
    expect(escalacaoQualificada({ quente: true, motivos: ["revenda_confirmada"], evidencias: [] }, undefined)).toBe(true);
    expect(escalacaoQualificada({ quente: false, motivos: ["encaminhamento_equipe"], evidencias: [] }, "pre_qualificacao_pendente_revisao")).toBe(true);
    expect(escalacaoQualificada(null, null)).toBe(true);
    expect(escalacaoQualificada({ quente: false, motivos: ["representante_retorno"], evidencias: [] }, "representacao")).toBe(false);
    for (const motivo of ["suporte", "consumo_proprio", "patrocinio"])
      expect(escalacaoQualificada({ quente: false, motivos: ["encaminhamento_equipe"], evidencias: [] }, motivo), motivo).toBe(false);
  });
});
