import { z } from "zod";
import {
  avaliarVolume,
  calcularPedido,
  contaNasVendas,
  descontar,
  ehEnvioSeparado,
  volumesRemessaPrincipal,
  type ItemPedido,
  type PedidoSalvo,
} from "./mimo-pedido";

/**
 * Envio do pedido confirmado do painel para os Pedidos de Venda do Omie (etapa "Faturar"), no mesmo
 * formato que a equipe lança à mão (conferido em 106 pedidos reais de 16/11 a 04/12/2026):
 * - produtos pelos códigos do Omie: display DP0xx, unidade UN0xx, caixa M0xx (o painel usa M0xx);
 * - brinde/bonificação no mesmo pedido, mesmo código, com desconto de 100% e o texto padrão na
 *   observação da NF; brinde enviado à parte (Air Fryer etc.) só no texto;
 * - categoria 1.01.01 (Venda de Mercadoria Fabricadas), conta Omie.CASH, frete na modalidade 0
 *   com o valor cobrado do cliente, condição de parcelas cadastrada no Omie (ex.: "21/28").
 * Módulo puro: sem rede. O servidor busca os cadastros do Omie e chama montarPedidoOmie.
 */

export const CATEGORIA_VENDA_OMIE = "1.01.01";

/**
 * Pedido de amostra (documento.amostra, pedido do usuário em 15/12/2026): vai ao Omie como remessa
 * de amostra grátis, com o CFOP de cada item trocado para 5.911 (cliente no RS, mesmo estado da
 * MiMo) ou 6.911 (outro estado), pela UF do cadastro do cliente. Itens, valores e pagamento seguem
 * o pedido do painel. A categoria é a do Omie com "amostra" no nome; sem ela, a de venda, com aviso.
 * O pedido entra na etapa Faturar: o financeiro confere antes de emitir a nota.
 */
export const UF_ORIGEM_MIMO = "RS";
export function cfopAmostra(uf: string | null | undefined) {
  const u = (uf ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(u)) return null;
  return u === UF_ORIGEM_MIMO ? "5.911" : "6.911";
}
export const textoAmostra = (cfop: string) => `REMESSA DE AMOSTRA GRÁTIS (CFOP ${cfop}).`;
export const CONTA_CORRENTE_OMIE = "Omie.CASH";
export const ETAPA_FATURAR_OMIE = "faturar";

export const enviarPedidoOmieSchema = z
  .object({
    id: z.string().uuid(),
    versao: z.number().int().positive(),
    /** Código do vendedor no Omie; null = sem vendedor. */
    vendedor: z.number().int().positive().nullable(),
    /** Marcado na tela quando o cliente já tem pedido em aberto (ou de mesmo valor) no Omie. */
    conferido: z.boolean().optional(),
    confirmar: z.literal(true),
  })
  .strict();
export const previaPedidoOmieSchema = z
  .object({ id: z.string().uuid(), versao: z.number().int().positive() })
  .strict();

/** Código de integração do pedido no Omie: impede pedido repetido para o mesmo número do painel. */
export const integracaoPedidoOmie = (numero: number) => `MIMO-${numero}`;
export const integracaoClienteOmie = (documento: string) => `MIMO-${documento}`;

export const apenasDigitos = (v: string) => v.replace(/\D/g, "");

/** Dias para trás em que se procura pedido do mesmo cliente já lançado à mão no Omie. */
export const DIAS_PEDIDOS_CLIENTE = 60;

/**
 * Pedido do cliente que pode ser este mesmo pedido lançado à mão: não veio do painel (sem MIMO-) e
 * ainda não foi faturado ou tem o mesmo total. A equipe confere antes de criar outro.
 */
export function suspeitoDeDuplicado(
  p: { faturado: boolean; total: number; integracao: string },
  totalPainel: number,
) {
  return !p.integracao.startsWith("MIMO-") && (!p.faturado || p.total === totalPainel);
}

/** Código do produto no Omie a partir do item do painel (M0xx). null = sem código correspondente. */
export function codigoOmieDoItem(item: Pick<ItemPedido, "codigo" | "tipo" | "unidade">) {
  const m = /^M(\d{3})$/i.exec(item.codigo.trim());
  if (!m) return null;
  if (item.tipo === "display") return `DP${m[1]}`;
  if (/\b(caixa|cx)\b/i.test(item.unidade)) return `M${m[1]}`;
  return `UN${m[1]}`;
}

export type ProdutoOmie = { id: number; codigo: string; descricao: string; inativo: boolean };
export type CondicaoParcelaOmie = { codigo: string; descricao: string; parcelas: number };
export type VendedorOmie = { codigo: number; nome: string };

/** "21/28" -> [21,28]; "Para 35 dias" -> [35]; "A Vista" -> [0]; "A Vista/30" -> [0,30]. */
export function diasDaCondicao(descricao: string): number[] | null {
  const t = descricao.trim().toLowerCase();
  const para = /^para (\d{1,3}) dias$/.exec(t);
  if (para) return [Number(para[1])];
  const partes = t.split("/").map((p) => p.trim());
  if (!partes.length) return null;
  const dias = partes.map((p) =>
    p === "a vista" || p === "à vista" ? 0 : /^\d{1,3}$/.test(p) ? Number(p) : NaN,
  );
  return dias.every(Number.isInteger) ? dias : null;
}

const semAcento = (v: string) =>
  v.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

/**
 * Vendedor do Omie pelo nome do responsável do pedido: todas as palavras do nome no Omie precisam
 * estar no nome do painel; vence o nome mais completo. Empate = nenhum (a tela deixa escolher).
 */
export function vendedorPorNome(nome: string | null, vendedores: VendedorOmie[]) {
  if (!nome?.trim()) return null;
  const palavras = new Set(semAcento(nome).split(" "));
  const candidatos = vendedores
    .map((v) => ({ v, partes: semAcento(v.nome).split(" ").filter(Boolean) }))
    .filter((c) => c.partes.length && c.partes.every((p) => palavras.has(p)));
  const maior = Math.max(0, ...candidatos.map((c) => c.partes.length));
  const melhores = candidatos.filter((c) => c.partes.length === maior);
  return melhores.length === 1 ? melhores[0]!.v.codigo : null;
}

const reais = (centavos: number) => Math.round(centavos) / 100;
const dataBr = (iso: string) => iso.split("-").reverse().join("/");
function somarDias(iso: string, dias: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Reparte `total` em partes proporcionais a `pesos` (maiores restos), somando exatamente `total`. */
export function repartir(total: number, pesos: number[]) {
  const soma = pesos.reduce((s, p) => s + p, 0);
  if (!soma) return pesos.map(() => 0);
  const brutas = pesos.map((p) => (total * p) / soma);
  const partes = brutas.map(Math.floor);
  let resto = total - partes.reduce((s, p) => s + p, 0);
  const ordem = brutas.map((b, i) => [b - Math.floor(b), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of ordem) {
    if (resto <= 0) break;
    partes[i]! += 1;
    resto -= 1;
  }
  return partes;
}

const QUANTIDADE_TEXTO = (n: number, unidade: string) => `${n} ${unidade}`;
function descricaoBrinde(i: ItemPedido) {
  const unidade = i.tipo === "display" ? "DISPLAY DE" : "";
  const nome = i.nome
    .trim()
    .toUpperCase()
    .replace(/^BARRINHA /, "BARRAS DE ");
  return QUANTIDADE_TEXTO(i.quantidade, [unidade, nome].filter(Boolean).join(" "));
}

/** Texto da observação da NF no padrão da equipe. Vazio quando não há brinde. */
export function textoBonificacao(itens: ItemPedido[]) {
  const naNota = itens.filter((i) => i.brinde && !ehEnvioSeparado(i));
  const separados = itens.filter((i) => ehEnvioSeparado(i));
  const juntar = (l: string[]) =>
    l.length <= 1 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} E ${l[l.length - 1]}`;
  const partes: string[] = [];
  if (naNota.length)
    partes.push(
      `***NESTE PEDIDO CONSTA COMO BRINDE/BONIFICAÇÃO ${juntar(naNota.map(descricaoBrinde))} QUE JÁ ESTÁ ADICIONADO NA DESCRIÇÃO DOS PRODUTOS E O DESCONTO FOI INSERIDO NA NOTA FISCAL***`,
    );
  if (separados.length)
    partes.push(
      `**${naNota.length ? "CONSTA TAMBÉM" : "NESTE PEDIDO CONSTA"} COMO BRINDE/BONIFICAÇÃO ${juntar(separados.map((i) => QUANTIDADE_TEXTO(i.quantidade, i.nome.trim().toUpperCase())))} QUE SERÁ ENCAMINHADO SEPARADAMENTE**`,
    );
  return partes.join("");
}

/** Estados que podem ir ao Omie: confirmado e, a pedido do usuário (04/12/2026), também os já faturados no painel. */
export const ESTADOS_ENVIO_OMIE: readonly PedidoSalvo["status"][] = [
  "confirmado",
  "faturado",
  "enviado",
  "entregue",
];

/** Problemas que impedem o envio, antes de consultar o Omie. */
export function bloqueiosDoPedido(pedido: PedidoSalvo) {
  const d = pedido.documento;
  const erros: string[] = [];
  if (!ESTADOS_ENVIO_OMIE.includes(pedido.status) || d.status !== pedido.status)
    erros.push("Só pedidos confirmados, faturados, enviados ou entregues vão para o Omie.");
  const amostra = !contaNasVendas(d.amostra);
  const documento = apenasDigitos(d.faturamento.cnpj);
  if (documento.length !== 14 && documento.length !== 11)
    erros.push(
      "Preencha o CNPJ ou CPF de faturamento no pedido (Tira-pedido > Dados de faturamento).",
    );
  let totais: ReturnType<typeof calcularPedido> | null = null;
  try {
    totais = calcularPedido(d);
  } catch (e) {
    erros.push(e instanceof Error ? e.message : "Totais do pedido inválidos.");
  }
  if (totais && (totais.total !== pedido.total || totais.produtos !== pedido.produtos))
    erros.push("Os totais gravados do pedido não conferem. Abra e salve o pedido de novo.");
  if (totais && totais.brutoProdutos !== totais.produtos)
    erros.push(
      "Cartão com acréscimo da maquininha (acima de 3x): o acréscimo não tem campo próprio no Omie e fica para lançar à mão.",
    );
  // Amostra pode ser toda bonificada; precisa só de algum item na nota.
  if (amostra ? !d.itens.some((i) => !ehEnvioSeparado(i)) : !d.itens.some((i) => !i.brinde))
    erros.push(
      amostra ? "A amostra não tem produto para a nota." : "O pedido não tem produto vendido.",
    );
  for (const i of d.itens) {
    if (ehEnvioSeparado(i)) continue;
    if (!codigoOmieDoItem(i))
      erros.push(
        `${i.nome}: o código ${i.codigo || "(vazio)"} não corresponde a um produto do Omie.`,
      );
  }
  return erros;
}

export type ParcelasOmie = {
  codigo: string;
  descricao: string;
  lista: Array<{ numero: number; dias: number; vencimento: string; valor: number }> | null;
};

/**
 * Condição de pagamento: Pix e cartão = "A Vista"; boleto = a condição do Omie com os mesmos dias
 * ("21/28"). Com entrada, frete pago antes ou dias sem condição cadastrada, vai a lista de parcelas
 * ("999", com as datas a partir de hoje; o Omie refaz pela data da nota ao faturar).
 */
export function parcelasOmie(
  pedido: PedidoSalvo,
  condicoes: CondicaoParcelaOmie[],
  hoje: string,
): ParcelasOmie {
  const d = pedido.documento;
  const t = calcularPedido(d);
  const porDias = (dias: number[]) =>
    condicoes.find((c) => {
      const lista = diasDaCondicao(c.descricao);
      return lista && lista.length === dias.length && lista.every((v, i) => v === dias[i]);
    });
  if (d.pagamento.forma !== "boleto") {
    const vista = porDias([0]);
    if (!vista) throw Error('A condição "A Vista" não foi encontrada no Omie.');
    return { codigo: vista.codigo, descricao: vista.descricao, lista: null };
  }
  const dias = d.pagamento.diasBoleto.map(Number);
  const cadastrada = porDias(dias);
  if (cadastrada && !t.entrada && !t.freteAntecipado)
    return { codigo: cadastrada.codigo, descricao: cadastrada.descricao, lista: null };
  const antes = t.entrada + t.freteAntecipado;
  const lista = [
    ...(antes ? [{ dias: 0, valor: antes }] : []),
    ...t.parcelas.map((valor, i) => ({ dias: dias[i]!, valor })),
  ].map((p, i) => ({ numero: i + 1, ...p, vencimento: somarDias(hoje, p.dias) }));
  return {
    codigo: "999",
    descricao: lista.map((p) => (p.dias ? String(p.dias) : "à vista")).join("/"),
    lista,
  };
}

export type ClienteOmieResolvido =
  | { tipo: "existente"; codigo: number; razaoSocial: string; uf: string | null }
  | { tipo: "novo"; razaoSocial: string; cidade: string; uf: string };

export type ContextoOmie = {
  codigoCliente: number;
  produtos: Map<string, ProdutoOmie>;
  condicoes: CondicaoParcelaOmie[];
  etapa: string;
  contaCorrente: number;
  vendedor: number | null;
  /** UF do cadastro do cliente (Omie ou Receita): escolhe o CFOP da amostra. */
  ufCliente?: string | null;
  /** Categoria do Omie para amostras (com "amostra" no nome); null = a de venda. */
  categoriaAmostra?: string | null;
  /** AAAA-MM-DD (fuso de São Paulo). */
  hoje: string;
};

export type LinhaPrevia = {
  codigo: string;
  descricao: string;
  quantidade: number;
  unitario: number;
  desconto: number;
  total: number;
  brinde: boolean;
};

/** Monta o corpo do IncluirPedido e o resumo mostrado antes do envio. */
export function montarPedidoOmie(pedido: PedidoSalvo, ctx: ContextoOmie) {
  const bloqueios = bloqueiosDoPedido(pedido);
  if (bloqueios.length) throw Error(bloqueios[0]);
  const d = pedido.documento;
  const t = calcularPedido(d);
  const amostra = !contaNasVendas(d.amostra);
  const cfop = amostra ? cfopAmostra(ctx.ufCliente) : null;
  if (amostra && !cfop)
    throw Error(
      "Amostra: a UF do cliente não foi encontrada no Omie para escolher o CFOP (5.911 ou 6.911). Preencha o estado no cadastro do cliente.",
    );
  const categoria = amostra ? (ctx.categoriaAmostra ?? CATEGORIA_VENDA_OMIE) : CATEGORIA_VENDA_OMIE;
  const naNota = d.itens.filter((i) => !ehEnvioSeparado(i));
  const vendidos = naNota.filter((i) => !i.brinde);
  // Desconto geral (ex.: 5% do Pix) e SUFRAMA repartidos entre os itens vendidos, para a soma bater centavo a centavo.
  const aposItem = vendidos.map((i) => descontar(i.precoNegociado * i.quantidade, i.desconto));
  const geral = repartir(t.aposIndividual - t.produtos, aposItem);
  const linhas: LinhaPrevia[] = [];
  const det = naNota.map((item, indice) => {
    const codigo = codigoOmieDoItem(item)!;
    const produto = ctx.produtos.get(codigo);
    if (!produto) throw Error(`${item.nome}: o produto ${codigo} não está cadastrado no Omie.`);
    if (produto.inativo) throw Error(`${item.nome}: o produto ${codigo} está inativo no Omie.`);
    const unitario = item.brinde ? item.precoOriginal || item.precoNegociado : item.precoNegociado;
    if (!unitario) throw Error(`${item.nome}: brinde sem preço de referência para a nota.`);
    const bruto = unitario * item.quantidade;
    const v = vendidos.indexOf(item);
    const liquido = item.brinde ? 0 : aposItem[v]! - geral[v]!;
    linhas.push({
      codigo,
      descricao: produto.descricao,
      quantidade: item.quantidade,
      unitario,
      desconto: bruto - liquido,
      total: liquido,
      brinde: item.brinde,
    });
    return {
      ide: { codigo_item_integracao: String(indice + 1) },
      produto: {
        codigo_produto: produto.id,
        quantidade: item.quantidade,
        valor_unitario: reais(unitario),
        tipo_desconto: "V",
        valor_desconto: reais(bruto - liquido),
        ...(cfop ? { cfop } : {}),
      },
    };
  });
  const soma = linhas.reduce((s, l) => s + l.total, 0);
  if (soma !== t.produtos) throw Error("A soma dos itens não confere com o total de produtos.");
  const parcelas = parcelasOmie(pedido, ctx.condicoes, ctx.hoje);
  const volumes = volumesRemessaPrincipal(d.itens, d.volumes);
  const pesos = volumes.map((v) => avaliarVolume(v, d.itens).pesoCotacaoG);
  const pesoBruto = pesos.every((p) => p !== null)
    ? pesos.reduce<number>((s, p) => s + (p ?? 0), 0)
    : null;
  const ie = d.faturamento.inscricaoEstadual.trim();
  const contribuinte = !!ie && !/isent/i.test(ie);
  const email = d.faturamento.email.trim();
  const obsNf = [cfop ? textoAmostra(cfop) : "", textoBonificacao(d.itens)]
    .filter(Boolean)
    .join(" ");
  // Quem fatura precisa saber que os 7% já estão nos itens, para o Omie não abater o ICMS de novo.
  const obsSuframa = d.suframa
    ? `Cliente SUFRAMA, inscrição ${d.suframa.inscricao}. Desconto de ${d.suframa.bps / 100}% (R$ ${reais(t.descontoSuframa).toFixed(2).replace(".", ",")}) já incluído no desconto dos itens.`
    : "";
  const obsVenda = [
    `Pedido #${pedido.numero} do painel MiMo.${cfop ? ` Remessa de amostra (CFOP ${cfop}).` : ""}`,
    obsSuframa,
    d.observacoes.trim(),
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 2000);
  // Percentual de cada parcela com 2 casas; a última fecha os 100%.
  const centesimos = parcelas.lista
    ? repartir(
        10000,
        parcelas.lista.map((p) => p.valor),
      )
    : [];
  const percentuais = centesimos.map((c) => c / 100);
  const payload = {
    cabecalho: {
      codigo_pedido_integracao: integracaoPedidoOmie(pedido.numero),
      codigo_cliente: ctx.codigoCliente,
      data_previsao: dataBr(ctx.hoje),
      etapa: ctx.etapa,
      codigo_parcela: parcelas.codigo,
      ...(parcelas.lista ? { qtde_parcelas: parcelas.lista.length } : {}),
      quantidade_itens: det.length,
    },
    det,
    frete: {
      modalidade: d.fretePagador ? "0" : "9",
      valor_frete: reais(t.freteCliente),
      ...(volumes.length ? { quantidade_volumes: volumes.length, especie_volumes: "CAIXA" } : {}),
      ...(pesoBruto ? { peso_bruto: pesoBruto / 1000 } : {}),
    },
    informacoes_adicionais: {
      codigo_categoria: categoria,
      codigo_conta_corrente: ctx.contaCorrente,
      consumidor_final: contribuinte ? "N" : "S",
      enviar_email: "N",
      ...(ctx.vendedor ? { codVend: ctx.vendedor } : {}),
      ...(obsNf ? { dados_adicionais_nf: obsNf } : {}),
      ...(z.string().email().safeParse(email).success ? { utilizar_emails: email } : {}),
    },
    ...(parcelas.lista
      ? {
          lista_parcelas: {
            parcela: parcelas.lista.map((p, i) => ({
              numero_parcela: p.numero,
              data_vencimento: dataBr(p.vencimento),
              quantidade_dias: p.dias,
              valor: reais(p.valor),
              percentual: percentuais[i],
            })),
          },
        }
      : {}),
    observacoes: { obs_venda: obsVenda },
  };
  return {
    payload,
    resumo: {
      linhas,
      produtos: t.produtos,
      frete: t.freteCliente,
      total: t.total,
      parcelas,
      observacaoNf: obsNf,
      consumidorFinal: !contribuinte,
      volumes: volumes.length,
      amostra: cfop ? { cfop, categoria } : null,
    },
  };
}

/** Corpo do IncluirCliente com os dados da Receita e os de faturamento do pedido. */
export function clienteOmieDaReceita(
  receita: {
    cnpj: string;
    razaoSocial: string;
    nomeFantasia: string;
    endereco: {
      logradouro: string;
      numero: string;
      complemento: string;
      bairro: string;
      municipio: string;
      uf: string;
      cep: string;
    };
    telefone: string;
    email: string;
  },
  faturamento: { inscricaoEstadual: string; email: string; telefone: string },
  numeroPedido: number,
) {
  const ie = faturamento.inscricaoEstadual.trim();
  const contribuinte = !!ie && !/isent/i.test(ie);
  const telefone = apenasDigitos(faturamento.telefone || receita.telefone).replace(
    /^55(?=\d{10,11}$)/,
    "",
  );
  const email = [faturamento.email.trim(), receita.email.trim()].find(
    (e) => z.string().email().safeParse(e).success,
  );
  const e = receita.endereco;
  return {
    codigo_cliente_integracao: integracaoClienteOmie(receita.cnpj),
    razao_social: receita.razaoSocial.slice(0, 60),
    nome_fantasia: (receita.nomeFantasia || receita.razaoSocial).slice(0, 100),
    cnpj_cpf: receita.cnpj,
    pessoa_fisica: "N",
    endereco: e.logradouro.slice(0, 60),
    endereco_numero: (e.numero || "S/N").slice(0, 10),
    complemento: e.complemento.slice(0, 60),
    bairro: e.bairro.slice(0, 60),
    cidade: `${e.municipio.toUpperCase()} (${e.uf})`,
    estado: e.uf,
    cep: e.cep,
    codigo_pais: "1058",
    ...(telefone.length >= 10
      ? { telefone1_ddd: telefone.slice(0, 2), telefone1_numero: telefone.slice(2) }
      : {}),
    ...(email ? { email } : {}),
    ...(contribuinte
      ? { inscricao_estadual: apenasDigitos(ie) || ie, contribuinte: "S" }
      : { contribuinte: "N" }),
    tags: [{ tag: "Cliente" }],
    observacao: `Cadastrado pelo painel MiMo no envio do pedido #${numeroPedido}.`,
  };
}
