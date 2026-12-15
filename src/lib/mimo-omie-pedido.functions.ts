import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import {
  contaNasVendas,
  ehEnvioSeparado,
  pedidoSchema,
  responsavelDoPedido,
  type PedidoSalvo,
  type Recebimento,
} from "./mimo-pedido";
import { opcoesStatus } from "./mimo-tira-regras";
import {
  apenasDigitos,
  bloqueiosDoPedido,
  CATEGORIA_VENDA_OMIE,
  clienteOmieDaReceita,
  codigoOmieDoItem,
  enviarPedidoOmieSchema,
  integracaoPedidoOmie,
  montarPedidoOmie,
  previaPedidoOmieSchema,
  suspeitoDeDuplicado,
  vendedorPorNome,
  DIAS_PEDIDOS_CLIENTE,
  type ClienteOmieResolvido,
  type VendedorOmie,
} from "./mimo-omie-pedido";

export type PedidoNoOmie = { numero: string; cancelado: boolean; faturado: boolean };

export type PreviaPedidoOmie =
  | { disponivel: false; mensagem: string }
  | {
      disponivel: true;
      numeroPainel: number;
      enviado: PedidoNoOmie | null;
      bloqueios: string[];
      avisos: string[];
      cliente: ClienteOmieResolvido | null;
      resumo: ReturnType<typeof montarPedidoOmie>["resumo"] | null;
      vendedores: VendedorOmie[];
      vendedorSugerido: number | null;
      responsavelNome: string | null;
      pedidosCliente: PedidoClienteOmie[];
      exigeConferencia: boolean;
    };

export type PedidoClienteOmie = {
  numero: string;
  etapa: string;
  incluidoEm: string;
  total: number;
  faturado: boolean;
  suspeito: boolean;
};

export type ResultadoEnvioOmie = {
  numeroOmie: string;
  jaExistia: boolean;
  clienteCadastrado: boolean;
  totalOmie: number | null;
  totalPainel: number;
};

type Contexto = { supabase: SupabaseClient<Database>; userId: string };

async function acessoOmie(context: Contexto) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const acesso = await exigirMimo(context.supabase, context.userId);
  // Mesmo grupo que fatura: administrador, gestor e administrativo.
  if (!opcoesStatus(acesso.papel, "confirmado").includes("faturado")) throw Error("Acesso negado.");
  const { configOmie } = await import("./mimo-omie.server");
  const cfg = configOmie();
  return { acesso, cfg: cfg && cfg.empresaId === acesso.empresaId ? cfg : null };
}

async function lerPedido(context: Contexto, empresaId: string, id: string, versao: number) {
  const { tiraClient } = await import("./mimo-pedido-db");
  const r = await tiraClient(context.supabase)
    .from("mimo_tira_pedidos_seguros")
    .select("*")
    .eq("empresa_id", empresaId)
    .eq("id", id)
    .maybeSingle();
  if (r.error || !r.data) throw Error("Pedido indisponível.");
  if (r.data.versao !== versao) throw Error("O pedido mudou. Feche e abra o envio de novo.");
  const documento = pedidoSchema.parse(r.data.documento);
  return {
    ...r.data,
    documento,
    status: documento.status,
    pix: r.data.pix as Recebimento,
    recebimentos: r.data.recebimentos as Recebimento[],
  } as PedidoSalvo;
}

const hojeSp = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());

const mensagem = (e: unknown) => (e instanceof Error ? e.message : "Falha inesperada.");

/** Tudo o que o envio precisa, sem gravar nada no Omie. */
async function preparar(
  context: Contexto,
  id: string,
  versao: number,
  vendedorEscolhido?: number | null,
) {
  const { acesso, cfg } = await acessoOmie(context);
  if (!cfg)
    return {
      disponivel: false as const,
      mensagem: "As credenciais do Omie da MiMo não estão configuradas no servidor.",
    };
  const srv = await import("./mimo-omie-pedido.server");
  const pedido = await lerPedido(context, acesso.empresaId, id, versao);
  const d = pedido.documento;
  const base = {
    disponivel: true as const,
    numeroPainel: pedido.numero,
    enviado: null as PedidoNoOmie | null,
    bloqueios: [] as string[],
    avisos: [] as string[],
    cliente: null as ClienteOmieResolvido | null,
    resumo: null as ReturnType<typeof montarPedidoOmie>["resumo"] | null,
    vendedores: [] as VendedorOmie[],
    vendedorSugerido: null as number | null,
    responsavelNome: null as string | null,
    pedidosCliente: [] as PedidoClienteOmie[],
    exigeConferencia: false,
  };
  const existente = await srv.pedidoPorIntegracao(cfg, integracaoPedidoOmie(pedido.numero));
  if (existente)
    return {
      ...base,
      pedido,
      cfg,
      enviado: {
        numero: existente.cabecalho.numero_pedido,
        cancelado: existente.infoCadastro?.cancelado === "S",
        faturado: existente.infoCadastro?.faturado === "S",
      },
    };
  const bloqueios = bloqueiosDoPedido(pedido);
  if (bloqueios.length) return { ...base, pedido, cfg, bloqueios };

  const avisos: string[] = [];
  if (d.pagamento.forma === "pix" && !pedido.pix)
    avisos.push("O recebimento do Pix ainda não foi confirmado no painel.");
  const separados = d.itens.filter(ehEnvioSeparado);
  if (separados.length)
    avisos.push(
      `${separados.map((i) => i.nome).join(", ")}: enviado à parte, entra só no texto da nota (não vira item).`,
    );

  // Cliente: pelo CNPJ/CPF no Omie; se não existir, cadastro pela Receita.
  const documento = apenasDigitos(d.faturamento.cnpj);
  const clientes = await srv.clientesPorDocumento(cfg, documento);
  let cliente: ClienteOmieResolvido;
  let novoCliente: ReturnType<typeof clienteOmieDaReceita> | null = null;
  if (clientes.length > 1)
    return {
      ...base,
      pedido,
      cfg,
      avisos,
      bloqueios: [
        `Há ${clientes.length} cadastros com o documento ${d.faturamento.cnpj} no Omie. Deixe só um ativo antes de enviar.`,
      ],
    };
  if (clientes.length === 1) {
    cliente = {
      tipo: "existente",
      codigo: clientes[0]!.codigo_cliente_omie,
      razaoSocial: clientes[0]!.razao_social,
      uf: clientes[0]!.estado?.trim() || null,
    };
  } else {
    if (documento.length !== 14)
      return {
        ...base,
        pedido,
        cfg,
        avisos,
        bloqueios: ["Cliente com CPF não cadastrado no Omie: cadastre no Omie e tente de novo."],
      };
    const { consultarReceita } = await import("./mimo-credito-fontes.server");
    const receita = await consultarReceita(documento);
    if (receita.estado !== "ok")
      return {
        ...base,
        pedido,
        cfg,
        avisos,
        bloqueios: [`Receita Federal: ${receita.motivo ?? "consulta indisponível."}`],
      };
    if (!receita.dados.ativa)
      return {
        ...base,
        pedido,
        cfg,
        avisos,
        bloqueios: [
          `O CNPJ está "${receita.dados.situacao}" na Receita Federal: confira antes de vender.`,
        ],
      };
    novoCliente = clienteOmieDaReceita(receita.dados, d.faturamento, pedido.numero);
    cliente = {
      tipo: "novo",
      razaoSocial: receita.dados.razaoSocial,
      cidade: receita.dados.endereco.municipio,
      uf: receita.dados.endereco.uf,
    };
    if (!d.faturamento.inscricaoEstadual.trim())
      avisos.push(
        "Sem inscrição estadual no pedido: o cliente será cadastrado como não contribuinte.",
      );
  }

  const codigos = d.itens.filter((i) => !ehEnvioSeparado(i)).map((i) => codigoOmieDoItem(i)!);
  const produtos = await srv.produtosOmie(cfg, codigos);
  const etapa = await srv.etapaFaturarOmie(cfg);
  const contaCorrente = await srv.contaCorrenteOmie(cfg);
  const condicoes = await srv.condicoesParcelaOmie(cfg);
  const vendedores = await srv.vendedoresOmie(cfg);
  const amostra = !contaNasVendas(d.amostra);
  const categoriaAmostra = amostra ? await srv.categoriaAmostraOmie(cfg) : null;
  if (amostra) {
    if (!categoriaAmostra)
      avisos.push(
        `Amostra: não achei no Omie uma categoria com "amostra" no nome; vai na categoria de venda (${CATEGORIA_VENDA_OMIE}). O financeiro ajusta antes de faturar.`,
      );
    if (pedido.produtos > 0)
      avisos.push(
        "Amostra com produtos cobrados do cliente: confira se é mesmo remessa de amostra grátis (CFOP x.911) e não venda.",
      );
  }
  const { nomesResponsaveis } = await import("./mimo-pedidos-contexto.server");
  const responsavel = responsavelDoPedido(d);
  const nomes = responsavel
    ? await nomesResponsaveis(context.supabase, acesso)
    : new Map<string, string>();
  const responsavelNome = responsavel ? (nomes.get(responsavel) ?? null) : null;
  const vendedorSugerido = vendedorPorNome(responsavelNome, vendedores);
  let pedidosCliente: PedidoClienteOmie[] = [];
  if (cliente.tipo === "existente") {
    const desde = new Date(`${hojeSp()}T12:00:00Z`);
    desde.setUTCDate(desde.getUTCDate() - DIAS_PEDIDOS_CLIENTE);
    pedidosCliente = (
      await srv.pedidosDoClienteOmie(cfg, cliente.codigo, desde.toISOString().slice(0, 10))
    ).map(({ integracao, ...p }) => ({
      ...p,
      suspeito: suspeitoDeDuplicado({ ...p, integracao }, pedido.total),
    }));
  }
  const exigeConferencia = pedidosCliente.some((p) => p.suspeito);
  if (vendedorEscolhido != null && !vendedores.some((v) => v.codigo === vendedorEscolhido))
    throw Error("Vendedor não encontrado no Omie.");
  const vendedor = vendedorEscolhido === undefined ? vendedorSugerido : vendedorEscolhido;
  try {
    const montado = montarPedidoOmie(pedido, {
      codigoCliente: cliente.tipo === "existente" ? cliente.codigo : 0,
      produtos,
      condicoes,
      etapa,
      contaCorrente,
      vendedor,
      ufCliente: cliente.uf,
      categoriaAmostra,
      hoje: hojeSp(),
    });
    return {
      ...base,
      pedido,
      cfg,
      avisos,
      cliente,
      novoCliente,
      montado,
      resumo: montado.resumo,
      vendedores,
      vendedorSugerido,
      responsavelNome,
      pedidosCliente,
      exigeConferencia,
    };
  } catch (e) {
    return {
      ...base,
      pedido,
      cfg,
      avisos,
      cliente,
      vendedores,
      vendedorSugerido,
      responsavelNome,
      pedidosCliente,
      exigeConferencia,
      bloqueios: [mensagem(e)],
    };
  }
}

/** Dias para trás em que se procuram os pedidos do painel no Omie (etapa "No Omie"). */
export const DIAS_PEDIDOS_NO_OMIE = 120;

export type PedidosNoOmie =
  | { disponivel: false }
  | {
      disponivel: true;
      porNumero: Record<number, import("./mimo-omie-pedido.server").PedidoPainelNoOmie>;
    };

/**
 * Etapa "No Omie" (pedido do usuário, 15/12/2026): quais pedidos do painel já estão no Omie.
 * Só leitura, para os mesmos cargos que faturam; os demais recebem disponivel: false.
 */
export const pedidosNoOmieMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PedidosNoOmie> => {
    let cfg: Awaited<ReturnType<typeof acessoOmie>>["cfg"];
    try {
      cfg = (await acessoOmie(context)).cfg;
    } catch {
      return { disponivel: false };
    }
    if (!cfg) return { disponivel: false };
    const desde = new Date(`${hojeSp()}T12:00:00Z`);
    desde.setUTCDate(desde.getUTCDate() - DIAS_PEDIDOS_NO_OMIE);
    try {
      const srv = await import("./mimo-omie-pedido.server");
      const porNumero = await srv.pedidosDoPainelNoOmie(cfg, desde.toISOString().slice(0, 10));
      return { disponivel: true, porNumero };
    } catch (e) {
      console.error("[mimo-omie-pedido] pedidos no Omie", { erro: mensagem(e) });
      return { disponivel: false };
    }
  });

/** Prévia do pedido como vai ficar no Omie (somente leitura). */
export const previaPedidoOmieMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => previaPedidoOmieSchema.parse(v))
  .handler(async ({ context, data }): Promise<PreviaPedidoOmie> => {
    try {
      const p = await preparar(context, data.id, data.versao);
      if (!p.disponivel) return p;
      return {
        disponivel: true,
        numeroPainel: p.numeroPainel,
        enviado: p.enviado,
        bloqueios: p.bloqueios,
        avisos: p.avisos,
        cliente: p.cliente,
        resumo: p.resumo,
        vendedores: p.vendedores,
        vendedorSugerido: p.vendedorSugerido,
        responsavelNome: p.responsavelNome,
        pedidosCliente: p.pedidosCliente,
        exigeConferencia: p.exigeConferencia,
      };
    } catch (e) {
      if (e instanceof Error && e.message === "Acesso negado.") throw e;
      console.error("[mimo-omie-pedido] prévia", { erro: mensagem(e) });
      throw Error(`Não foi possível preparar o envio: ${mensagem(e)}`);
    }
  });

/** Cria o pedido no Omie, na etapa Faturar (e o cliente, se faltar). Nunca duplica: MIMO-<número>. */
export const enviarPedidoOmieMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => enviarPedidoOmieSchema.parse(v))
  .handler(async ({ context, data }): Promise<ResultadoEnvioOmie> => {
    const p = await preparar(context, data.id, data.versao, data.vendedor);
    if (!p.disponivel) throw Error(p.mensagem);
    const srv = await import("./mimo-omie-pedido.server");
    if (p.enviado)
      return {
        numeroOmie: p.enviado.numero,
        jaExistia: true,
        clienteCadastrado: false,
        totalOmie: null,
        totalPainel: p.pedido.total,
      };
    if (p.bloqueios.length || !("montado" in p) || !p.montado || !p.cliente)
      throw Error(p.bloqueios[0] ?? "Pedido bloqueado.");
    if (p.exigeConferencia && !data.conferido)
      throw Error(
        "Este cliente tem pedido em aberto ou de mesmo valor no Omie. Confira se não é este mesmo pedido lançado à mão e marque a conferência.",
      );
    try {
      let payload = p.montado.payload;
      let clienteCadastrado = false;
      if (p.cliente.tipo === "novo") {
        if (!p.novoCliente) throw Error("Cadastro do cliente indisponível.");
        const codigo = await srv.incluirClienteOmie(p.cfg, p.novoCliente);
        clienteCadastrado = true;
        payload = { ...payload, cabecalho: { ...payload.cabecalho, codigo_cliente: codigo } };
      }
      const criado = await srv.incluirPedidoOmie(p.cfg, payload);
      srv.esquecerPedidosDoPainelNoOmie(p.cfg);
      console.info("[mimo-omie-pedido] criado", {
        pedido: p.pedido.numero,
        omie: criado.numero_pedido,
        usuario: context.userId,
      });
      const remoto = await srv
        .pedidoPorIntegracao(p.cfg, payload.cabecalho.codigo_pedido_integracao)
        .catch(() => null);
      const total = remoto?.total_pedido?.valor_total_pedido;
      return {
        numeroOmie: criado.numero_pedido,
        jaExistia: false,
        clienteCadastrado,
        totalOmie: typeof total === "number" ? Math.round(total * 100) : null,
        totalPainel: p.pedido.total,
      };
    } catch (e) {
      console.error("[mimo-omie-pedido] envio", { pedido: p.pedido.numero, erro: mensagem(e) });
      throw Error(mensagem(e));
    }
  });
