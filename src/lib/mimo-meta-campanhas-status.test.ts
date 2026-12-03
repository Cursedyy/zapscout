import { expect, it, vi } from "vitest";
import {
  buscarSituacaoCampanhasMeta,
  classificarCampanhaMeta,
} from "./mimo-meta-campanhas-status.server";
import { ativasSemCodigo, resumoCodigoMeta } from "./mimo-meta-campanhas-status";

const agora = Date.parse("2026-11-30T15:00:00Z");
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

it("só considera ativa a campanha com anúncio ativo em conjunto que não terminou", () => {
  const c = { id: "1", effective_status: "ACTIVE" };
  expect(classificarCampanhaMeta(c, [{ campaign_id: "1" }], agora)).toBe("ativa");
  expect(classificarCampanhaMeta(c, [{ campaign_id: "2" }], agora)).toBe("sem_anuncio_ativo");
  expect(
    classificarCampanhaMeta(
      c,
      [{ campaign_id: "1", adset: { end_time: "2026-11-20T23:59:00-0300" } }],
      agora,
    ),
  ).toBe("concluida");
  expect(
    classificarCampanhaMeta(
      { ...c, stop_time: "2026-11-29T00:00:00-0300" },
      [{ campaign_id: "1" }],
      agora,
    ),
  ).toBe("concluida");
  expect(
    classificarCampanhaMeta(
      c,
      [
        { campaign_id: "1", adset: { end_time: "2026-11-20T23:59:00-0300" } },
        { campaign_id: "1", adset: { end_time: "2026-12-20T23:59:00-0300" } },
      ],
      agora,
    ),
  ).toBe("ativa");
});

it("traduz os status do Meta que não estão veiculando", () => {
  const de = (effective_status: string) =>
    classificarCampanhaMeta({ id: "1", effective_status }, [{ campaign_id: "1" }], agora);
  expect(de("PAUSED")).toBe("desativada");
  expect(de("ARCHIVED")).toBe("arquivada");
  expect(de("DELETED")).toBe("excluida");
  expect(de("IN_PROCESS")).toBe("em_analise");
  expect(de("WITH_ISSUES")).toBe("com_problemas");
  expect(de("OUTRO")).toBe("desconhecida");
});

it("pede todas as situações, segue páginas e não expõe a chave", async () => {
  const requisitar = vi.fn(async (url: string) => {
    const u = new URL(url);
    if (u.pathname.endsWith("/campaigns")) {
      if (!u.searchParams.get("after"))
        return resposta({
          data: [{ id: "10", name: "Leads B2B", effective_status: "ACTIVE" }],
          paging: { next: "x", cursors: { after: "p2" } },
        });
      return resposta({ data: [{ id: "11", name: "Antiga", effective_status: "PAUSED" }] });
    }
    return resposta({ data: [{ campaign_id: "10" }] });
  });
  const r = await buscarSituacaoCampanhasMeta(
    { token: "segredo", conta: "9" },
    agora,
    requisitar as unknown as typeof fetch,
  );
  expect(r).toEqual([
    { id: "10", nome: "Leads B2B", situacao: "ativa" },
    { id: "11", nome: "Antiga", situacao: "desativada" },
  ]);
  const campanhas = new URL(String(requisitar.mock.calls[0][0]));
  const filtro = JSON.parse(campanhas.searchParams.get("effective_status")!);
  expect(filtro).toEqual(expect.arrayContaining(["ACTIVE", "PAUSED", "ARCHIVED"]));
  // O Meta recusa a listagem inteira quando o filtro pede campanhas excluídas.
  expect(filtro).not.toContain("DELETED");
  const anuncios = requisitar.mock.calls
    .map(([u]) => new URL(String(u)))
    .find((u) => u.pathname.endsWith("/ads"))!;
  expect(JSON.parse(anuncios.searchParams.get("effective_status")!)).toEqual(["ACTIVE"]);
});

it("explica chave vencida sem repassar o erro original", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const erro = await buscarSituacaoCampanhasMeta(
    { token: "segredo", conta: "9" },
    agora,
    async () => resposta({ error: { code: 190, message: "segredo" } }, 400),
  ).catch((e: Error) => e);
  expect(erro).toMatchObject({ message: expect.stringContaining("venceu") });
  expect(JSON.stringify(log.mock.calls)).not.toContain("segredo");
  log.mockRestore();
});

it("resume o código e aponta campanhas ativas sem código", () => {
  const lista = [
    { id: "1", nome: "A", situacao: "ativa" as const },
    { id: "2", nome: "B", situacao: "desativada" as const },
    { id: "3", nome: "C", situacao: "ativa" as const },
  ];
  const mapa = new Map(lista.map((c) => [c.id, c]));
  expect(resumoCodigoMeta(["1", "2", "9"], mapa)).toEqual({ ativas: 1, total: 3 });
  expect(ativasSemCodigo(lista, new Set(["1", "2"]))).toEqual([lista[2]]);
});
