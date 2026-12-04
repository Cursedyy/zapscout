import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  apurarComissoes,
  diaEmSaoPaulo,
  mesesDoPeriodo,
  taxasDoMes,
  vigenteNoMes,
  type PedidoComissao,
} from "./mimo-comissao-time";
import { contaNasVendas } from "./mimo-pedido";

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const mesIso = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/);
export const PAPEIS_VENDAS_VENDEDOR = ["administrador", "gestor", "administrativo"] as const;
/** Só estes papéis alteram taxas e metas de comissão (a RPC confere de novo). */
export const PAPEIS_CONFIG_COMISSAO = ["administrador", "gestor"] as const;

/** Sales per responsible member for management and billing, with the internal team's commission
 * by payment method. Orders are read through the caller-scoped safe view (RLS decides visibility);
 * only the products value, status, payment method, creation date and owner are used. Every amount
 * (sold, billed, goal and commission) is the order's stored `produtos`: non-gift items after item and
 * general discounts, without customer freight and without the card fee passed to the customer. */
export const vendasPorVendedorMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z
      .object({ inicio: dataIso, fim: dataIso })
      .refine((p) => p.inicio <= p.fim, "Período inválido.")
      .refine(
        (p) => mesesDoPeriodo(p.inicio, p.fim).meses.length <= 24,
        "Escolha no máximo 24 meses.",
      )
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const a = await exigirMimo(context.supabase, context.userId);
    if (!(PAPEIS_VENDAS_VENDEDOR as readonly string[]).includes(a.papel))
      throw Error("Acesso negado.");
    const { tiraClient } = await import("./mimo-pedido-db");
    const db = tiraClient(context.supabase);
    // A meta é apurada por mês inteiro: busca os meses-calendário completos que o período toca.
    const { buscarDe, buscarAte } = mesesDoPeriodo(data.inicio, data.fim);
    const pedidos: PedidoComissao[] = [];
    for (let de = 0; de < 30000; de += 1000) {
      const r = await db
        .from("mimo_tira_pedidos_seguros")
        .select(
          "id,produtos,status,created_at,forma:documento->pagamento->>forma,responsavel:documento->>responsavelId,responsavelPedido:documento->>responsavelPedidoId,amostra:documento->>amostra",
        )
        .eq("empresa_id", a.empresaId)
        .gte("created_at", `${buscarDe}T00:00:00-03:00`)
        .lte("created_at", `${buscarAte}T23:59:59.999-03:00`)
        .order("id", { ascending: true })
        .range(de, de + 999);
      if (r.error) throw Error("Não foi possível carregar as vendas.");
      const linhas = (r.data ?? []) as unknown as {
        produtos: number | null;
        status: string;
        created_at: string;
        forma: string | null;
        responsavel: string | null;
        responsavelPedido: string | null;
        amostra: string | null;
      }[];
      for (const p of linhas) {
        // Pedido de amostra não é venda: fica fora de vendido, faturado, meta e comissão.
        if (!contaNasVendas(p.amostra)) continue;
        const dia = diaEmSaoPaulo(p.created_at);
        pedidos.push({
          total: Number(p.produtos ?? 0),
          status: p.status,
          responsavelId: p.responsavelPedido || p.responsavel || null,
          forma: p.forma,
          mes: `${dia.slice(0, 7)}-01`,
          noPeriodo: dia >= data.inicio && dia <= data.fim,
        });
      }
      if (linhas.length < 1000) break;
    }
    const { nomesResponsaveis } = await import("./mimo-pedidos-contexto.server");
    const { lerConfigComissaoTime } = await import("./mimo-comissao-time.server");
    const [nomes, config] = await Promise.all([
      nomesResponsaveis(context.supabase, { empresaId: a.empresaId, papel: a.papel }),
      lerConfigComissaoTime(context.supabase, a.empresaId),
    ]);
    const equipe = [...nomes.entries()]
      .map(([id, nome]) => ({ id, nome }))
      .sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR"));
    if (nomes.has(context.userId)) nomes.set(context.userId, `${nomes.get(context.userId)} (você)`);
    const mesFim = `${data.fim.slice(0, 7)}-01`;
    return {
      linhas: apurarComissoes(pedidos, nomes, config.taxas, config.metas),
      taxas: taxasDoMes(config.taxas, mesFim),
      migracaoPendente: config.pendente,
      podeEditar:
        !config.pendente && (PAPEIS_CONFIG_COMISSAO as readonly string[]).includes(a.papel),
      mesFim,
      // Metas vigentes no mês de "Até", por membro que pode ser responsável (para o diálogo de configuração).
      metas: equipe.map((m) => {
        const vigente = vigenteNoMes(
          config.metas.filter((x) => x.vendedorId === m.id),
          mesFim,
        );
        return {
          vendedorId: m.id,
          nome: m.nome,
          metaCentavos: vigente?.metaCentavos ?? null,
          vigenteDesde: vigente?.vigenteDesde ?? null,
        };
      }),
      versoes: {
        taxas: config.taxas.find((t) => t.vigenteDesde === mesFim)?.versao ?? 0,
        metas: Object.fromEntries(
          config.metas
            .filter((m) => m.vigenteDesde === mesFim)
            .map((m) => [m.vendedorId, m.versao]),
        ) as Record<string, number>,
      },
    };
  });

async function gestaoComissao(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const a = await exigirMimo(context.supabase, context.userId);
  if (!(PAPEIS_CONFIG_COMISSAO as readonly string[]).includes(a.papel))
    throw Error("Acesso negado.");
  const { comissaoDb, migracaoAusente } = await import("./mimo-comissao-time.server");
  return { empresaId: a.empresaId, db: comissaoDb(context.supabase), migracaoAusente };
}

function erroGravacao(e: { code?: string }, ausente: boolean): never {
  if (ausente) throw Error("A migração 0078 ainda não foi aplicada: não dá para salvar.");
  if (e.code === "40001")
    throw Error("Outra pessoa alterou este valor. Feche e abra de novo para ver o atual.");
  if (e.code === "42501") throw Error("Acesso negado.");
  if (e.code === "22023") throw Error("Valor inválido.");
  throw Error("Não foi possível salvar. Tente novamente.");
}

const bps = z.number().int().min(0).max(5000);
export const salvarTaxasComissaoTime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z
      .object({
        vigenteDesde: mesIso,
        versao: z.number().int().min(0),
        pixBps: bps,
        cartaoBps: bps,
        boletoBps: bps,
        pixMetaBps: bps,
        cartaoMetaBps: bps,
        boletoMetaBps: bps,
      })
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const { empresaId, db, migracaoAusente } = await gestaoComissao(context);
    const r = await db.rpc("mimo_comissao_time_definir_taxas", {
      _empresa: empresaId,
      _vigente_desde: data.vigenteDesde,
      _versao: data.versao,
      _pix_bps: data.pixBps,
      _cartao_bps: data.cartaoBps,
      _boleto_bps: data.boletoBps,
      _pix_meta_bps: data.pixMetaBps,
      _cartao_meta_bps: data.cartaoMetaBps,
      _boleto_meta_bps: data.boletoMetaBps,
    });
    if (r.error) erroGravacao(r.error, migracaoAusente(r.error));
    return { versao: r.data };
  });

export const salvarMetaComissaoTime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) =>
    z
      .object({
        vendedorId: z.string().uuid(),
        vigenteDesde: mesIso,
        versao: z.number().int().min(0),
        metaCentavos: z.number().int().min(1).max(99_999_999_999).nullable(),
      })
      .parse(v),
  )
  .handler(async ({ context, data }) => {
    const { empresaId, db, migracaoAusente } = await gestaoComissao(context);
    const r = await db.rpc("mimo_comissao_time_definir_meta", {
      _empresa: empresaId,
      _vendedor: data.vendedorId,
      _vigente_desde: data.vigenteDesde,
      _versao: data.versao,
      _meta_centavos: data.metaCentavos,
    });
    if (r.error) erroGravacao(r.error, migracaoAusente(r.error));
    return { versao: r.data };
  });
