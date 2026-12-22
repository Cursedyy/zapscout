import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { pedidoSchema, type PedidoSalvo, type Recebimento } from "./mimo-pedido";
import { tiraClient } from "./mimo-pedido-db";
import {
  entregaDoPedido,
  filtrarEntregas,
  filtroRastreamentoSchema,
  pedidosAindaNaoFaturados,
  STATUS_ANTES_DA_ENTREGA,
  STATUS_ENTREGA,
} from "./mimo-rastreamento";
import {
  canalAviso,
  chavesAviso,
  decidirAviso,
  STATUS_AVISO,
  textoAvisoCliente,
  type DadosAviso,
  type FilaAviso,
  type StatusAviso,
} from "./mimo-rastreamento-aviso";
import type { Json } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const TAMANHO_LOTE = 500;
const LIMITE_SEGURO = 20_000;

type LinhaPedido = {
  id: string;
  empresa_id: string;
  lead_id: string;
  numero: number;
  versao: number;
  documento: Json;
  pix: Json;
  recebimentos: Json;
  total: number;
  produtos: number;
  frete: number;
  status: string;
  created_at: string;
  updated_at: string;
};

function mapear(linha: LinhaPedido): PedidoSalvo {
  const documento = pedidoSchema.parse(linha.documento);
  return {
    ...linha,
    documento,
    status: documento.status,
    pix: linha.pix as Recebimento,
    recebimentos: linha.recebimentos as Recebimento[],
  } as PedidoSalvo;
}

export const listarRastreamentoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((valor) => filtroRastreamentoSchema.parse(valor))
  .handler(async ({ data, context }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(context.supabase, context.userId);
    if (acesso.papel === "marketing" || acesso.papel === "lider_marketing")
      throw new Error("Acesso negado.");
    const { tiraPersistenciaAtiva } = await import("./mimo-tira.server");
    if (!tiraPersistenciaAtiva())
      return { disponivel: false, itens: [], total: 0, frenet: null, naoFaturados: [] };

    const db = tiraClient(context.supabase);
    const pedidos: PedidoSalvo[] = [];
    for (let inicio = 0; inicio < LIMITE_SEGURO; inicio += TAMANHO_LOTE) {
      let consulta = db
        .from("mimo_tira_pedidos_seguros")
        .select("*")
        .eq("empresa_id", acesso.empresaId)
        .in("status", data.status ? [data.status] : ["faturado", "enviado", "entregue"]);
      if (data.inicio) consulta = consulta.gte("updated_at", `${data.inicio}T00:00:00-03:00`);
      if (data.fim) consulta = consulta.lte("updated_at", `${data.fim}T23:59:59.999-03:00`);
      const resposta = await consulta
        .order("updated_at", { ascending: false })
        .order("id", { ascending: true })
        .range(inicio, inicio + TAMANHO_LOTE - 1);
      if (resposta.error) throw new Error("Não foi possível carregar as entregas.");
      const lote = (resposta.data ?? []) as LinhaPedido[];
      pedidos.push(...lote.map(mapear));
      if (lote.length < TAMANHO_LOTE) break;
      if (inicio + TAMANHO_LOTE >= LIMITE_SEGURO) {
        throw new Error("Há muitas entregas para uma consulta segura. Reduza o período.");
      }
    }

    const encontradas = filtrarEntregas(pedidos, data.busca);
    // Com busca preenchida, também procura pedidos que ainda não foram faturados para avisar.
    let naoFaturados: ReturnType<typeof pedidosAindaNaoFaturados> = [];
    if (data.busca.trim()) {
      const pendentes = await db
        .from("mimo_tira_pedidos_seguros")
        .select("*")
        .eq("empresa_id", acesso.empresaId)
        .in("status", [...STATUS_ANTES_DA_ENTREGA])
        .order("updated_at", { ascending: false })
        .limit(TAMANHO_LOTE);
      if (!pendentes.error) {
        const lidos = ((pendentes.data ?? []) as LinhaPedido[]).flatMap((l) => {
          try {
            return [mapear(l)];
          } catch {
            return [];
          }
        });
        naoFaturados = pedidosAindaNaoFaturados(lidos, data.busca);
      }
    }
    const de = (data.pagina - 1) * data.porPagina;
    const { tokenRastreamentoFrenet } = await import("./mimo-frenet-rastreamento.server");
    return {
      disponivel: true,
      itens: encontradas.slice(de, de + data.porPagina),
      total: encontradas.length,
      frenet: tokenRastreamentoFrenet() ? { podeVincular: podeVincular(acesso.papel) } : null,
      naoFaturados,
    };
  });

const pedidoId = z.string().uuid();
const codigo = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{0,79}$/);
const servico = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/);
const identificacao = z.object({ codigo, servico }).strict();

function podeVincular(papel: string) {
  return ["administrador", "gestor", "administrativo"].includes(papel);
}

async function acessoRastreio(
  context: { supabase: SupabaseClient<Database>; userId: string },
  id: string,
  editar = false,
) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const acesso = await exigirMimo(context.supabase, context.userId);
  if (!podeVincular(acesso.papel) && (editar || acesso.papel !== "vendedor")) {
    throw Error("Acesso negado.");
  }
  const { exigirAtivacaoTira } = await import("./mimo-tira.server");
  exigirAtivacaoTira();
  const db = tiraClient(context.supabase);
  const pedido = await db
    .from("mimo_tira_pedidos_seguros")
    .select("id")
    .eq("empresa_id", acesso.empresaId)
    .eq("id", id)
    .in("status", STATUS_ENTREGA)
    .maybeSingle();
  if (pedido.error || !pedido.data) throw Error("Pedido indisponível.");
  const { bancoRastreamentoFrenet } = await import("./mimo-frenet-rastreamento.server");
  return { empresaId: acesso.empresaId, db: bancoRastreamentoFrenet(context.supabase) };
}

function mensagemCadastro(error: { code: string }) {
  if (["42P01", "42883", "PGRST202", "PGRST205"].includes(error.code)) {
    return "O cadastro de rastreios Frenet ainda não foi ativado no banco.";
  }
  if (error.code === "23505")
    return "Esse código já está vinculado. Confira os rastreios cadastrados.";
  if (error.code === "40001") return "O cadastro foi alterado. Reabra antes de editar.";
  if (error.code === "23514")
    return "Não foi possível salvar. Confira o código e o limite de 100 rastreios por pedido.";
  return "Não foi possível acessar o cadastro de rastreios.";
}

export const listarRemessasFrenetMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((valor) => z.object({ pedidoId }).strict().parse(valor))
  .handler(async ({ context, data }) => {
    const { db, empresaId } = await acessoRastreio(context, data.pedidoId);
    const r = await db
      .from("mimo_frenet_remessas")
      .select("codigo,servico")
      .eq("empresa_id", empresaId)
      .eq("pedido_id", data.pedidoId)
      .order("codigo");
    if (r.error) throw Error(mensagemCadastro(r.error));
    return r.data;
  });

export const vincularRemessaFrenetMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((valor) =>
    identificacao
      .extend({
        pedidoId,
        anterior: identificacao.nullable(),
      })
      .strict()
      .parse(valor),
  )
  .handler(async ({ context, data }) => {
    const { empresaId } = await acessoRastreio(context, data.pedidoId, true);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { bancoRastreamentoFrenet } = await import("./mimo-frenet-rastreamento.server");
    const r = await bancoRastreamentoFrenet(supabaseAdmin).rpc("mimo_frenet_vincular_remessa", {
      _empresa: empresaId,
      _ator: context.userId,
      _pedido: data.pedidoId,
      _codigo: data.codigo,
      _servico: data.servico,
      _codigo_anterior: data.anterior?.codigo ?? null,
      _servico_anterior: data.anterior?.servico ?? null,
    });
    if (r.error) throw Error(mensagemCadastro(r.error));
    return { salvo: true };
  });

export const consultarRemessaFrenetMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((valor) => z.object({ pedidoId, codigo }).strict().parse(valor))
  .handler(async ({ context, data }) => {
    const { db, empresaId } = await acessoRastreio(context, data.pedidoId);
    const r = await db
      .from("mimo_frenet_remessas")
      .select("codigo,servico")
      .eq("empresa_id", empresaId)
      .eq("pedido_id", data.pedidoId)
      .eq("codigo", data.codigo)
      .maybeSingle();
    if (r.error) throw Error(mensagemCadastro(r.error));
    if (!r.data) throw Error("Código de rastreio indisponível para este pedido.");
    const { tokenRastreamentoFrenet, consultarEventosFrenet } =
      await import("./mimo-frenet-rastreamento.server");
    const token = tokenRastreamentoFrenet();
    if (!token) throw Error("A conexão de rastreio com a Frenet está indisponível.");
    return consultarEventosFrenet(r.data.codigo, r.data.servico, token);
  });

/**
 * Aviso de faturamento ou envio ao cliente, pela mesma fila e linha de fechamento das mensagens
 * do painel. Sai só quando uma pessoa pede: a linha é sempre a de quem envia (regra do WhatsApp
 * MiMo), e quem muda o status (administrativo) muitas vezes não tem linha; mandar sozinho na
 * mudança de status trocaria a conversa de linha ou falharia.
 */
export const avisarClienteMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((valor) =>
    z
      .object({
        pedidoId,
        nf: z
          .string()
          .trim()
          .max(20)
          .regex(/^[0-9A-Za-z./-]*$/)
          .default(""),
        status: z.enum(STATUS_AVISO),
        enviar: z.boolean(),
      })
      .strict()
      .parse(valor),
  )
  .handler(async ({ context, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(context.supabase, context.userId);
    if (acesso.papel === "marketing" || acesso.papel === "lider_marketing")
      throw Error("Acesso negado.");
    const { exigirAtivacaoTira } = await import("./mimo-tira.server");
    exigirAtivacaoTira();
    const lido = await tiraClient(context.supabase)
      .from("mimo_tira_pedidos_seguros")
      .select("*")
      .eq("empresa_id", acesso.empresaId)
      .eq("id", data.pedidoId)
      .eq("status", data.status)
      .maybeSingle();
    if (lido.error || !lido.data)
      throw Error("O status do pedido mudou. Clique em Atualizar antes de avisar o cliente.");
    const pedido = mapear(lido.data as LinhaPedido);
    const status = pedido.status as StatusAviso;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { bancoRastreamentoFrenet } = await import("./mimo-frenet-rastreamento.server");
    const chaves = await chavesAviso(pedido.id, status);
    const [lead, linha, remessas, fila] = await Promise.all([
      context.supabase
        .from("mimo_leads")
        .select("telefone_normalizado")
        .eq("empresa_id", acesso.empresaId)
        .eq("id", pedido.lead_id)
        .maybeSingle(),
      // A política da tabela só deixa o administrador ler; o filtro abaixo limita à linha de quem clica.
      supabaseAdmin
        .from("mimo_whatsapp_vinculos")
        .select("numero_comercial")
        .eq("empresa_id", acesso.empresaId)
        .eq("owner_id", context.userId)
        .eq("confirmado_por", context.userId)
        .eq("finalidade", "fechamento")
        .eq("ativo", true)
        .order("confirmado_em", { ascending: false })
        .order("id")
        .limit(1),
      status === "enviado"
        ? bancoRastreamentoFrenet(context.supabase)
            .from("mimo_frenet_remessas")
            .select("codigo")
            .eq("empresa_id", acesso.empresaId)
            .eq("pedido_id", pedido.id)
            .order("codigo")
        : Promise.resolve({ data: [], error: null }),
      supabaseAdmin
        .from("mimo_agente_fila")
        .select("solicitacao,estado,reservada_em")
        .eq("empresa_id", acesso.empresaId)
        .in("solicitacao", chaves),
    ]);
    // Sem conferir avisos anteriores não envia: evita mandar duas vezes.
    if (fila.error) throw Error("Não foi possível conferir os avisos anteriores deste pedido.");
    if (lead.error || linha.error || remessas.error)
      throw Error("Não foi possível conferir os dados deste pedido. Tente de novo.");
    const numeroLinha = linha.data?.[0]?.numero_comercial ?? null;
    const entrega = entregaDoPedido(pedido);
    const dados: DadosAviso = {
      status,
      numero: pedido.numero,
      cliente: pedido.documento.cliente,
      transportadora: entrega?.transportadora ?? null,
      prazo: entrega?.prazo ?? null,
      codigos: (remessas.data ?? []).map((r) => r.codigo),
      atendimento: numeroLinha,
    };
    const canal = canalAviso(
      lead.data?.telefone_normalizado,
      pedido.documento.faturamento.telefone,
      !!numeroLinha && ["administrador", "gestor", "vendedor"].includes(acesso.papel),
    );
    const decisao = decidirAviso(chaves, (fila.data ?? []) as FilaAviso[]);
    if (!data.enviar) return { dados, canal, situacao: decisao.situacao, estado: null };
    if (canal.tipo !== "conversa" || decisao.situacao !== "enviar")
      return { dados, canal, situacao: decisao.situacao, estado: null };
    const { enviarMensagemComercialMimo } = await import("./mimo-whatsapp-envio.server");
    const envio = await enviarMensagemComercialMimo(
      acesso.empresaId,
      context.userId,
      pedido.lead_id,
      { texto: textoAvisoCliente({ ...dados, nf: data.nf }) },
      decisao.chave,
      true,
    );
    return {
      dados,
      canal,
      situacao: envio.estado === "enviada" ? ("enviado" as const) : decisao.situacao,
      estado: envio.estado,
    };
  });
