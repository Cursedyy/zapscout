import { describe, expect, it } from "vitest";
import {
  CATALOGO,
  assinaturaFrete,
  calcularPedido,
  itemDeProduto,
  novoPedido,
  sugerirCaixas,
  type ItemPedido,
  type Pedido,
  type PedidoSalvo,
} from "@/lib/mimo-pedido";
import {
  bloqueiosDoPedido,
  cfopAmostra,
  clienteOmieDaReceita,
  codigoOmieDoItem,
  diasDaCondicao,
  montarPedidoOmie,
  parcelasOmie,
  repartir,
  suspeitoDeDuplicado,
  textoBonificacao,
  vendedorPorNome,
  type ContextoOmie,
  type ProdutoOmie,
} from "@/lib/mimo-omie-pedido";

const produto = (codigo: string) => {
  const p = CATALOGO.find((x) => x.codigo === codigo);
  if (!p) throw Error(codigo);
  return p;
};
function pronto(itens: ItemPedido[], extra: Partial<Pedido> = {}): Pedido {
  const volumes = sugerirCaixas(itens).map((v) => ({ ...v, confirmado: true }));
  const base: Pedido = {
    ...novoPedido(),
    itens,
    leadId: "00000000-0000-4000-8000-000000000001",
    cliente: "Empório Teste",
    destinoCep: "01001000",
    endereco: "Rua A, 1",
    volumes,
    fretePagador: "cliente",
    status: "confirmado",
    faturamento: {
      razaoSocial: "EMPORIO TESTE LTDA",
      cnpj: "11.222.333/0001-81",
      inscricaoEstadual: "123456789",
      email: "compras@exemplo.com.br",
      telefone: "(11) 98888-7777",
    },
    pagamento: {
      forma: "boleto",
      parcelas: 1,
      taxaBps: 0,
      diasBoleto: ["21", "28"],
      faturadoEm: null,
    },
    ...extra,
  };
  return {
    ...base,
    cotacoes: [
      {
        id: "c",
        modalidade: "Package",
        prazo: "3 dias",
        modo: "remessa",
        valor: 12345,
        valoresVolumes: {},
        assinatura: assinaturaFrete(base),
        registradaEm: new Date().toISOString(),
        oficial: true,
      },
    ],
    cotacaoId: "c",
  };
}
function salvo(documento: Pedido, numero = 52): PedidoSalvo {
  const t = calcularPedido(documento);
  return {
    id: "00000000-0000-4000-8000-000000000002",
    numero,
    versao: 3,
    empresa_id: "00000000-0000-4000-8000-000000000003",
    lead_id: "00000000-0000-4000-8000-000000000001",
    documento,
    pix: null,
    recebimentos: [],
    created_at: "2026-12-04T12:00:00Z",
    updated_at: "2026-12-04T12:00:00Z",
    total: t.total,
    produtos: t.produtos,
    frete: t.frete,
    status: documento.status,
  };
}
const CONDICOES = [
  { codigo: "000", descricao: "A Vista", parcelas: 1 },
  { codigo: "002", descricao: "2 Parcelas", parcelas: 2 },
  { codigo: "YAX", descricao: "21/28", parcelas: 2 },
  { codigo: "2VQ", descricao: "Para 35 dias", parcelas: 1 },
  { codigo: "KEL", descricao: "21/28/35/42", parcelas: 4 },
  { codigo: "999", descricao: "Informar o número de parcelas", parcelas: 999 },
];
const mapaProdutos = (codigos: string[]) =>
  new Map<string, ProdutoOmie>(
    codigos.map((c, i) => [
      c,
      { id: 1000 + i, codigo: c, descricao: `PRODUTO ${c}`, inativo: false },
    ]),
  );
const ctx = (extra: Partial<ContextoOmie> = {}): ContextoOmie => ({
  codigoCliente: 4242,
  produtos: mapaProdutos(["DP001", "DP002", "DP003", "UN004", "UN030"]),
  condicoes: CONDICOES,
  etapa: "50",
  contaCorrente: 777,
  vendedor: 99,
  hoje: "2026-12-04",
  ...extra,
});

describe("códigos do Omie", () => {
  it("display vira DP, unidade vira UN e caixa fica M", () => {
    expect(codigoOmieDoItem({ codigo: "M001", tipo: "display", unidade: "Display de 15" })).toBe(
      "DP001",
    );
    expect(codigoOmieDoItem({ codigo: "M004", tipo: "misturinha", unidade: "Unidade" })).toBe(
      "UN004",
    );
    expect(codigoOmieDoItem({ codigo: "M030", tipo: "outro", unidade: "Unidade" })).toBe("UN030");
    expect(codigoOmieDoItem({ codigo: "M020", tipo: "outro", unidade: "Caixa com 50" })).toBe(
      "M020",
    );
    expect(codigoOmieDoItem({ codigo: "BR:abc", tipo: "outro", unidade: "Un" })).toBeNull();
  });
  it("lê os dias das condições de parcela do Omie", () => {
    expect(diasDaCondicao("21/28")).toEqual([21, 28]);
    expect(diasDaCondicao("Para 35 dias")).toEqual([35]);
    expect(diasDaCondicao("A Vista")).toEqual([0]);
    expect(diasDaCondicao("A Vista/30")).toEqual([0, 30]);
    expect(diasDaCondicao("2 Parcelas")).toBeNull();
  });
  it("acha o vendedor pelo nome mais completo e não chuta empate", () => {
    const v = [
      { codigo: 1, nome: "JOAO" },
      { codigo: 2, nome: "JOAO SILVA" },
      { codigo: 3, nome: "CARLOS" },
      { codigo: 4, nome: "Lúcia Prado" },
    ];
    expect(vendedorPorNome("João Silva", v)).toBe(2);
    expect(vendedorPorNome("João Pereira", v)).toBe(1);
    expect(vendedorPorNome("Carlos Souza", v)).toBe(3);
    expect(vendedorPorNome("lucia prado", v)).toBe(4);
    expect(vendedorPorNome("Ana", v)).toBeNull();
    expect(vendedorPorNome(null, v)).toBeNull();
  });
  it("reparte centavos sem sobra", () => {
    expect(repartir(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(repartir(0, [5, 5])).toEqual([0, 0]);
  });
});

describe("pedido no Omie", () => {
  const vendidos = () => [itemDeProduto(produto("M001"), 6), itemDeProduto(produto("M004"), 8)];
  it("boleto 21/28 usa a condição cadastrada e o frete vai na modalidade 0", () => {
    const p = salvo(pronto(vendidos()));
    const { payload, resumo } = montarPedidoOmie(p, ctx());
    expect(payload.cabecalho).toMatchObject({
      codigo_pedido_integracao: "MIMO-52",
      codigo_cliente: 4242,
      etapa: "50",
      codigo_parcela: "YAX",
      data_previsao: "04/12/2026",
      quantidade_itens: 2,
    });
    expect(payload).not.toHaveProperty("lista_parcelas");
    expect(payload.frete).toMatchObject({
      modalidade: "0",
      valor_frete: 123.45,
      especie_volumes: "CAIXA",
    });
    expect(payload.informacoes_adicionais).toMatchObject({
      codigo_categoria: "1.01.01",
      codigo_conta_corrente: 777,
      consumidor_final: "N",
      codVend: 99,
      utilizar_emails: "compras@exemplo.com.br",
      enviar_email: "N",
    });
    expect(
      payload.det.map((d) => [
        d.produto.codigo_produto,
        d.produto.quantidade,
        d.produto.valor_unitario,
      ]),
    ).toEqual([
      [1000, 6, 56.7],
      [1003, 8, 10.17],
    ]);
    expect(resumo.total).toBe(p.total);
    expect(payload.observacoes.obs_venda).toContain("Pedido #52 do painel MiMo.");
  });
  it("brinde vai no mesmo pedido com desconto de 100% e o texto padrão da nota", () => {
    const brinde = { ...itemDeProduto(produto("M002"), 1, true) };
    const p = salvo(pronto([...vendidos(), brinde]));
    const { payload, resumo } = montarPedidoOmie(p, ctx());
    const linha = payload.det[2]!;
    expect(linha.produto).toMatchObject({
      codigo_produto: 1001,
      quantidade: 1,
      valor_unitario: 59.1,
      valor_desconto: 59.1,
    });
    expect(resumo.linhas[2]).toMatchObject({ brinde: true, total: 0 });
    expect(payload.informacoes_adicionais.dados_adicionais_nf).toBe(
      "***NESTE PEDIDO CONSTA COMO BRINDE/BONIFICAÇÃO 1 DISPLAY DE BARRAS DE MAÇÃ E MAMÃO QUE JÁ ESTÁ ADICIONADO NA DESCRIÇÃO DOS PRODUTOS E O DESCONTO FOI INSERIDO NA NOTA FISCAL***",
    );
  });
  it("brinde enviado à parte entra só no texto", () => {
    const airFryer: ItemPedido = {
      id: "af",
      codigo: "BR:air",
      nome: "Air Fryer",
      unidade: "Un",
      tipo: "outro",
      quantidade: 1,
      precoOriginal: 0,
      precoNegociado: 0,
      desconto: { modo: "percentual", valor: 0 },
      brinde: true,
      custoInterno: null,
      pesoG: 4000,
      envioSeparado: true,
    };
    const texto = textoBonificacao([
      ...vendidos(),
      { ...itemDeProduto(produto("M003"), 2, true) },
      airFryer,
    ]);
    expect(texto).toContain("2 DISPLAY DE BARRAS DE TÂMARA E MAÇÃ");
    expect(texto).toContain(
      "**CONSTA TAMBÉM COMO BRINDE/BONIFICAÇÃO 1 AIR FRYER QUE SERÁ ENCAMINHADO SEPARADAMENTE**",
    );
    const p = salvo(pronto([...vendidos(), airFryer]));
    expect(montarPedidoOmie(p, ctx()).payload.det).toHaveLength(2);
  });
  it("desconto geral do Pix é repartido nos itens e a soma bate centavo a centavo", () => {
    const doc = pronto(vendidos(), {
      pagamento: { forma: "pix", parcelas: 1, taxaBps: 0, diasBoleto: ["14"], faturadoEm: null },
      descontoGeral: { modo: "percentual", valor: 500 },
    });
    const p = salvo(doc);
    const { payload, resumo } = montarPedidoOmie(p, ctx());
    expect(payload.cabecalho.codigo_parcela).toBe("000");
    const liquido = payload.det.reduce(
      (s, d) =>
        s +
        Math.round(d.produto.valor_unitario * 100) * d.produto.quantidade -
        Math.round(d.produto.valor_desconto * 100),
      0,
    );
    expect(liquido).toBe(p.produtos);
    expect(resumo.produtos + resumo.frete).toBe(p.total);
  });
  it("boleto com entrada ou sem condição cadastrada manda a lista de parcelas", () => {
    const comEntrada = salvo(
      pronto(vendidos(), {
        pagamento: {
          forma: "boleto",
          parcelas: 1,
          taxaBps: 0,
          diasBoleto: ["21", "28"],
          faturadoEm: null,
          entrada: 10000,
        },
      }),
    );
    const r = parcelasOmie(comEntrada, CONDICOES, "2026-12-04");
    expect(r.codigo).toBe("999");
    expect(r.lista!.map((p) => [p.dias, p.vencimento])).toEqual([
      [0, "2026-12-04"],
      [21, "2026-12-25"],
      [28, "2027-01-01"],
    ]);
    expect(r.lista!.reduce((s, p) => s + p.valor, 0)).toBe(comEntrada.total);
    const { payload } = montarPedidoOmie(comEntrada, ctx());
    const lista = (payload as { lista_parcelas?: { parcela: Array<{ percentual: number }> } })
      .lista_parcelas!.parcela;
    expect(Math.round(lista.reduce((s, p) => s + p.percentual, 0) * 100)).toBe(10000);
    expect(payload.cabecalho).toMatchObject({ codigo_parcela: "999", qtde_parcelas: 3 });
    const semCondicao = salvo(
      pronto(vendidos(), {
        pagamento: {
          forma: "boleto",
          parcelas: 1,
          taxaBps: 0,
          diasBoleto: ["15", "45"],
          faturadoEm: null,
        },
      }),
    );
    expect(parcelasOmie(semCondicao, CONDICOES, "2026-12-04").codigo).toBe("999");
  });
  it("sem inscrição estadual vai como consumidor final", () => {
    const doc = pronto(vendidos());
    const p = salvo({ ...doc, faturamento: { ...doc.faturamento, inscricaoEstadual: "ISENTO" } });
    expect(montarPedidoOmie(p, ctx()).payload.informacoes_adicionais.consumidor_final).toBe("S");
  });
  it("bloqueia o que não dá para lançar sozinho", () => {
    const doc = pronto(vendidos());
    expect(bloqueiosDoPedido(salvo({ ...doc, status: "rascunho" }))[0]).toContain("confirmados");
    // Já faturado no painel também vai (pedido do usuário, 04/12/2026); cancelado não.
    for (const status of ["faturado", "enviado", "entregue"] as const)
      expect(bloqueiosDoPedido(salvo({ ...doc, status })).join()).not.toContain("vão para o Omie");
    expect(bloqueiosDoPedido(salvo({ ...doc, status: "cancelado" })).join()).toContain(
      "vão para o Omie",
    );
    // Amostra vai ao Omie com CFOP de amostra (pedido do usuário, 15/12/2026).
    expect(bloqueiosDoPedido(salvo({ ...doc, amostra: true }))).toEqual([]);
    expect(
      bloqueiosDoPedido(salvo({ ...doc, faturamento: { ...doc.faturamento, cnpj: "" } })).join(),
    ).toContain("CNPJ");
    const cartao = salvo(
      pronto(vendidos(), {
        pagamento: {
          forma: "cartao",
          parcelas: 6,
          taxaBps: 368,
          diasBoleto: ["14"],
          faturadoEm: null,
        },
      }),
    );
    expect(bloqueiosDoPedido(cartao).join()).toContain("acréscimo");
    const semCodigo = { ...itemDeProduto(produto("M004"), 1), codigo: "X1" };
    expect(bloqueiosDoPedido(salvo(pronto([semCodigo]))).join()).toContain("não corresponde");
    expect(() => montarPedidoOmie(salvo(doc), ctx({ produtos: mapaProdutos(["DP001"]) }))).toThrow(
      "UN004",
    );
  });
});

describe("amostra no Omie", () => {
  const itens = () => [itemDeProduto(produto("M001"), 2), itemDeProduto(produto("M004"), 3)];
  it("CFOP 5.911 no RS e 6.911 fora, em todos os itens, com a categoria de amostra", () => {
    expect(cfopAmostra("rs")).toBe("5.911");
    expect(cfopAmostra("SP")).toBe("6.911");
    expect(cfopAmostra("")).toBeNull();
    const p = salvo(pronto(itens(), { amostra: true }));
    const fora = montarPedidoOmie(p, ctx({ ufCliente: "SC", categoriaAmostra: "1.01.09" }));
    expect(fora.payload.det.map((d) => d.produto.cfop)).toEqual(["6.911", "6.911"]);
    expect(fora.payload.informacoes_adicionais.codigo_categoria).toBe("1.01.09");
    expect(fora.payload.informacoes_adicionais.dados_adicionais_nf).toContain(
      "REMESSA DE AMOSTRA GRÁTIS (CFOP 6.911)",
    );
    expect(fora.resumo.amostra).toEqual({ cfop: "6.911", categoria: "1.01.09" });
    const dentro = montarPedidoOmie(p, ctx({ ufCliente: "RS" }));
    expect(dentro.payload.det.every((d) => d.produto.cfop === "5.911")).toBe(true);
    // Sem categoria de amostra no Omie, vai na de venda.
    expect(dentro.payload.informacoes_adicionais.codigo_categoria).toBe("1.01.01");
  });
  it("sem UF do cliente não monta; venda normal não leva CFOP", () => {
    const p = salvo(pronto(itens(), { amostra: true }));
    expect(() => montarPedidoOmie(p, ctx({ ufCliente: null }))).toThrow("UF do cliente");
    const venda = montarPedidoOmie(salvo(pronto(itens())), ctx({ ufCliente: "SP" }));
    expect(venda.payload.det.some((d) => "cfop" in d.produto)).toBe(false);
    expect(venda.resumo.amostra).toBeNull();
  });
  it("amostra toda bonificada pode ir; venda toda bonificada não", () => {
    const brindes = [itemDeProduto(produto("M001"), 1, true)];
    expect(bloqueiosDoPedido(salvo(pronto(brindes, { amostra: true })))).toEqual([]);
    expect(bloqueiosDoPedido(salvo(pronto(brindes))).join()).toContain("produto vendido");
  });
});

describe("cliente novo no Omie", () => {
  it("usa a Receita para o endereço e o pedido para IE, e-mail e telefone", () => {
    const c = clienteOmieDaReceita(
      {
        cnpj: "11222333000181",
        razaoSocial: "EMPORIO TESTE LTDA",
        nomeFantasia: "",
        endereco: {
          logradouro: "RUA A",
          numero: "",
          complemento: "",
          bairro: "CENTRO",
          municipio: "Passos",
          uf: "MG",
          cep: "37900001",
        },
        telefone: "3533334444",
        email: "",
      },
      {
        inscricaoEstadual: "001.234.567",
        email: "nf@exemplo.com.br",
        telefone: "+55 (11) 98888-7777",
      },
      52,
    );
    expect(c).toMatchObject({
      codigo_cliente_integracao: "MIMO-11222333000181",
      nome_fantasia: "EMPORIO TESTE LTDA",
      endereco_numero: "S/N",
      cidade: "PASSOS (MG)",
      estado: "MG",
      inscricao_estadual: "001234567",
      contribuinte: "S",
      email: "nf@exemplo.com.br",
      telefone1_ddd: "11",
      telefone1_numero: "988887777",
    });
  });
});

describe("pedido já lançado à mão", () => {
  it("marca pedido em aberto ou de mesmo valor que não veio do painel", () => {
    const base = { faturado: true, total: 1000, integracao: "" };
    expect(suspeitoDeDuplicado({ ...base, faturado: false }, 5000)).toBe(true);
    expect(suspeitoDeDuplicado(base, 1000)).toBe(true);
    expect(suspeitoDeDuplicado(base, 5000)).toBe(false);
    expect(suspeitoDeDuplicado({ ...base, faturado: false, integracao: "MIMO-40" }, 1000)).toBe(
      false,
    );
  });
});
