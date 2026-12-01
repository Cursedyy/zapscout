import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  alterarSomenteCfop,
  confirmarCfopSchema,
  consultarOmieSchema,
  prepararCfopSchema,
  type PreviaCfop,
} from "./mimo-omie";
import {
  aplicarCfopSchema,
  autorizarTesteSchema,
  diferencasAposCfop,
  MENSAGEM_ESCRITA,
  payloadAlteracaoCfop,
  type DiferencaOmie,
  type ResultadoEscrita,
  type TesteEscrita,
} from "./mimo-omie-escrita";
import { omieDB } from "./mimo-omie-db";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

async function acessoOmie(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const acesso = await exigirMimo(context.supabase, context.userId);
  if (!["administrador", "gestor"].includes(acesso.papel))
    throw Error("Acesso exclusivo à administração e gestão.");
  return acesso;
}
async function configuracao(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const acesso = await acessoOmie(context);
  const { configOmie } = await import("./mimo-omie.server");
  const cfg = configOmie();
  if (!cfg || cfg.empresaId !== acesso.empresaId)
    throw Error("Integração OMIE indisponível. Solicite a configuração à administração.");
  return { acesso, cfg };
}
const mensagemRecusa = (detalhe: Array<DiferencaOmie | { mensagem: string }>) => {
  const recusa = detalhe.find((d): d is { mensagem: string } => "mensagem" in d)?.mensagem;
  return recusa
    ? `${MENSAGEM_ESCRITA.recusada} Motivo informado pelo OMIE: ${recusa}`
    : MENSAGEM_ESCRITA.recusada;
};
/** Estado do único pedido de teste com alteração real. Ausente = escrita desligada. */
async function testeEscrita(
  db: SupabaseClient<Database>,
  empresaId: string,
): Promise<TesteEscrita | null> {
  const { data } = await omieDB(db)
    .from("mimo_omie_escrita_teste")
    .select("pedido_id,expira_em,reservado_em,resultado,detalhe")
    .eq("empresa_id", empresaId)
    .maybeSingle();
  if (!data) return null;
  const estado = data.resultado
    ? data.resultado
    : data.reservado_em
      ? "em_andamento"
      : new Date(data.expira_em).getTime() <= Date.now()
        ? "expirado"
        : "autorizado";
  return {
    pedidoId: data.pedido_id,
    estado,
    expiraEm: data.expira_em,
    detalhe: data.detalhe.filter((d): d is DiferencaOmie => "caminho" in d),
    mensagem:
      estado === "autorizado"
        ? "Pedido de teste autorizado. A alteração real ainda não foi enviada."
        : estado === "expirado"
          ? "A autorização do pedido de teste expirou."
          : estado === "em_andamento"
            ? MENSAGEM_ESCRITA.incerta
            : estado === "recusada"
              ? mensagemRecusa(data.detalhe)
              : MENSAGEM_ESCRITA[estado],
  };
}
export const statusOmieMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const acesso = await acessoOmie(context);
    const { configOmie } = await import("./mimo-omie.server");
    const cfg = configOmie();
    if (!cfg || cfg.empresaId !== acesso.empresaId)
      return {
        disponivel: false,
        mensagem: "Integração OMIE indisponível. Solicite a configuração à administração.",
      };
    const { error } = await omieDB(context.supabase)
      .from("mimo_omie_previas")
      .select("id")
      .eq("empresa_id", acesso.empresaId)
      .limit(1);
    const teste = error ? null : await testeEscrita(context.supabase, acesso.empresaId);
    return {
      disponivel: !error,
      mensagem: error
        ? "A auditoria da integração ainda não está disponível. Solicite a configuração à administração."
        : teste?.estado === "autorizado"
          ? `Modo de simulação, com alteração real liberada apenas para o pedido de teste ${teste.pedidoId}.`
          : "Modo de simulação: nenhuma alteração será enviada ao OMIE.",
      administrador: acesso.papel === "administrador",
      teste,
    };
  });

export const consultarOmieMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(consultarOmieSchema)
  .handler(async ({ context, data }) => {
    const { cfg } = await configuracao(context);
    const { consultarPedidoOmie, versaoOmie } = await import("./mimo-omie.server");
    const pedido = await consultarPedidoOmie(cfg, data.pedidoId);
    return {
      pedidoId: pedido.cabecalho.codigo_pedido,
      numero: pedido.cabecalho.numero_pedido ?? "",
      versao: await versaoOmie(cfg, pedido),
      editavel: pedido.infoCadastro.faturado === "N" && pedido.infoCadastro.cancelado === "N",
      itens: pedido.det.map((i) => ({
        itemId: i.ide.codigo_item,
        descricao: i.produto.descricao ?? "Item",
        cfop: i.produto.cfop,
      })),
    };
  });

export const prepararCfopMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(prepararCfopSchema)
  .handler(async ({ context, data }): Promise<PreviaCfop> => {
    const { acesso, cfg } = await configuracao(context);
    const { consultarPedidoOmie, idempotenciaPreviaOmie, versaoOmie } =
      await import("./mimo-omie.server");
    const pedido = await consultarPedidoOmie(cfg, data.pedidoId);
    const versao = await versaoOmie(cfg, pedido);
    if (versao !== data.versao)
      throw Error("O pedido mudou no OMIE. Consulte novamente antes de gerar a prévia.");
    const { mudancas } = alterarSomenteCfop(pedido, data.mudancas);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: id, error } = await omieDB(supabaseAdmin).rpc("mimo_omie_preparar", {
      p_empresa: acesso.empresaId,
      p_ator: context.userId,
      p_pedido: data.pedidoId,
      p_versao: versao,
      p_mudancas: mudancas,
      p_idempotencia: await idempotenciaPreviaOmie(versao, mudancas),
    });
    if (error || !id)
      throw Error(
        "Não foi possível registrar a prévia na auditoria. Nenhuma alteração foi enviada.",
      );
    const { data: previa, error: leitura } = await omieDB(context.supabase)
      .from("mimo_omie_previas")
      .select("id,expira_em")
      .eq("empresa_id", acesso.empresaId)
      .eq("ator_id", context.userId)
      .eq("id", id)
      .single();
    if (leitura || !previa) throw Error("Prévia indisponível. Consulte o pedido novamente.");
    return { id: previa.id, pedidoId: data.pedidoId, expiraEm: previa.expira_em, mudancas };
  });

export const confirmarCfopMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(confirmarCfopSchema)
  .handler(async ({ context, data }) => {
    const { acesso, cfg } = await configuracao(context);
    const { data: previa, error } = await omieDB(context.supabase)
      .from("mimo_omie_previas")
      .select("*")
      .eq("empresa_id", acesso.empresaId)
      .eq("ator_id", context.userId)
      .eq("id", data.previaId)
      .single();
    if (error || !previa) throw Error("Prévia indisponível.");
    if (previa.estado === "simulada") return { estado: "simulada" as const };
    if (previa.estado !== "previa")
      throw Error("Esta prévia não pode mais ser confirmada. Consulte novamente.");
    const { consultarPedidoOmie, versaoOmie } = await import("./mimo-omie.server");
    // Compare the full document, including taxes, and the configured app/enterprise.
    const pedido = await consultarPedidoOmie(cfg, previa.pedido_id);
    const versao = await versaoOmie(cfg, pedido);
    if (versao === previa.versao)
      alterarSomenteCfop(
        pedido,
        previa.mudancas.map((i) => ({ itemId: i.itemId, cfop: i.novo })),
      );
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: estado, error: gravacao } = await omieDB(supabaseAdmin).rpc(
      "mimo_omie_confirmar",
      {
        p_empresa: acesso.empresaId,
        p_ator: context.userId,
        p_id: previa.id,
        p_versao: versao,
      },
    );
    if (gravacao)
      throw Error(
        "Não foi possível registrar a confirmação. Nenhuma alteração foi enviada ao OMIE.",
      );
    if (estado !== "simulada")
      throw Error("A prévia expirou ou o pedido mudou. Consulte novamente antes de continuar.");
    // Deliberately no AlterarPedidoVenda call. Simulation cannot write remotely.
    return { estado: "simulada" as const };
  });

/** Administrador indica o único pedido em que a alteração real pode ser testada. */
export const autorizarTesteCfopMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(autorizarTesteSchema)
  .handler(async ({ context, data }) => {
    const { acesso, cfg } = await configuracao(context);
    if (acesso.papel !== "administrador")
      throw Error("Só a administração pode autorizar o pedido de teste.");
    // O pedido precisa existir e estar aberto no OMIE.
    const { consultarPedidoOmie } = await import("./mimo-omie.server");
    const pedido = await consultarPedidoOmie(cfg, data.pedidoId);
    if (pedido.infoCadastro.faturado !== "N" || pedido.infoCadastro.cancelado !== "N")
      throw Error("Escolha um pedido não faturado e não cancelado para o teste.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await omieDB(supabaseAdmin).rpc("mimo_omie_teste_autorizar", {
      p_empresa: acesso.empresaId,
      p_ator: context.userId,
      p_pedido: data.pedidoId,
    });
    if (error)
      throw Error(
        /Teste ja utilizado/.test(error.message)
          ? "O teste de alteração real já foi usado. Uma nova liberação depende da conferência da contabilidade."
          : "Não foi possível autorizar o pedido de teste.",
      );
    return { pedidoId: data.pedidoId };
  });

const RECUSA_RESERVA: Record<string, string> = {
  nao_autorizado: "Este pedido não é o pedido de teste autorizado. Nada foi enviado ao OMIE.",
  autorizacao_expirada: "A autorização do pedido de teste expirou. Nada foi enviado ao OMIE.",
  teste_usado: "O teste de alteração real já foi usado. Nada foi enviado ao OMIE.",
  previa_usada: "Esta prévia já foi usada. Consulte o pedido e gere outra.",
  expirada: "A prévia expirou. Consulte o pedido e gere outra.",
  obsoleta: "O pedido mudou no OMIE. Consulte novamente antes de continuar.",
};

/** Alteração real do CFOP, somente no pedido de teste autorizado. Uma tentativa, com conferência. */
export const aplicarCfopTesteMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(aplicarCfopSchema)
  .handler(async ({ context, data }) => {
    const { acesso, cfg } = await configuracao(context);
    const { data: previa, error } = await omieDB(context.supabase)
      .from("mimo_omie_previas")
      .select("*")
      .eq("empresa_id", acesso.empresaId)
      .eq("ator_id", context.userId)
      .eq("id", data.previaId)
      .single();
    if (error || !previa) throw Error("Prévia indisponível.");
    if (previa.estado !== "previa") throw Error(RECUSA_RESERVA.previa_usada);
    const { alterarPedidoOmie, consultarPedidoOmie, versaoOmie } =
      await import("./mimo-omie.server");
    const antes = await consultarPedidoOmie(cfg, previa.pedido_id);
    const versao = await versaoOmie(cfg, antes);
    if (versao !== previa.versao) throw Error(RECUSA_RESERVA.obsoleta);
    const { documento, mudancas } = alterarSomenteCfop(
      antes,
      previa.mudancas.map((i) => ({ itemId: i.itemId, cfop: i.novo })),
    );
    const payload = payloadAlteracaoCfop(documento);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = omieDB(supabaseAdmin);
    // Reserva durável antes do envio: consome a prévia e a autorização do pedido de teste.
    const reserva = await admin.rpc("mimo_omie_escrita_reservar", {
      p_empresa: acesso.empresaId,
      p_ator: context.userId,
      p_id: previa.id,
      p_versao: versao,
    });
    if (reserva.error) throw Error("Não foi possível reservar o teste. Nada foi enviado ao OMIE.");
    if (reserva.data !== "reservada")
      throw Error(RECUSA_RESERVA[reserva.data] ?? "Teste indisponível. Nada foi enviado ao OMIE.");

    let resultado: ResultadoEscrita;
    let detalhe: Array<DiferencaOmie | { mensagem: string }> = [];
    const resposta = await alterarPedidoOmie(cfg, previa.pedido_id, payload);
    if (resposta.tipo === "recusada") {
      resultado = "recusada";
      detalhe = [{ mensagem: resposta.mensagem }];
    } else if (resposta.tipo === "incerta") {
      resultado = "incerta";
    } else {
      // Leitura posterior: o que mudou além do CFOP?
      try {
        await new Promise((r) => setTimeout(r, ESPERA_CONFERENCIA_MS));
        const depois = await consultarPedidoOmie(cfg, previa.pedido_id);
        detalhe = diferencasAposCfop(antes, depois, mudancas).slice(0, 60);
        resultado = detalhe.length ? "divergente" : "aplicada";
      } catch {
        resultado = "incerta";
      }
    }
    const gravacao = await admin.rpc("mimo_omie_escrita_concluir", {
      p_empresa: acesso.empresaId,
      p_ator: context.userId,
      p_id: previa.id,
      p_resultado: resultado,
      p_detalhe: detalhe,
    });
    return {
      resultado,
      mensagem:
        (resultado === "recusada" ? mensagemRecusa(detalhe) : MENSAGEM_ESCRITA[resultado]) +
        (gravacao.error ? " O resultado não pôde ser registrado na auditoria." : ""),
      diferencas: detalhe.filter((d): d is DiferencaOmie => "caminho" in d),
    };
  });
/** Pausa antes da leitura de conferência; zero nos testes. */
const ESPERA_CONFERENCIA_MS = process.env.VITEST ? 0 : 1500;
