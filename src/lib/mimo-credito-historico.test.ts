import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  PAPEIS_MIMO,
  decideAnaliseCredito,
  podeAbrirPagina,
  veAnaliseCredito,
} from "./mimo-acesso";
import {
  MIGRACAO_CREDITO_PENDENTE,
  decidirAnaliseSchema,
  documentoAnaliseSchema,
  documentoValido,
  filtrarClientes,
  mimeDoArquivo,
  mimePorAssinatura,
  registrarAnaliseSchema,
  resumirClientes,
  type SituacaoAnalise,
} from "./mimo-credito-historico";
import {
  decidirAnalise,
  listarClientesCredito,
  registrarAnalise,
  urlArquivoAnalise,
  type AcessoCredito,
} from "./mimo-credito-historico.server";

// Somente dados sintéticos.
const CNPJ = "11222333000181";
const CPF = "12345678909";
const ID = "30000000-0000-4000-8000-000000000001";

const situacao = (p: Partial<SituacaoAnalise>): SituacaoAnalise => ({
  id: ID,
  documento: CNPJ,
  cliente_nome: "Mercado Sintético Ltda",
  arquivo_nome: "consulta.pdf",
  arquivo_mime: "application/pdf",
  arquivo_tamanho: 100,
  observacao: null,
  registrado_por_nome: "Pessoa",
  registrado_em: "2026-12-01T10:00:00Z",
  versao: 1,
  decisao: "aguardando_decisao",
  limite_centavos: null,
  condicao: null,
  decidido_por_nome: null,
  decidido_em: null,
  anulada_motivo: null,
  anulada_por_nome: null,
  anulada_em: null,
  etapas: null,
  etapa_atual: null,
  ...p,
});

describe("acesso à análise de crédito", () => {
  it("administrador, gestor, administrativo e vendedor abrem; marketing não", () => {
    for (const papel of PAPEIS_MIMO) {
      const esperado = ["administrador", "gestor", "administrativo", "vendedor"].includes(papel);
      expect(podeAbrirPagina(papel, "/mimo/analise-credito")).toBe(esperado);
      expect(veAnaliseCredito(papel)).toBe(esperado);
    }
    expect(decideAnaliseCredito("vendedor")).toBe(false);
    for (const papel of ["administrador", "gestor", "administrativo"])
      expect(decideAnaliseCredito(papel)).toBe(true);
  });
});

describe("documento e arquivo", () => {
  it("normaliza e valida os dígitos verificadores", () => {
    expect(documentoAnaliseSchema.parse(" 11.222.333/0001-81 ")).toBe(CNPJ);
    expect(documentoAnaliseSchema.parse("123.456.789-09")).toBe(CPF);
    expect(documentoAnaliseSchema.safeParse("11.222.333/0001-80").success).toBe(false);
    expect(documentoAnaliseSchema.safeParse("111.111.111-11").success).toBe(false);
    expect(documentoValido("1234")).toBe(false);
  });
  it("reconhece o tipo pelos bytes e pela extensão", () => {
    expect(mimePorAssinatura(new TextEncoder().encode("%PDF-1.7 ..."))).toBe("application/pdf");
    expect(mimePorAssinatura(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0]))).toBe(
      "image/png",
    );
    expect(mimePorAssinatura(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(mimePorAssinatura(new TextEncoder().encode("<html>"))).toBeNull();
    expect(mimeDoArquivo("Consulta.JPEG", "")).toBe("image/jpeg");
    expect(mimeDoArquivo("x.png", "image/png")).toBe("image/png");
    expect(mimeDoArquivo("x.docx", "")).toBeNull();
  });
  it("limite só para aprovado e condição obrigatória no aprovado com condição", () => {
    const base = { id: ID, versao: 1, condicao: null };
    expect(
      decidirAnaliseSchema.safeParse({ ...base, decisao: "negado", limite: 100 }).success,
    ).toBe(false);
    expect(
      decidirAnaliseSchema.safeParse({ ...base, decisao: "aprovado_com_condicao" }).success,
    ).toBe(false);
    expect(
      decidirAnaliseSchema.safeParse({
        ...base,
        decisao: "aprovado_com_condicao",
        condicao: "Só à vista",
      }).success,
    ).toBe(true);
    expect(
      decidirAnaliseSchema.safeParse({ ...base, decisao: "aprovado", limite: 1.5 }).success,
    ).toBe(false);
  });
});

describe("lista de clientes", () => {
  const lista = [
    situacao({
      id: "a",
      registrado_em: "2026-11-01T10:00:00Z",
      decisao: "aprovado",
      limite_centavos: 100000,
    }),
    situacao({
      id: "b",
      registrado_em: "2026-12-01T10:00:00Z",
      decisao: "negado",
      anulada_em: "2026-12-02T10:00:00Z",
    }),
    situacao({
      id: "c",
      documento: CPF,
      cliente_nome: "João Sintético",
      registrado_em: "2026-11-15T10:00:00Z",
    }),
  ];
  it("agrupa por CNPJ/CPF e mostra a última análise não anulada", () => {
    const r = resumirClientes(lista);
    expect(r.map((c) => [c.documento, c.analises, c.ultima?.decisao])).toEqual([
      [CNPJ, 2, "aprovado"],
      [CPF, 1, "aguardando_decisao"],
    ]);
    expect(r[0].ultimaAnaliseEm).toBe("2026-12-01T10:00:00Z");
    expect(
      resumirClientes([situacao({ anulada_em: "2026-12-02T10:00:00Z" })])[0].ultima,
    ).toBeNull();
  });
  it("busca por documento com máscara ou por nome sem acento", () => {
    const r = resumirClientes(lista);
    expect(filtrarClientes(r, "11.222.333").map((c) => c.documento)).toEqual([CNPJ]);
    expect(filtrarClientes(r, "joao").map((c) => c.documento)).toEqual([CPF]);
    expect(filtrarClientes(r, "  ")).toHaveLength(2);
  });
});

// Cliente Supabase falso, só com o que o servidor usa.
function falso(resp: {
  select?: unknown;
  rpc?: { error: unknown };
  download?: Blob | null;
  existe?: boolean;
}) {
  const remove = vi.fn(async () => ({ error: null }));
  const rpc = vi.fn(async () => resp.rpc ?? { data: {}, error: null });
  const consulta = () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
    q.maybeSingle = async () => ({ data: resp.existe ? { id: ID } : null, error: null });
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve(resp.select).then(ok);
    return q;
  };
  const storage = {
    from: () => ({
      remove,
      download: async () =>
        resp.download
          ? { data: resp.download, error: null }
          : { data: null, error: { message: "Object not found" } },
      createSignedUrl: vi.fn(async () => ({
        data: { signedUrl: "https://exemplo.invalid/assinada" },
        error: null,
      })),
    }),
  };
  return { client: { from: consulta, rpc, storage } as unknown as SupabaseClient, rpc, remove };
}
const acesso = (papel: AcessoCredito["papel"]): AcessoCredito => ({
  empresaId: "e1",
  papel,
  usuarioId: "u1",
});
const pdf = new Blob([new TextEncoder().encode("%PDF-1.7 conteúdo")]);
const entrada = {
  id: ID,
  documento: CNPJ,
  clienteNome: "Mercado Sintético",
  arquivoNome: "c.pdf",
  mime: "application/pdf" as const,
  tamanho: pdf.size,
  decisao: "aguardando_decisao" as const,
};

describe("servidor", () => {
  it("mostra migração 0077 pendente em vez de quebrar", async () => {
    const { client } = falso({
      select: { data: null, error: { code: "PGRST205", message: "Could not find the table" } },
    });
    expect(await listarClientesCredito(client, acesso("vendedor"))).toEqual({
      pendente: true,
      mensagem: MIGRACAO_CREDITO_PENDENTE,
    });
    expect(MIGRACAO_CREDITO_PENDENTE).toMatch(/migração 0077 pendente/);
  });
  it("marketing não lê; vendedor lê sem poder decidir", async () => {
    const { client } = falso({ select: { data: [], error: null } });
    await expect(listarClientesCredito(client, acesso("marketing"))).rejects.toThrow(
      /Acesso exclusivo/,
    );
    expect(await listarClientesCredito(client, acesso("vendedor"))).toEqual({
      pendente: false,
      podeDecidir: false,
      etapasFluxo: null,
      clientes: [],
    });
  });
  it("vendedor não decide nem anexa já decidido; nenhuma RPC é chamada", async () => {
    const { client, rpc } = falso({ download: pdf });
    await expect(
      decidirAnalise(client, acesso("vendedor"), { id: ID, versao: 1, decisao: "aprovado" }),
    ).rejects.toThrow(/Só administração/);
    await expect(
      registrarAnalise(client, acesso("vendedor"), { ...entrada, decisao: "aprovado" }),
    ).rejects.toThrow(/Só administração/);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("registra quando os bytes conferem e descarta arquivo falso", async () => {
    const ok = falso({ download: pdf });
    await expect(registrarAnalise(ok.client, acesso("vendedor"), entrada)).resolves.toEqual({
      id: ID,
    });
    expect(ok.rpc).toHaveBeenCalledWith(
      "mimo_credito_registrar",
      expect.objectContaining({ _decisao: "aguardando_decisao", _ator: "u1", _empresa: "e1" }),
    );
    const html = new Blob([new TextEncoder().encode("<html>xxxxxxxxxxx")]);
    const falsoPdf = falso({ download: html });
    await expect(
      registrarAnalise(falsoPdf.client, acesso("gestor"), { ...entrada, tamanho: html.size }),
    ).rejects.toThrow(/PDF, JPG ou PNG/);
    expect(falsoPdf.remove).toHaveBeenCalled();
    expect(falsoPdf.rpc).not.toHaveBeenCalled();
  });
  it("não apaga o arquivo de uma análise que já existe quando a RPC falha", async () => {
    const f = falso({
      download: pdf,
      rpc: { error: { code: "23505", message: "duplicate key" } },
      existe: true,
    });
    await expect(registrarAnalise(f.client, acesso("gestor"), entrada)).rejects.toThrow(
      /já foi registrada/,
    );
    expect(f.remove).not.toHaveBeenCalled();
  });
  it("download só de análise visível pela RLS", async () => {
    const nada = falso({ select: { data: null, error: null } });
    await expect(
      urlArquivoAnalise(nada.client, nada.client, acesso("vendedor"), ID),
    ).rejects.toThrow(/não encontrado/);
    const ok = falso({
      select: {
        data: { arquivo_path: `e1/${CNPJ}/${ID}.pdf`, arquivo_nome: "c.pdf" },
        error: null,
      },
    });
    (ok.client as unknown as { from: () => { maybeSingle: unknown } }).from = () => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq"]) q[m] = () => q;
      q.maybeSingle = async () => ({
        data: { arquivo_path: `e1/${CNPJ}/${ID}.pdf`, arquivo_nome: "c.pdf" },
        error: null,
      });
      return q as { maybeSingle: unknown };
    };
    await expect(urlArquivoAnalise(ok.client, ok.client, acesso("vendedor"), ID)).resolves.toEqual({
      url: "https://exemplo.invalid/assinada",
    });
  });
  it("aceita o registro do painel com observação vazia", () => {
    expect(registrarAnaliseSchema.parse({ ...entrada, observacao: "  " }).observacao).toBeNull();
  });
});
