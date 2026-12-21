import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  comAprovadoresVigentes,
  etapaParaDecidir,
  mensagemErroCredito,
  resumirClientes,
  salvarFluxoSchema,
  situacaoAnaliseSchema,
  situacaoEtapas,
  textoEtapaParada,
  type EtapaCopia,
  type EventoAnalise,
} from "./mimo-credito-historico";
import {
  decidirEtapa,
  fluxoCredito,
  historicoCliente,
  salvarFluxo,
  type AcessoCredito,
} from "./mimo-credito-historico.server";

// Somente dados sintéticos.
const CNPJ = "11222333000181";
const ID = "30000000-0000-4000-8000-000000000001";
const U = (n: number) => `20000000-0000-4000-8000-00000000000${n}`;
const ETAPAS: EtapaCopia[] = [
  { nome: "Administrativo", aprovadores: [{ id: U(1), nome: "Pessoa A" }] },
  {
    nome: "Diretoria",
    aprovadores: [
      { id: U(2), nome: "Pessoa B" },
      { id: U(3), nome: "Pessoa C" },
    ],
  },
];
const ev = (versao: number, etapa: number | null, r: EventoAnalise["etapa_resultado"]) => ({
  versao,
  etapa,
  etapa_resultado: r,
  ator_nome: `Ator ${versao}`,
  criado_em: `2026-12-0${versao}T10:00:00Z`,
  condicao: r === "aprovado_com_condicao" ? "Só boleto" : null,
});

describe("situação das etapas (mesma regra do banco)", () => {
  it("sem etapas não mostra nada", () => {
    expect(situacaoEtapas(null, [])).toEqual([]);
  });
  it("recém-anexada: parada na primeira, as outras pendentes", () => {
    const s = situacaoEtapas(ETAPAS, [ev(1, null, null)]);
    expect(s.map((x) => [x.status, x.atual])).toEqual([
      ["aguardando", true],
      ["pendente", false],
    ]);
    expect(s[1].aprovadores).toEqual(["Pessoa B", "Pessoa C"]);
  });
  it("primeira aprovada: parada na segunda", () => {
    const s = situacaoEtapas(ETAPAS, [ev(1, null, null), ev(2, 1, "aprovado_com_condicao")]);
    expect(s.map((x) => [x.status, x.atual, x.decididoPor, x.condicao])).toEqual([
      ["aprovado_com_condicao", false, "Ator 2", "Só boleto"],
      ["aguardando", true, null, null],
    ]);
  });
  it("negada na segunda fica nela; aprovada de novo, nenhuma atual", () => {
    const negada = [ev(1, null, null), ev(2, 1, "aprovado"), ev(3, 2, "negado")];
    expect(situacaoEtapas(ETAPAS, negada).map((x) => [x.status, x.atual])).toEqual([
      ["aprovado", false],
      ["negado", true],
    ]);
    const tudo = situacaoEtapas(ETAPAS, [...negada, ev(4, 2, "aprovado")]);
    expect(tudo.map((x) => [x.status, x.atual, x.decididoPor])).toEqual([
      ["aprovado", false, "Ator 2"],
      ["aprovado", false, "Ator 4"],
    ]);
  });
  it("ordem dos eventos não importa: vale a última versão de cada etapa", () => {
    const s = situacaoEtapas(ETAPAS, [ev(3, 1, "aprovado"), ev(2, 1, "negado")]);
    expect(s[0].status).toBe("aprovado");
  });
  it("só o aprovador da etapa da vez decide; com tudo aprovado, a última", () => {
    const parada1 = situacaoEtapas(ETAPAS, []);
    expect(etapaParaDecidir(ETAPAS, parada1, U(1))).toBe(1);
    expect(etapaParaDecidir(ETAPAS, parada1, U(2))).toBeNull();
    const tudo = situacaoEtapas(ETAPAS, [ev(2, 1, "aprovado"), ev(3, 2, "aprovado")]);
    expect(etapaParaDecidir(ETAPAS, tudo, U(3))).toBe(2);
    expect(etapaParaDecidir(ETAPAS, tudo, U(1))).toBeNull();
    expect(etapaParaDecidir(null, [], U(1))).toBeNull();
  });
  it("lista de clientes mostra onde está parada", () => {
    expect(textoEtapaParada(ETAPAS, 2)).toBe("Diretoria (Pessoa B, Pessoa C)");
    expect(textoEtapaParada(ETAPAS, null)).toBeNull();
    expect(textoEtapaParada(null, 1)).toBeNull();
    const linha = situacaoAnaliseSchema.parse({
      id: ID,
      documento: CNPJ,
      cliente_nome: "Mercado Sintético",
      arquivo_nome: "c.pdf",
      arquivo_mime: "application/pdf",
      arquivo_tamanho: 10,
      observacao: null,
      registrado_por_nome: "Pessoa",
      registrado_em: "2026-12-01T10:00:00Z",
      versao: 2,
      decisao: "aguardando_decisao",
      limite_centavos: null,
      condicao: null,
      decidido_por_nome: null,
      decidido_em: null,
      anulada_motivo: null,
      anulada_por_nome: null,
      anulada_em: null,
      etapas: ETAPAS,
      etapa_atual: 2,
    });
    expect(resumirClientes([linha])[0].ultima?.paradaEm).toBe("Diretoria (Pessoa B, Pessoa C)");
    // Antes da migração das etapas as colunas não vêm.
    const { etapas: _e, etapa_atual: _a, ...antiga } = linha;
    expect(situacaoAnaliseSchema.parse(antiga)).toMatchObject({ etapas: null, etapa_atual: null });
  });
});

describe("aprovadores em vigor (mesma regra do banco)", () => {
  const nova = [
    { nome: "Administrativo", aprovadores: [{ id: U(4), nome: "Pessoa D" }] },
    ETAPAS[1],
  ];
  it("mesmo número de etapas: usa os aprovadores do fluxo atual e mantém o nome da etapa", () => {
    const [a] = comAprovadoresVigentes([{ id: ID, etapas: ETAPAS }], nova);
    expect(a.etapas?.[0]).toEqual({ nome: "Administrativo", aprovadores: nova[0].aprovadores });
    expect(situacaoEtapas(a.etapas, [])[0].aprovadores).toEqual(["Pessoa D"]);
  });
  it("outro número de etapas, sem fluxo ou sem etapas: fica a cópia", () => {
    const x = [
      { id: ID, etapas: ETAPAS },
      { id: ID, etapas: null },
    ];
    expect(comAprovadoresVigentes(x, [nova[0]])).toEqual(x);
    expect(comAprovadoresVigentes(x, null)).toEqual(x);
    expect(comAprovadoresVigentes(x, nova)[1]).toEqual(x[1]);
  });
});

describe("fluxo de etapas", () => {
  it("valida nomes, aprovadores e limites antes de chamar o banco", () => {
    const ok = { nome: "Adm", aprovadores: [U(1)] };
    expect(salvarFluxoSchema.safeParse({ versao: 0, etapas: [] }).success).toBe(true);
    expect(salvarFluxoSchema.safeParse({ versao: 0, etapas: [ok] }).success).toBe(true);
    for (const etapas of [
      [ok, { ...ok, nome: " adm " }],
      [{ ...ok, aprovadores: [] }],
      [{ ...ok, nome: "A" }],
      Array.from({ length: 6 }, (_, i) => ({ ...ok, nome: `Etapa ${i}` })),
      [{ ...ok, aprovadores: ["não-uuid"] }],
    ])
      expect(salvarFluxoSchema.safeParse({ versao: 0, etapas }).success).toBe(false);
  });
  it("mensagens amigáveis para os erros novos", () => {
    expect(mensagemErroCredito("NAO_E_APROVADOR", "x")).toMatch(/não é aprovador/);
    expect(mensagemErroCredito("ETAPA_FORA_DE_ORDEM", "x")).toMatch(/não é a da vez/);
    expect(mensagemErroCredito("DECISAO_POR_ETAPAS", "x")).toMatch(/etapas de aprovação/);
  });
});

// Cliente Supabase falso: cada from() devolve a próxima resposta da fila.
function falso(respostas: Record<string, unknown[]>, rpcResp: unknown = { data: {}, error: null }) {
  const selects: string[] = [];
  const rpc = vi.fn(async () => rpcResp);
  const from = (tabela: string) => {
    const q: Record<string, unknown> = {};
    const prox = () => (respostas[tabela] ?? []).shift() ?? { data: null, error: null };
    q.select = (c: string) => {
      selects.push(`${tabela}:${c}`);
      return q;
    };
    for (const m of ["eq", "in", "order", "limit"]) q[m] = () => q;
    q.maybeSingle = async () => prox();
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve(prox()).then(ok);
    return q;
  };
  return { client: { from, rpc } as unknown as SupabaseClient, rpc, selects };
}
const acesso = (papel: AcessoCredito["papel"], usuarioId = U(1)): AcessoCredito => ({
  empresaId: "e1",
  papel,
  usuarioId,
});
const semColuna = { data: null, error: { code: "42703", message: "column etapas does not exist" } };
const semTabela = { data: null, error: { code: "PGRST205", message: "Could not find the table" } };

describe("servidor das etapas", () => {
  it("antes da migração das etapas o histórico continua funcionando", async () => {
    const linha = {
      id: ID,
      documento: CNPJ,
      cliente_nome: "Mercado Sintético",
      arquivo_nome: "c.pdf",
      arquivo_mime: "application/pdf",
      arquivo_tamanho: 10,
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
    };
    const f = falso({
      mimo_analises_credito_situacao: [semColuna, { data: [linha], error: null }],
      mimo_analises_credito_eventos: [semColuna, { data: [], error: null }],
      mimo_credito_fluxo: [semTabela],
    });
    const r = await historicoCliente(f.client, acesso("administrativo"), CNPJ);
    expect(r).toMatchObject({ pendente: false, etapasFluxo: null, usuarioId: U(1) });
    expect(r.pendente === false && r.analises[0].etapas).toBeNull();
    expect(f.selects.filter((s) => s.includes("etapa_"))).toHaveLength(2);
  });
  it("só aprovador da administração decide etapa; vendedor nem chega no banco", async () => {
    const f = falso({});
    const d = { id: ID, versao: 1, etapa: 1, resultado: "aprovado" as const };
    await expect(decidirEtapa(f.client, acesso("vendedor"), d)).rejects.toThrow(/do financeiro/);
    expect(f.rpc).not.toHaveBeenCalled();
    await decidirEtapa(f.client, acesso("administrativo"), { ...d, limite: 100000 });
    expect(f.rpc).toHaveBeenCalledWith(
      "mimo_credito_decidir_etapa",
      expect.objectContaining({ _ator: U(1), _etapa: 1, _resultado: "aprovado", _limite: 100000 }),
    );
    const erro = falso({}, { data: null, error: { message: "NAO_E_APROVADOR" } });
    await expect(decidirEtapa(erro.client, acesso("gestor"), d)).rejects.toThrow(/não é aprovador/);
  });
  it("só administração e gestão salvam o fluxo", async () => {
    const f = falso({});
    const dados = { versao: 0, etapas: [{ nome: "Adm", aprovadores: [U(1)] }] };
    await expect(salvarFluxo(f.client, acesso("administrativo"), dados)).rejects.toThrow(
      /Só administração e gestão/,
    );
    await salvarFluxo(f.client, acesso("gestor"), dados);
    expect(f.rpc).toHaveBeenCalledWith(
      "mimo_credito_fluxo_salvar",
      expect.objectContaining({ _versao: 0, _etapas: dados.etapas }),
    );
  });
  it("fluxo com nomes; candidatos só para quem edita", async () => {
    const fluxo = { versao: 3, etapas: [{ nome: "Diretoria", aprovadores: [U(2)] }] };
    const vend = falso({
      mimo_credito_fluxo: [{ data: fluxo, error: null }],
      profiles: [{ data: [{ id: U(2), nome: "Pessoa B" }], error: null }],
    });
    expect(await fluxoCredito(vend.client, vend.client, acesso("administrativo"))).toEqual({
      disponivel: true,
      podeEditar: false,
      versao: 3,
      etapas: [{ nome: "Diretoria", aprovadores: [{ id: U(2), nome: "Pessoa B" }] }],
      candidatos: [],
    });
    const adm = falso({
      mimo_credito_fluxo: [{ data: null, error: null }],
      empresa_membros: [{ data: [{ user_id: U(1), papel: "administrativo" }], error: null }],
      profiles: [{ data: [{ id: U(1), nome: " " }], error: null }],
    });
    expect(await fluxoCredito(adm.client, adm.client, acesso("administrador"))).toMatchObject({
      podeEditar: true,
      versao: 0,
      etapas: [],
      candidatos: [{ id: U(1), nome: "Membro MiMo", papel: "administrativo" }],
    });
    const antes = falso({ mimo_credito_fluxo: [semTabela] });
    expect(await fluxoCredito(antes.client, antes.client, acesso("gestor"))).toMatchObject({
      disponivel: false,
      podeEditar: true,
    });
  });
});
