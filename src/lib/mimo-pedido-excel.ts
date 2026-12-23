import { importarModulo } from "@/lib/versao-nova";
import { codigoVendaMimo } from "@/lib/mimo-codigos-produto";
import {
  calcularPedido,
  camposFaturamentoPreenchidos,
  STATUS,
  vencimentosBoleto,
  type PedidoSalvo,
} from "@/lib/mimo-pedido";

/** Ordem igual à de cellXfs em ESTILOS. */
const E = {
  normal: 0,
  titulo: 1,
  rotulo: 2,
  cabecalho: 3,
  dinheiro: 4,
  percentual: 5,
  dinheiroForte: 6,
  direita: 7,
  direitaForte: 8,
  inteiroForte: 9,
} as const;
/** `f` é a fórmula do Excel; `v` é o resultado já calculado, para quem abre sem recalcular. */
export type CelulaExcel = { v: string | number; f?: string; s?: number } | null;

const reais = (centavos: number) => centavos / 100;
const dataBr = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/** Linhas da planilha: só preços, quantidades e percentuais são digitados; o resto é fórmula. */
export function linhasExcelPedido(pedido: PedidoSalvo): CelulaExcel[][] {
  const p = pedido.documento;
  const r = calcularPedido(p);
  const linhas: CelulaExcel[][] = [];
  const texto = (v: string, s: number = E.normal) => ({ v, s });
  const valor = (centavos: number, f?: string, s: number = E.dinheiro) => ({
    v: reais(centavos),
    s,
    ...(f ? { f } : {}),
  });
  const pct = (v: number, f?: string) => ({ v, s: E.percentual, ...(f ? { f } : {}) });

  linhas.push([texto(`Pedido MiMo #${pedido.numero}`, E.titulo)], []);
  const { forma, parcelas, diasBoleto } = p.pagamento;
  const dados: [string, string][] = [
    ["Cliente", p.cliente],
    ...camposFaturamentoPreenchidos(p.faturamento).map((c): [string, string] => [
      c.rotulo,
      c.valor,
    ]),
    ["Endereço", p.endereco.trim()],
    ["CEP", p.destinoCep.replace(/^(\d{5})(\d{3})$/, "$1-$2")],
    ["Status", STATUS[pedido.status]],
    ["Criado em", dataBr(pedido.created_at)],
    [
      "Pagamento",
      forma === "pix"
        ? "PIX antecipado"
        : forma === "cartao"
          ? `Cartão em ${parcelas}x`
          : `Boleto em ${diasBoleto.join("/")} dias`,
    ],
    ["Observações", p.observacoes.trim()],
  ];
  for (const [rotulo, v] of dados) if (v) linhas.push([texto(rotulo, E.rotulo), texto(v)]);
  linhas.push(
    [],
    [
      "Código",
      "Código base",
      "Produto",
      "Unidade",
      "Tipo",
      "Quantidade",
      "Preço unitário",
      "Subtotal",
      "Desconto %",
      "Desconto R$",
      "Total",
    ].map((t) => texto(t, E.cabecalho)),
  );

  const primeira = linhas.length + 1;
  let quantidade = 0;
  for (const i of p.itens) {
    const n = linhas.length + 1;
    const base = i.codigo.startsWith("BR:") ? "" : i.codigo.trim();
    const preco = i.brinde ? 0 : i.precoNegociado;
    const bruto = preco * i.quantidade;
    const fixo = !i.brinde && i.desconto.modo === "fixo";
    const bps = i.brinde || fixo ? 0 : i.desconto.valor;
    const desconto = fixo ? i.desconto.valor : Math.round((bruto * bps) / 10000);
    quantidade += i.quantidade;
    linhas.push([
      // Chaves de PROCV: código de venda (DP/UN, igual ao Omie) e código base do catálogo (M0xx).
      // "BR:" é identificador interno de brinde, não código de produto.
      texto(base && (codigoVendaMimo(i) ?? base)),
      texto(base),
      texto(i.nome),
      texto(i.unidade),
      texto(i.brinde ? "Bonificação" : "Venda"),
      { v: i.quantidade },
      valor(preco),
      valor(bruto, `F${n}*G${n}`),
      fixo ? pct(bruto ? desconto / bruto : 0, `IF(H${n}>0,J${n}/H${n},0)`) : pct(bps / 10000),
      fixo ? valor(desconto) : valor(desconto, `ROUND(H${n}*I${n},2)`),
      valor(bruto - desconto, `H${n}-J${n}`),
    ]);
  }
  const ultima = linhas.length;
  const soma = (c: string) => `SUM(${c}${primeira}:${c}${ultima})`;
  linhas.push(
    [
      texto("Total dos itens", E.rotulo),
      null,
      null,
      null,
      null,
      { v: quantidade, f: soma("F"), s: E.inteiroForte },
      null,
      valor(r.negociado, soma("H"), E.dinheiroForte),
      null,
      valor(r.negociado - r.aposIndividual, soma("J"), E.dinheiroForte),
      valor(r.aposIndividual, soma("K"), E.dinheiroForte),
    ],
    [],
  );
  const totalItens = ultima + 1;

  /** Linha do resumo (rótulo em I, percentual em J, valor em K); devolve o número da linha. */
  const resumo = (rotulo: string, v: CelulaExcel, meio: CelulaExcel = null) => {
    const forte = v?.s === E.dinheiroForte;
    linhas.push([
      ...Array<null>(8).fill(null),
      texto(rotulo, forte ? E.direitaForte : E.direita),
      meio,
      v,
    ]);
    return linhas.length;
  };

  const inicio = resumo("Produtos", valor(r.aposIndividual, `K${totalItens}`));
  if (p.suframa)
    resumo(
      "Desconto SUFRAMA",
      valor(-r.descontoSuframa, `-ROUND(K${inicio}*J${inicio + 1},2)`),
      pct(p.suframa.bps / 10000),
    );
  if (p.descontoGeral.valor) {
    const n = linhas.length + 1;
    const base = r.aposIndividual - r.descontoSuframa;
    const somaBase = `SUM(K${inicio}:K${n - 1})`;
    const desconto = base - r.produtos;
    const rotulo = p.descontoPixAutomatico ? "Desconto PIX" : "Desconto geral";
    if (p.descontoGeral.modo === "fixo")
      resumo(
        rotulo,
        valor(-desconto),
        pct(base ? desconto / base : 0, `IF(${somaBase}>0,-K${n}/${somaBase},0)`),
      );
    else
      resumo(
        rotulo,
        valor(-desconto, `-ROUND(${somaBase}*J${n},2)`),
        pct(p.descontoGeral.valor / 10000),
      );
  }
  const liquido = resumo(
    "Produtos com desconto",
    valor(r.produtos, `SUM(K${inicio}:K${linhas.length})`),
  );
  if (forma === "cartao" && !r.semJuros) {
    const n = linhas.length + 1;
    // O ROUND interno tira o resíduo binário que faria o ROUNDUP subir um centavo a mais.
    resumo(
      "Acréscimo do cartão",
      valor(r.brutoProdutos - r.produtos, `ROUNDUP(ROUND(K${liquido}/(1-J${n}),8),2)-K${liquido}`),
      pct(p.pagamento.taxaBps / 10000),
    );
  }
  resumo(
    p.fretePagador === "mimo"
      ? "Frete (por conta da MiMo)"
      : r.freteCliente
        ? "Frete"
        : "Frete (a definir)",
    valor(r.freteCliente),
  );
  let cobrar = resumo(
    "Total do pedido",
    valor(r.total, `SUM(K${liquido}:K${linhas.length})`, E.dinheiroForte),
  );
  // Regra de cálculo mudou depois que o pedido foi salvo: mostra os dois valores.
  if (pedido.total !== r.total) resumo("Total salvo no painel", valor(pedido.total));
  if (r.freteAntecipado || r.entrada) {
    const total = cobrar;
    const abatido: string[] = [];
    if (r.freteAntecipado)
      abatido.push(`-K${resumo("Frete pago antecipado (PIX)", valor(r.freteAntecipado))}`);
    if (r.entrada) abatido.push(`-K${resumo("Entrada", valor(r.entrada))}`);
    cobrar = resumo(
      "Saldo a cobrar",
      valor(r.aCobrar, `K${total}${abatido.join("")}`, E.dinheiroForte),
    );
  }

  linhas.push([]);
  const vencimentos =
    forma === "boleto" ? vencimentosBoleto(r.aCobrar, diasBoleto, p.pagamento.faturadoEm) : [];
  const n = r.parcelas.length;
  const centavos = `ROUND(K${cobrar}*100,0)`;
  const primeiraParcela = linhas.length + 1;
  r.parcelas.forEach((parcela, i) => {
    const v = vencimentos[i];
    resumo(
      `Parcela ${i + 1} de ${n}`,
      valor(parcela, `(INT(${centavos}/${n})+IF(${i + 1}<=MOD(${centavos},${n}),1,0))/100`),
      v
        ? texto(v.vencimento ? dataBr(`${v.vencimento}T12:00:00Z`) : `${v.dias} dias`, E.direita)
        : null,
    );
  });
  resumo(
    "Soma das parcelas",
    valor(r.aCobrar, `SUM(K${primeiraParcela}:K${linhas.length})`, E.dinheiroForte),
  );
  return linhas;
}

const xml = (s: string) =>
  s
    // Caracteres de controle deixam o arquivo inválido para o Excel.
    .replace(/[^\P{Cc}\t\n\r]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
const CABECALHO_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = "http://schemas.openxmlformats.org";
const LARGURAS = [22, 14, 38, 16, 13, 12, 15, 15, 13, 15, 16];

function folha(linhas: CelulaExcel[][]) {
  const corpo = linhas
    .map((linha, l) => {
      const celulas = linha.map((c, k) => {
        if (!c) return "";
        const atributos = `r="${String.fromCharCode(65 + k)}${l + 1}" s="${c.s ?? E.normal}"`;
        return typeof c.v === "string"
          ? `<c ${atributos} t="inlineStr"><is><t xml:space="preserve">${xml(c.v)}</t></is></c>`
          : `<c ${atributos}>${c.f ? `<f>${xml(c.f)}</f>` : ""}<v>${c.v}</v></c>`;
      });
      return `<row r="${l + 1}">${celulas.join("")}</row>`;
    })
    .join("");
  const colunas = LARGURAS.map(
    (w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`,
  ).join("");
  return `${CABECALHO_XML}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols>${colunas}</cols><sheetData>${corpo}</sheetData><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`;
}

const xf = (numero: number, fonte = 0, fundo = 0, alinhar = "") =>
  `<xf numFmtId="${numero}" fontId="${fonte}" fillId="${fundo}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"${alinhar ? ` applyAlignment="1"><alignment horizontal="${alinhar}"/></xf>` : "/>"}`;
const fonte = (tamanho: number, cor: string, negrito = true) =>
  `<font>${negrito ? "<b/>" : ""}<sz val="${tamanho}"/><color rgb="${cor}"/><name val="Calibri"/></font>`;
const ESTILOS = `${CABECALHO_XML}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00;\\-&quot;R$&quot;\\ #,##0.00"/></numFmts><fonts count="4">${fonte(11, "FF000000", false)}${fonte(16, "FF612808")}${fonte(11, "FF612808")}${fonte(11, "FFFFFFFF")}</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF612808"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="10">${[
  xf(0),
  xf(0, 1),
  xf(0, 2),
  xf(0, 3, 2, "center"),
  xf(164),
  xf(10),
  xf(164, 2),
  xf(0, 0, 0, "right"),
  xf(0, 2, 0, "right"),
  xf(1, 2),
].join(
  "",
)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export async function gerarExcelPedido(pedido: PedidoSalvo) {
  const linhas = linhasExcelPedido(pedido);
  const { strToU8, zipSync } = await importarModulo(() => import("fflate"));
  const arquivos = {
    "[Content_Types].xml": `${CABECALHO_XML}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${CABECALHO_XML}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${CABECALHO_XML}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="Pedido ${pedido.numero}" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    "xl/_rels/workbook.xml.rels": `${CABECALHO_XML}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": folha(linhas),
    "xl/styles.xml": ESTILOS,
  };
  const zip = zipSync(
    Object.fromEntries(Object.entries(arquivos).map(([nome, s]) => [nome, strToU8(s)])),
  );
  return new Blob([zip as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
