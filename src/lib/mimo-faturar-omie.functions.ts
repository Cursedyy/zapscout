import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { pedidoSchema, type Recebimento } from "@/lib/mimo-pedido";
import { erroTransicao, opcoesStatus } from "@/lib/mimo-tira-regras";
import {
  cruzarNotasPedidos,
  periodoFaturarOmieSchema,
  type LinhaFaturar,
  type PedidoJaFaturado,
  type PedidoParaFaturar,
  type PeriodoFaturarOmie,
} from "@/lib/mimo-faturar-omie";

export const MENSAGEM_OMIE_INDISPONIVEL_FATURAR =
  "Integração Omie indisponível: as credenciais do Omie da MiMo não estão configuradas no servidor.";

export type RespostaFaturarOmie =
  | { disponivel: false; mensagem: string }
  | {
      disponivel: true;
      periodo: PeriodoFaturarOmie;
      linhas: LinhaFaturar[];
      notasLidas: number;
      notasSemDocumento: number;
      pedidosIgnorados: number;
      geradoEm: string;
    };

const LIMITE_PEDIDOS = 1000;

/**
 * Sugere a NF do Omie de cada pedido confirmado (SOMENTE LEITURA: ListarNF e pedidos).
 * Só quem pode faturar consulta. O faturamento em si continua em alterarStatusPedidoMimo.
 */
export const conferirFaturamentoOmieMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => periodoFaturarOmieSchema.parse(v))
  .handler(async ({ context, data }): Promise<RespostaFaturarOmie> => {
    const { exigirMimo } = await import("@/lib/mimo-leads.server");
    const a = await exigirMimo(context.supabase, context.userId);
    if (!opcoesStatus(a.papel, "confirmado").includes("faturado")) throw Error("Acesso negado.");
    const { tiraPersistenciaAtiva } = await import("@/lib/mimo-tira.server");
    if (!tiraPersistenciaAtiva())
      return { disponivel: false, mensagem: "Gravação do Tira-pedido aguardando ativação." };
    const { configOmie } = await import("./mimo-omie.server");
    const cfg = configOmie();
    if (!cfg || cfg.empresaId !== a.empresaId)
      return { disponivel: false, mensagem: MENSAGEM_OMIE_INDISPONIVEL_FATURAR };

    const { tiraClient } = await import("@/lib/mimo-pedido-db");
    const r = await tiraClient(context.supabase)
      .from("mimo_tira_pedidos_seguros")
      .select("*")
      .eq("empresa_id", a.empresaId)
      .in("status", ["confirmado", "faturado", "enviado", "entregue"])
      .order("updated_at", { ascending: false })
      .limit(LIMITE_PEDIDOS);
    if (r.error) throw Error("Não foi possível carregar os pedidos.");

    const { comprasAnterioresMimo } = await import("./mimo-politica-credito.server");
    const { ehPrimeiraCompra, totalRecebido } = await import("./mimo-politica-credito");
    const anteriores = await comprasAnterioresMimo(a.empresaId);
    const pedidos: PedidoParaFaturar[] = [];
    const faturados: PedidoJaFaturado[] = [];
    let pedidosIgnorados = 0;
    for (const linha of r.data ?? []) {
      const doc = pedidoSchema.safeParse(linha.documento);
      if (!doc.success) {
        pedidosIgnorados++;
        continue;
      }
      const documento = doc.data.faturamento.cnpj;
      if (linha.status === "confirmado") {
        const comData = {
          ...doc.data,
          pagamento: { ...doc.data.pagamento, faturadoEm: data.ate },
        };
        pedidos.push({
          id: linha.id,
          numero: linha.numero,
          versao: linha.versao,
          cliente: doc.data.faturamento.razaoSocial || doc.data.cliente,
          documento,
          total: linha.total,
          produtos: linha.produtos,
          bloqueio: erroTransicao(
            a.papel,
            "confirmado",
            "faturado",
            comData,
            linha.pix as Recebimento,
            {
              primeiraCompra: ehPrimeiraCompra(linha.id, linha.lead_id, documento, anteriores),
              recebido: totalRecebido((linha.recebimentos as Recebimento[] | null) ?? []),
            },
          ),
        });
      } else {
        faturados.push({
          documento,
          faturadoEm: doc.data.pagamento.faturadoEm,
          total: linha.total,
          produtos: linha.produtos,
        });
      }
    }

    const { listarNotasSaidaOmie } = await import("./mimo-representantes-omie.server");
    const notas = await listarNotasSaidaOmie(cfg, data);
    return {
      disponivel: true,
      periodo: data,
      linhas: cruzarNotasPedidos({
        notas: notas.notas.map(({ id, numero, emissao, documento, valor }) => ({
          id,
          numero,
          emissao,
          documento,
          valor,
        })),
        pedidos,
        faturados,
      }),
      notasLidas: notas.notas.length,
      notasSemDocumento: notas.notas.filter((n) => !n.documento).length,
      pedidosIgnorados,
      geradoEm: new Date().toISOString(),
    };
  });
