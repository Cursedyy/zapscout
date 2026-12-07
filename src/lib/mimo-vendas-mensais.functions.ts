import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { exigirMimo } from "./mimo-leads.server";
import { z } from "zod";
import { calcularVendasMensais, edicaoVendasSchema, INICIO_PEDIDOS_NO_REALIZADO, metaDoRegistro, montarDemonstrativoMes, STATUS_FORA_DO_REALIZADO } from "./mimo-vendas-mensais";
import { hojeMimo, limitesMes } from "./mimo-periodo";
import { contaNasVendas } from "./mimo-pedido";

type BancoVendas = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & { mimo_vendas_mensais: {
      Row: { empresa_id: string; competencia: string; demonstrativo: Json; ajustes: Json };
      Insert: { empresa_id: string; competencia: string; demonstrativo: Json; ajustes?: Json };
      Update: never; Relationships: [];
    } };
    Functions: Database["public"]["Functions"] & { mimo_vendas_definir_valor: {
      Args: { _empresa: string; _competencia: string; _dia: string | null; _esperado: number; _valor: number };
      Returns: Json;
    } };
  };
};

async function gestao(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { empresaId, papel } = await exigirMimo(context.supabase, context.userId);
  if (papel !== "administrador" && papel !== "gestor") throw Error("Acesso negado.");
  return { empresaId, db: context.supabase as unknown as SupabaseClient<BancoVendas> };
}

const diaBrasilia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * Soma em centavos, por data de criação (horário de Brasília), os pedidos do Tira-pedido
 * entre `inicio` e `fim` (datas, inclusive), fora rascunhos, cancelados e pedidos de amostra. Lê pela view segura
 * com o cliente de quem consulta (a RLS decide o que entra). O frete cobrado do cliente fica de
 * fora: entra o total menos o frete quando quem paga é o cliente (frete da MiMo já não está no total).
 * Antes de INICIO_PEDIDOS_NO_REALIZADO não lê nada: esses meses vieram completos da planilha.
 */
export async function pedidosPorDataMimo(supabase: SupabaseClient<Database>, empresaId: string, inicio: string, fim: string) {
  const somas: Record<string, number> = {};
  if (inicio < INICIO_PEDIDOS_NO_REALIZADO) inicio = INICIO_PEDIDOS_NO_REALIZADO;
  if (fim < inicio) return somas;
  await percorrerPedidosVendidos(supabase, empresaId, inicio, fim, (p, data) => {
    const frete = p.fretePagador === "cliente" ? Number(p.frete ?? 0) : 0;
    somas[data] = (somas[data] ?? 0) + Number(p.total ?? 0) - frete;
  });
  return somas;
}

/**
 * Quantos pedidos do Tira-pedido foram feitos em cada dia (horário de Brasília), com as mesmas regras das
 * vendas diárias (fora rascunhos, cancelados e amostras), sem o corte de dez/2026: é só contagem, não soma
 * com a planilha. Usado na linha "Pedidos fechados" do gráfico Evolução por dia.
 */
export async function pedidosContadosPorDataMimo(supabase: SupabaseClient<Database>, empresaId: string, inicio: string, fim: string) {
  const contagem: Record<string, number> = {};
  await percorrerPedidosVendidos(supabase, empresaId, inicio, fim, (_p, data) => {
    contagem[data] = (contagem[data] ?? 0) + 1;
  });
  return contagem;
}

type PedidoVendido = { total: number | null; frete: number | null; fretePagador: string | null; amostra: string | null; created_at: string };
async function percorrerPedidosVendidos(
  supabase: SupabaseClient<Database>, empresaId: string, inicio: string, fim: string,
  cada: (p: PedidoVendido, data: string) => void,
) {
  const { tiraClient } = await import("./mimo-pedido-db");
  const db = tiraClient(supabase);
  for (let de = 0; de < 20000; de += 1000) {
    const r = await db.from("mimo_tira_pedidos_seguros").select("id,total,frete,status,created_at,fretePagador:documento->>fretePagador,amostra:documento->>amostra")
      .eq("empresa_id", empresaId)
      .not("status", "in", `(${STATUS_FORA_DO_REALIZADO.join(",")})`)
      .gte("created_at", `${inicio}T00:00:00-03:00`)
      .lte("created_at", `${fim}T23:59:59.999-03:00`)
      .order("id", { ascending: true }).range(de, de + 999);
    if (r.error) throw Error("Não foi possível somar os pedidos nas vendas diárias.");
    const linhas = (r.data ?? []) as unknown as PedidoVendido[];
    for (const p of linhas) {
      if (!contaNasVendas(p.amostra)) continue; // pedido de amostra não soma nas vendas
      cada(p, diaBrasilia.format(new Date(p.created_at)));
    }
    if (linhas.length < 1000) break;
  }
}
const pedidosDoMes = (supabase: SupabaseClient<Database>, empresaId: string, competencia: string) =>
  pedidosPorDataMimo(supabase, empresaId, competencia, limitesMes(competencia).fim);

export const consultaVendasSchema =z.object({ competencia: z.iso.date().regex(/-01$/).optional() }).strict();
type Registro = { competencia: string; demonstrativo: Json; ajustes: Json };

/**
 * Abre o mês corrente quando ele ainda não existe, no formato da planilha importada:
 * meta copiada do último mês e nada realizado. Só cria; nunca altera um mês existente.
 * Chamado apenas depois de conferir que quem consulta é administrador ou gestor.
 */
export async function abrirMesCorrente(empresaId: string, registros: Registro[], agora = Date.now()) {
  const competencia = `${hojeMimo(agora).slice(0, 7)}-01`;
  const anterior = registros.find((r) => r.competencia < competencia);
  if (registros.some((r) => r.competencia === competencia) || !anterior) return false;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as SupabaseClient<BancoVendas>;
  const { error } = await db.from("mimo_vendas_mensais").upsert({
    empresa_id: empresaId, competencia, ajustes: {},
    demonstrativo: montarDemonstrativoMes(competencia, metaDoRegistro(anterior)) as unknown as NonNullable<Json>,
  }, { onConflict: "empresa_id,competencia", ignoreDuplicates: true });
  if (error) throw Error("Não foi possível abrir o mês de vendas.");
  return true;
}

export const consultarVendasMensais = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => consultaVendasSchema.parse(v ?? {}))
  .handler(async ({ context, data }) => {
    const { empresaId, db } = await gestao(context);
    const ler = async () => {
      const r = await db.from("mimo_vendas_mensais")
        .select("competencia,demonstrativo,ajustes").eq("empresa_id", empresaId)
        .order("competencia", { ascending: false }).limit(36);
      if (r.error) throw Error("Não foi possível carregar o acompanhamento de vendas.");
      return r.data ?? [];
    };
    let registros = await ler();
    if (!data?.competencia && await abrirMesCorrente(empresaId, registros)) registros = await ler();
    const escolhido = data?.competencia ? registros.find((r) => r.competencia === data.competencia) : registros[0];
    if (!escolhido) return null;
    const pedidos = await pedidosDoMes(context.supabase, empresaId, escolhido.competencia);
    return { ...calcularVendasMensais(escolhido, pedidos, hojeMimo()), competencias: registros.map((r) => r.competencia) };
  });

export const salvarValorVendas = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => edicaoVendasSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { empresaId, db } = await gestao(context);
    const resposta = await db.rpc("mimo_vendas_definir_valor", {
      _empresa: empresaId, _competencia: data.competencia, _dia: data.dia as string, _esperado: data.esperado, _valor: data.valor,
    });
    if (resposta.error?.code === "40001") throw Error("Outra pessoa alterou este valor. Cancele a edição e confira o valor atualizado.");
    if (resposta.error) throw Error("Não foi possível salvar. Atualize a tabela e tente novamente.");
    return calcularVendasMensais(resposta.data, await pedidosDoMes(context.supabase, empresaId, data.competencia), hojeMimo());
  });
