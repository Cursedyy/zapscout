import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const enviar = vi.hoisted(() => vi.fn());
vi.mock("@/lib/uazapi.server", () => ({ uazSendText: enviar }));
vi.mock("@/lib/mimo-whatsapp-remetente.server", () => ({ obterRemetenteAgente: async () => "chip" }));
import {
  avisarSaldoMeta,
  lerSaldoMeta,
  TITULO_AVISADO,
  TITULO_SEM_WHATSAPP,
} from "./mimo-meta-saldo.server";

const env = {
  MIMO_META_ADS_TOKEN: "segredo",
  MIMO_META_ADS_CONTA: "123",
  MIMO_META_SALDO_WHATSAPP: "5511999990000",
};
const AGORA = new Date("2026-12-24T12:00:05Z");

function banco(titulos: string[] = []) {
  const gravados: { titulo: string }[] = [];
  const from = (tabela: string) => {
    const dados: Record<string, unknown> = {
      empresas: { id: "e" },
      empresa_membros: [{ user_id: "u1" }, { user_id: "u2" }],
      notificacoes: titulos.map((titulo) => ({ titulo })),
      mimo_agente_observacao_config: { vinculo_id: "v" },
    };
    const q: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown) =>
        Promise.resolve({ data: dados[tabela], error: null }).then(ok),
      insert: async (linhas: { titulo: string }[]) => {
        gravados.push(...linhas);
        return { error: null };
      },
    };
    for (const m of ["select", "eq", "in", "gte", "maybeSingle"]) q[m] = () => q;
    return q;
  };
  return { db: { from } as unknown as SupabaseClient<Database>, gravados };
}
const saldo = (texto: string) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ funding_source_details: { display_string: texto } })),
  );
beforeEach(() => enviar.mockReset().mockResolvedValue({ id: "m1" }));
afterEach(() => vi.unstubAllGlobals());

it("lê o saldo do texto do Meta", () => {
  expect(lerSaldoMeta("Saldo disponível (R$81,22 BRL)")).toBe(81.22);
  expect(lerSaldoMeta("Saldo disponível (R$1.234,56 BRL)")).toBe(1234.56);
  expect(lerSaldoMeta("Available balance (R$1,234.56 BRL)")).toBe(1234.56);
  expect(lerSaldoMeta("Saldo disponível (R$1.234 BRL)")).toBe(1234);
  expect(lerSaldoMeta("Visa *1234")).toBeNull();
  expect(lerSaldoMeta(undefined)).toBeNull();
});

it("avisa com R$ 30 ou menos e registra no sino", async () => {
  saldo("Saldo disponível (R$30,00 BRL)");
  const { db, gravados } = banco();
  expect(await avisarSaldoMeta(db, AGORA, env)).toBe("avisado");
  expect(enviar).toHaveBeenCalledWith(
    "chip",
    "5511999990000",
    expect.stringContaining("Restam *R$ 30,00*"),
  );
  expect(gravados.map((g) => g.titulo)).toEqual([TITULO_AVISADO, TITULO_AVISADO]);
});

it("não avisa acima de R$ 30, fora da meia hora nem duas vezes no dia", async () => {
  saldo("Saldo disponível (R$30,01 BRL)");
  expect(await avisarSaldoMeta(banco().db, AGORA, env)).toBe("saldo_ok");
  saldo("Saldo disponível (R$25,00 BRL)");
  expect(await avisarSaldoMeta(banco().db, new Date("2026-12-24T12:05:00Z"), env)).toBe("aguardando");
  expect(await avisarSaldoMeta(banco([TITULO_AVISADO]).db, AGORA, env)).toBe("ja_avisado");
  expect(enviar).not.toHaveBeenCalled();
});

it("se o WhatsApp falhar, avisa no sino uma vez e tenta de novo", async () => {
  saldo("Saldo disponível (R$25,00 BRL)");
  enviar.mockRejectedValueOnce(Error("fora"));
  const falhou = banco();
  expect(await avisarSaldoMeta(falhou.db, AGORA, env)).toBe("whatsapp_falhou");
  expect(falhou.gravados[0].titulo).toBe(TITULO_SEM_WHATSAPP);
  const depois = banco([TITULO_SEM_WHATSAPP]);
  expect(await avisarSaldoMeta(depois.db, AGORA, env)).toBe("avisado");
  expect(depois.gravados[0].titulo).toBe(TITULO_AVISADO);
});

it("saldo ilegível vira erro, nunca silêncio", async () => {
  saldo("Visa *1234");
  await expect(avisarSaldoMeta(banco().db, AGORA, env)).rejects.toThrow("meta_saldo_ilegivel");
});
