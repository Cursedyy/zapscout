import { afterEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { AUTOR_AUTOMATICO_META, sincronizarMetaAdsAutomatico } from "./mimo-meta-ads-api.server";

const env = { MIMO_META_ADS_TOKEN: "segredo", MIMO_META_ADS_CONTA: "123" };
const AGORA = Date.parse("2026-12-14T15:00:05Z");
const linhaApi = (dia: string) => ({
  campaign_id: "1", campaign_name: "C", adset_id: "2", adset_name: "G", ad_id: "3", ad_name: "A",
  spend: "119.68", account_currency: "BRL", date_start: dia, date_stop: dia,
});

function banco(op: { ultima?: string; chaves?: string[]; erroUpsert?: boolean } = {}) {
  const feito: { tabela: string; acao: string; dados?: unknown; opcoes?: unknown }[] = [];
  const from = (tabela: string) => {
    let acao = "ler";
    const metricas = (op.chaves ?? []).map((chave) => {
      const [data_inicio, data_fim] = chave.split("|");
      return { id: chave, chave, data_inicio, data_fim };
    });
    const resultado = () => {
      if (acao === "upsert") return { data: null, error: op.erroUpsert ? { code: "500" } : null };
      if (acao === "insert") return { data: { id: "imp" }, error: null };
      if (tabela === "empresas") return { data: { id: "e", ativa: true }, error: null };
      if (tabela === "mimo_meta_ads_importacoes")
        return { data: op.ultima ? { created_at: op.ultima } : null, error: null };
      const itens = tabela === "mimo_meta_ads_metricas" ? metricas : [];
      return { data: itens, count: itens.length, error: null };
    };
    const q: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown, falha: (e: unknown) => unknown) =>
        Promise.resolve(resultado()).then(ok, falha),
    };
    for (const m of ["select", "eq", "lte", "gte", "order", "limit", "range", "maybeSingle", "single"])
      q[m] = () => q;
    for (const m of ["insert", "upsert", "delete"])
      q[m] = (dados?: unknown, opcoes?: unknown) => {
        acao = m;
        feito.push({ tabela, acao: m, dados, opcoes });
        return q;
      };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient<Database>, feito };
}
const meta = (...dias: string[]) => {
  const f = vi.fn(async () => new Response(JSON.stringify({ data: dias.map(linhaApi) })));
  vi.stubGlobal("fetch", f);
  return f;
};
afterEach(() => vi.unstubAllGlobals());

it("grava como automático quando a última importação venceu", async () => {
  meta("2026-12-08", "2026-12-09");
  const { db, feito } = banco({
    ultima: "2026-12-08T20:40:44Z",
    chaves: ["2026-12-08|2026-12-08|1|2|3"],
  });
  expect(await sincronizarMetaAdsAutomatico(db, AGORA, env)).toEqual({ novas: 1, atualizadas: 1 });
  expect(feito.map((f) => f.acao)).toEqual(["insert", "upsert"]);
  expect(feito[0].dados).toMatchObject({
    importado_por: AUTOR_AUTOMATICO_META, linhas_total: 2, linhas_novas: 1, linhas_atualizadas: 1,
    periodo_inicio: "2026-12-08", periodo_fim: "2026-12-09",
  });
  expect(feito[1].opcoes).toEqual({ onConflict: "empresa_id,chave" });
  const linhas = feito[1].dados as Record<string, unknown>[];
  expect(linhas[1]).toMatchObject({
    empresa_id: "e", importacao_id: "imp", chave: "2026-12-09|2026-12-09|1|2|3", investimento: 119.68,
  });
  expect(linhas[1]).not.toHaveProperty("linha");
});

it("não consulta o Meta em dia, fora do começo da hora ou sem configuração", async () => {
  const f = meta("2026-12-14");
  const { db, feito } = banco({ ultima: "2026-12-14T12:50:03Z" });
  expect(await sincronizarMetaAdsAutomatico(db, AGORA, env)).toBe("em_dia");
  expect(await sincronizarMetaAdsAutomatico(banco().db, AGORA + 5 * 60_000, env)).toBe("aguardando");
  expect(await sincronizarMetaAdsAutomatico(banco().db, AGORA, {})).toBe("nao_configurado");
  expect(f).not.toHaveBeenCalled();
  expect(feito).toEqual([]);
});

it("roda 6 h depois mesmo se o job chegar segundos antes do prazo", async () => {
  meta("2026-12-14");
  const { db } = banco({ ultima: "2026-12-14T09:00:20Z" });
  expect(await sincronizarMetaAdsAutomatico(db, AGORA, env)).toEqual({ novas: 1, atualizadas: 0 });
});

it("falha ao gravar apaga o registro da importação para tentar de novo", async () => {
  meta("2026-12-14");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { db, feito } = banco({ erroUpsert: true });
  await expect(sincronizarMetaAdsAutomatico(db, AGORA, env)).rejects.toThrow("meta_ads_gravacao");
  expect(feito.at(-1)).toMatchObject({ tabela: "mimo_meta_ads_importacoes", acao: "delete" });
  log.mockRestore();
});
