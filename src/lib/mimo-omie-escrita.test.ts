import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PedidoOmie } from "./mimo-omie";
import { diferencasAposCfop, payloadAlteracaoCfop } from "./mimo-omie-escrita";
import {
  aplicarCfopTesteMimo,
  autorizarTesteCfopMimo,
  statusOmieMimo,
} from "./mimo-omie.functions";

const f = vi.hoisted(() => ({
  acesso: vi.fn(),
  cfg: vi.fn(),
  consultar: vi.fn(),
  versao: vi.fn(),
  alterar: vi.fn(),
  ler: vi.fn(),
  teste: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let schema: { parse: (v: unknown) => unknown } | undefined;
    const builder = {
      middleware: () => builder,
      inputValidator: (v: typeof schema) => {
        schema = v;
        return builder;
      },
      handler:
        (fn: (args: { context: unknown; data: unknown }) => unknown) =>
        async (args: { context: unknown; data: unknown }) =>
          fn({ ...args, data: schema ? schema.parse(args.data) : args.data }),
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("./mimo-leads.server", () => ({ exigirMimo: f.acesso }));
vi.mock("./mimo-omie.server", () => ({
  configOmie: f.cfg,
  consultarPedidoOmie: f.consultar,
  versaoOmie: f.versao,
  alterarPedidoOmie: f.alterar,
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: f.rpc } }));

const empresaId = "10000000-0000-4000-8000-000000000001";
const usuarioId = "20000000-0000-4000-8000-000000000001";
const previaId = "30000000-0000-4000-8000-000000000001";
const hash = "a".repeat(64);
// Pedido inteiramente sintético, com os campos só de consulta que o ConsultarPedido devolve.
const pedido = (): PedidoOmie =>
  ({
    cabecalho: {
      codigo_pedido: 123,
      numero_pedido: "PV-1",
      codigo_cliente: 9,
      codigo_parcela: "000",
      etapa: "10",
      encerrado: "N",
      origem_pedido: "API",
    },
    infoCadastro: {
      faturado: "N",
      cancelado: "N",
      dAlt: "01/12/2026",
      hAlt: "10:00:00",
      uAlt: "A",
    },
    total_pedido: { valor_total_pedido: 200, valor_ir: 0 },
    lista_parcelas: { parcela: [{ numero_parcela: 1, valor: 200 }] },
    frete: { modalidade: "9" },
    det: [
      {
        ide: { codigo_item: 1, simples_nacional: "N", id_ordem_producao: 0, regra_impostos: 0 },
        produto: {
          cfop: "5.102",
          descricao: "Sintético A",
          codigo_produto: 77,
          quantidade: 2,
          valor_unitario: 50,
        },
        imposto: {
          icms: { aliq_icms: 18, cod_sit_trib_icms: "00", base_icms: 100 },
          icms_efet: { aliq_icms_efet: 0 },
          ibs_cbs: { cst_ibs_cbs: "000" },
          pis_padrao: { aliq_pis: 1.65 },
        },
        tributavel: { cUnidTrib: "UN", nQuantTrib: 2, cEanTrib: "", nValorUnitTrib: 50 },
      },
      {
        ide: { codigo_item: 2, simples_nacional: "N" },
        produto: {
          cfop: "5.102",
          descricao: "Sintético B",
          codigo_produto: 78,
          quantidade: 1,
          valor_unitario: 100,
        },
        imposto: { icms: { aliq_icms: 18, cod_sit_trib_icms: "00", base_icms: 100 } },
      },
    ],
  }) as unknown as PedidoOmie;
const mudancas = [{ itemId: 1, anterior: "5.102", novo: "6.102" }];
const comCfop = (base = pedido()) => {
  const p = structuredClone(base);
  p.det[0].produto.cfop = "6.102";
  return p;
};

describe("corpo da alteração e conferência", () => {
  it("envia todos os itens com os impostos como estão e sem os campos só de consulta", () => {
    const original = comCfop();
    const copia = structuredClone(original);
    const p = payloadAlteracaoCfop(original) as {
      cabecalho: Record<string, unknown>;
      det: Array<{
        ide: object;
        produto: { cfop: string };
        imposto: Record<string, unknown>;
        tributavel?: object;
      }>;
    } & Record<string, unknown>;
    expect(original).toEqual(copia);
    expect(p.cabecalho).toEqual({
      codigo_pedido: 123,
      codigo_cliente: 9,
      codigo_parcela: "000",
      etapa: "10",
    });
    expect(p).not.toHaveProperty("infoCadastro");
    expect(p).not.toHaveProperty("total_pedido");
    expect(p).not.toHaveProperty("lista_parcelas");
    expect(p.frete).toEqual({ modalidade: "9" });
    expect(p.det).toHaveLength(2);
    expect(p.det[0].ide).toEqual({ codigo_item: 1, simples_nacional: "N" });
    expect(p.det[0].produto.cfop).toBe("6.102");
    // ICMS e PIS vão inteiros; icms_efet e IBS/CBS (só consulta) ficam fora.
    expect(p.det[0].imposto).toEqual({
      icms: { aliq_icms: 18, cod_sit_trib_icms: "00", base_icms: 100 },
      pis_padrao: { aliq_pis: 1.65 },
    });
    expect(p.det[0].tributavel).toEqual({ cUnidTrib: "UN", nQuantTrib: 2, cEanTrib: "" });
    expect(p.det[1].imposto).toEqual(original.det[1].imposto);
    // Parcelas personalizadas ("999") são enviadas.
    const personalizado = comCfop();
    (personalizado.cabecalho as Record<string, unknown>).codigo_parcela = "999";
    expect(payloadAlteracaoCfop(personalizado)).toHaveProperty("lista_parcelas");
  });

  it("não acusa nada quando só o CFOP pedido mudou (o carimbo de alteração é ignorado)", () => {
    const depois = comCfop();
    Object.assign(depois.infoCadastro, { dAlt: "02/12/2026", hAlt: "11:00:00", uAlt: "API" });
    // O Omie devolve o CFOP com ou sem ponto.
    depois.det[0].produto.cfop = "6102";
    expect(diferencasAposCfop(pedido(), depois, mudancas)).toEqual([]);
  });

  it("lista alíquota zerada, campo removido, outro item alterado e CFOP não aplicado", () => {
    const depois = pedido();
    const icms = depois.det[0].imposto.icms as Record<string, unknown>;
    icms.aliq_icms = 0;
    delete icms.base_icms;
    depois.det[1].produto.cfop = "6.108";
    (
      depois as unknown as { total_pedido: { valor_total_pedido: number } }
    ).total_pedido.valor_total_pedido = 182;
    expect(diferencasAposCfop(pedido(), depois, mudancas)).toEqual([
      { caminho: "item 1.imposto.icms.aliq_icms", antes: "18", depois: "0" },
      { caminho: "item 1.imposto.icms.base_icms", antes: "100", depois: "(ausente)" },
      { caminho: "item 1.produto.cfop (CFOP não aplicado)", antes: "5.102", depois: "5.102" },
      { caminho: "item 2.produto.cfop", antes: "5.102", depois: "6.108" },
      { caminho: "total_pedido.valor_total_pedido", antes: "200", depois: "182" },
    ]);
  });
});

describe("alteração real no pedido de teste", () => {
  const consulta = (linha: unknown) => {
    const q = {
      select: () => q,
      eq: () => q,
      single: f.ler,
      maybeSingle: f.teste,
      limit: async () => ({ error: null }),
    };
    void linha;
    return q;
  };
  const context = { userId: usuarioId, supabase: { from: consulta } };
  const chamar = (fn: unknown, data?: unknown) =>
    (fn as (a: { context: typeof context; data?: unknown }) => Promise<unknown>)({ context, data });
  const rpcs = () => f.rpc.mock.calls.map((c) => c[0]);

  beforeEach(() => {
    vi.resetAllMocks();
    f.acesso.mockResolvedValue({ empresaId, papel: "gestor", usuarioId });
    f.cfg.mockReturnValue({
      empresaId,
      appKey: "app-sintetico",
      secret: "segredo-sintetico",
      modo: "simulacao",
    });
    f.consultar.mockResolvedValue(pedido());
    f.versao.mockResolvedValue(hash);
    f.ler.mockResolvedValue({
      data: { id: previaId, pedido_id: 123, versao: hash, estado: "previa", mudancas },
      error: null,
    });
    f.rpc.mockImplementation(async (nome: string) => ({
      data: nome === "mimo_omie_escrita_reservar" ? "reservada" : true,
      error: null,
    }));
    f.alterar.mockResolvedValue({ tipo: "ok" });
  });

  it("reserva antes de enviar, envia uma vez e confirma que só o CFOP mudou", async () => {
    f.consultar.mockResolvedValueOnce(pedido()).mockResolvedValueOnce(comCfop());
    const r = (await chamar(aplicarCfopTesteMimo, { previaId, confirmar: true })) as {
      resultado: string;
      diferencas: unknown[];
    };
    expect(r).toMatchObject({ resultado: "aplicada", diferencas: [] });
    expect(rpcs()).toEqual(["mimo_omie_escrita_reservar", "mimo_omie_escrita_concluir"]);
    expect(f.rpc.mock.invocationCallOrder[0]).toBeLessThan(f.alterar.mock.invocationCallOrder[0]);
    expect(f.alterar).toHaveBeenCalledTimes(1);
    const [, id, payload] = f.alterar.mock.calls[0];
    expect(id).toBe(123);
    expect(payload.det[0].produto.cfop).toBe("6.102");
    expect(payload.det[0].imposto.icms).toEqual({
      aliq_icms: 18,
      cod_sit_trib_icms: "00",
      base_icms: 100,
    });
    expect(payload).not.toHaveProperty("infoCadastro");
    expect(f.rpc.mock.calls[1][1]).toMatchObject({ p_resultado: "aplicada", p_detalhe: [] });
  });

  it.each(["nao_autorizado", "teste_usado", "autorizacao_expirada", "obsoleta"])(
    "não envia nada quando a reserva responde %s",
    async (motivo) => {
      f.rpc.mockResolvedValue({ data: motivo, error: null });
      await expect(chamar(aplicarCfopTesteMimo, { previaId, confirmar: true })).rejects.toThrow();
      expect(f.alterar).not.toHaveBeenCalled();
    },
  );

  it("não envia quando o pedido mudou, a prévia já foi usada ou a reserva falha", async () => {
    f.versao.mockResolvedValueOnce("b".repeat(64));
    await expect(chamar(aplicarCfopTesteMimo, { previaId, confirmar: true })).rejects.toThrow(
      /mudou no OMIE/,
    );
    f.ler.mockResolvedValueOnce({
      data: { id: previaId, pedido_id: 123, versao: hash, estado: "simulada", mudancas },
      error: null,
    });
    await expect(chamar(aplicarCfopTesteMimo, { previaId, confirmar: true })).rejects.toThrow(
      /já foi usada/,
    );
    f.rpc.mockResolvedValueOnce({ data: null, error: { message: "x" } });
    await expect(chamar(aplicarCfopTesteMimo, { previaId, confirmar: true })).rejects.toThrow(
      /Nada foi enviado/,
    );
    expect(f.alterar).not.toHaveBeenCalled();
    expect(f.rpc).toHaveBeenCalledTimes(1);
  });

  it("registra divergência com os campos que mudaram além do CFOP", async () => {
    const depois = comCfop();
    (depois.det[0].imposto.icms as Record<string, unknown>).aliq_icms = 0;
    f.consultar.mockResolvedValueOnce(pedido()).mockResolvedValueOnce(depois);
    const r = (await chamar(aplicarCfopTesteMimo, { previaId, confirmar: true })) as {
      resultado: string;
      diferencas: unknown[];
      mensagem: string;
    };
    expect(r.resultado).toBe("divergente");
    expect(r.diferencas).toEqual([
      { caminho: "item 1.imposto.icms.aliq_icms", antes: "18", depois: "0" },
    ]);
    expect(r.mensagem).toMatch(/outros campos do pedido também mudaram/);
    expect(f.rpc.mock.calls[1][1]).toMatchObject({ p_resultado: "divergente" });
  });

  it("recusa do Omie não grava nada; resposta ambígua ou conferência falha ficam como incertas, sem repetir", async () => {
    f.alterar.mockResolvedValueOnce({
      tipo: "recusada",
      mensagem: "Tag [x] não faz parte da estrutura.",
    });
    const recusada = (await chamar(aplicarCfopTesteMimo, { previaId, confirmar: true })) as {
      resultado: string;
      mensagem: string;
    };
    expect(recusada.resultado).toBe("recusada");
    expect(recusada.mensagem).toMatch(/Nada foi gravado.*Tag \[x\]/);
    expect(f.consultar).toHaveBeenCalledTimes(1);
    f.alterar.mockResolvedValueOnce({ tipo: "incerta" });
    expect(await chamar(aplicarCfopTesteMimo, { previaId, confirmar: true })).toMatchObject({
      resultado: "incerta",
    });
    f.consultar.mockResolvedValueOnce(pedido()).mockRejectedValueOnce(Error("rede"));
    expect(await chamar(aplicarCfopTesteMimo, { previaId, confirmar: true })).toMatchObject({
      resultado: "incerta",
    });
    expect(f.alterar).toHaveBeenCalledTimes(3);
  });

  it("só a administração autoriza o pedido de teste, e só pedido aberto", async () => {
    await expect(
      chamar(autorizarTesteCfopMimo, { pedidoId: 123, confirmacao: "AUTORIZO" }),
    ).rejects.toThrow(/Só a administração/);
    f.acesso.mockResolvedValue({ empresaId, papel: "administrador", usuarioId });
    await expect(
      chamar(autorizarTesteCfopMimo, { pedidoId: 123, confirmacao: "sim" }),
    ).rejects.toThrow();
    const faturado = pedido();
    faturado.infoCadastro.faturado = "S";
    f.consultar.mockResolvedValueOnce(faturado);
    await expect(
      chamar(autorizarTesteCfopMimo, { pedidoId: 123, confirmacao: "AUTORIZO" }),
    ).rejects.toThrow(/não faturado/);
    expect(f.rpc).not.toHaveBeenCalled();
    expect(
      await chamar(autorizarTesteCfopMimo, { pedidoId: 123, confirmacao: "AUTORIZO" }),
    ).toEqual({ pedidoId: 123 });
    expect(f.rpc).toHaveBeenCalledWith("mimo_omie_teste_autorizar", {
      p_empresa: empresaId,
      p_ator: usuarioId,
      p_pedido: 123,
    });
    f.rpc.mockResolvedValueOnce({ data: null, error: { message: "Teste ja utilizado" } });
    await expect(
      chamar(autorizarTesteCfopMimo, { pedidoId: 123, confirmacao: "AUTORIZO" }),
    ).rejects.toThrow(/já foi usado/);
  });

  it("o status informa o pedido de teste e o resultado gravado", async () => {
    f.teste.mockResolvedValue({ data: null });
    expect(await chamar(statusOmieMimo)).toMatchObject({
      disponivel: true,
      teste: null,
      administrador: false,
    });
    f.teste.mockResolvedValue({
      data: {
        pedido_id: 123,
        expira_em: "2999-01-01T00:00:00Z",
        reservado_em: null,
        resultado: null,
        detalhe: [],
      },
    });
    expect(await chamar(statusOmieMimo)).toMatchObject({
      mensagem: expect.stringContaining("pedido de teste 123"),
      teste: { pedidoId: 123, estado: "autorizado" },
    });
    f.teste.mockResolvedValue({
      data: {
        pedido_id: 123,
        expira_em: "2999-01-01T00:00:00Z",
        reservado_em: "2026-12-01T12:00:00Z",
        resultado: null,
        detalhe: [],
      },
    });
    expect(await chamar(statusOmieMimo)).toMatchObject({ teste: { estado: "em_andamento" } });
    f.teste.mockResolvedValue({
      data: {
        pedido_id: 123,
        expira_em: "2999-01-01T00:00:00Z",
        reservado_em: "2026-12-01T12:00:00Z",
        resultado: "divergente",
        detalhe: [{ caminho: "item 1.imposto.icms.aliq_icms", antes: "18", depois: "0" }],
      },
    });
    expect(await chamar(statusOmieMimo)).toMatchObject({
      teste: { estado: "divergente", detalhe: [{ caminho: "item 1.imposto.icms.aliq_icms" }] },
    });
  });
});
