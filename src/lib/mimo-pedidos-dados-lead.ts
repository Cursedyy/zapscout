import { CAMPOS_FATURAMENTO, PARCELAS_SEM_JUROS, type Pedido } from "@/lib/mimo-pedido";

/**
 * O que o vendedor pede ao lead para fechar um pedido no Tira-pedido: os dados de faturamento da nota,
 * o endereço de entrega com CEP (frete FOB, cotado pelo CEP) e a forma de pagamento.
 * A mensagem lista só o que ainda falta no pedido; com o pedido vazio, lista tudo.
 */
const PEDIDO_AO_LEAD: Record<(typeof CAMPOS_FATURAMENTO)[number]["campo"], string> = {
  razaoSocial: "Razão social",
  cnpj: "CNPJ (ou CPF, se for pessoa física)",
  inscricaoEstadual: 'Inscrição estadual (ou "isento")',
  email: "E-mail para receber a nota fiscal e os boletos",
  telefone: "Telefone do financeiro",
};

export function dadosFaltandoParaPedido(
  p: Pick<Pedido, "faturamento" | "destinoCep" | "endereco" | "suframa">,
) {
  const faltam = CAMPOS_FATURAMENTO.filter(({ campo }) => !p.faturamento[campo].trim()).map(
    ({ campo }) => PEDIDO_AO_LEAD[campo],
  );
  if (!p.destinoCep || !p.endereco.trim())
    faltam.push(
      "Endereço completo de entrega com CEP (rua, número, complemento, bairro, cidade e UF)",
    );
  faltam.push(
    `Forma de pagamento: Pix (5% de desconto), cartão (até ${PARCELAS_SEM_JUROS}x sem juros) ou boleto`,
  );
  if (!p.suframa) faltam.push("Se tiver inscrição SUFRAMA, o número dela");
  return faltam;
}

export function mensagemPedirDadosPedido(
  p: Pick<Pedido, "faturamento" | "destinoCep" | "endereco" | "suframa" | "cliente">,
) {
  const nome = p.cliente.trim();
  return [
    `Olá${nome ? `, ${nome}` : ""}! Para eu emitir o seu pedido, preciso destes dados:`,
    "",
    ...dadosFaltandoParaPedido(p).map((d) => `• ${d}`),
    "",
    "Pode me mandar por aqui mesmo. Agradeço!",
  ].join("\n");
}
