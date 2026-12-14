// Client-safe coverage of Tira-pedido orders: captured vs attended (billed) and what is pending.
// Decisão do usuário (02/12/2026): atendimento é do pedido inteiro (status), não por item da NF;
// "aguardando pagamento" não conta como capturado.

export type ItemCobertura = {
  codigo: string;
  nome: string;
  quantidade: number;
  /** Valor do item em centavos após o desconto do próprio item; brinde vale 0. */
  valor: number;
};
export type PedidoCobertura = {
  id: string;
  numero: number | null;
  criadoEm: string;
  status: string;
  total: number;
  cliente: string;
  itens: ItemCobertura[];
  amostra?: boolean;
};
export type ClientePendente = {
  cliente: string;
  pedidos: { id: string; numero: number | null; criadoEm: string; total: number }[];
  valor: number;
  desde: string;
};
export type ProdutoPendente = {
  codigo: string;
  nome: string;
  quantidade: number;
  valor: number;
  clientes: number;
};
export type CoberturaPedidos = {
  capturado: number;
  atendido: number;
  pendencia: number;
  /** Atendido ÷ capturado, de 0 a 1; null sem pedido capturado. */
  cobertura: number | null;
  qtd: { capturados: number; atendidos: number; pendentes: number };
  /** Parte do capturado que é amostra: entra aqui (precisa faturar e enviar), mas não conta como venda. */
  amostras: { qtd: number; valor: number };
  porCliente: ClientePendente[];
  porProduto: ProdutoPendente[];
};

export const STATUS_CAPTURADOS = new Set(["confirmado", "faturado", "enviado", "entregue"]);
export const STATUS_ATENDIDOS = new Set(["faturado", "enviado", "entregue"]);

const chaveTexto = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();

export function coberturaPedidos(pedidos: PedidoCobertura[]): CoberturaPedidos {
  let capturado = 0;
  let atendido = 0;
  const qtd = { capturados: 0, atendidos: 0, pendentes: 0 };
  const amostras = { qtd: 0, valor: 0 };
  const clientes = new Map<string, ClientePendente>();
  const produtos = new Map<string, ProdutoPendente & { quem: Set<string> }>();
  for (const p of pedidos) {
    if (!STATUS_CAPTURADOS.has(p.status)) continue;
    capturado += p.total;
    qtd.capturados++;
    if (p.amostra) {
      amostras.qtd++;
      amostras.valor += p.total;
    }
    if (STATUS_ATENDIDOS.has(p.status)) {
      atendido += p.total;
      qtd.atendidos++;
      continue;
    }
    qtd.pendentes++;
    const nomeCliente = p.cliente.trim() || "Cliente sem nome";
    const chaveCliente = chaveTexto(nomeCliente);
    const c = clientes.get(chaveCliente) ?? {
      cliente: nomeCliente,
      pedidos: [],
      valor: 0,
      desde: p.criadoEm,
    };
    c.pedidos.push({ id: p.id, numero: p.numero, criadoEm: p.criadoEm, total: p.total });
    c.valor += p.total;
    if (p.criadoEm < c.desde) c.desde = p.criadoEm;
    clientes.set(chaveCliente, c);
    for (const i of p.itens) {
      const chave = i.codigo || chaveTexto(i.nome);
      const pr = produtos.get(chave) ?? {
        codigo: i.codigo,
        nome: i.nome,
        quantidade: 0,
        valor: 0,
        clientes: 0,
        quem: new Set<string>(),
      };
      pr.quantidade += i.quantidade;
      pr.valor += i.valor;
      pr.quem.add(chaveCliente);
      produtos.set(chave, pr);
    }
  }
  for (const c of clientes.values()) c.pedidos.sort((a, b) => a.criadoEm.localeCompare(b.criadoEm));
  return {
    capturado,
    atendido,
    pendencia: capturado - atendido,
    cobertura: capturado > 0 ? atendido / capturado : null,
    qtd,
    amostras,
    // Mais antigo primeiro: é a ordem em que o comercial fatura.
    porCliente: [...clientes.values()].sort(
      (a, b) => a.desde.localeCompare(b.desde) || b.valor - a.valor,
    ),
    porProduto: [...produtos.values()]
      .map(({ quem, ...p }) => ({ ...p, clientes: quem.size }))
      .sort((a, b) => b.quantidade - a.quantidade || a.nome.localeCompare(b.nome, "pt-BR")),
  };
}
