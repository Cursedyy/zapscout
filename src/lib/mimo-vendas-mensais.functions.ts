import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { exigirMimo } from "./mimo-leads.server";
import { z } from "zod";
import { calcularVendasMensais, edicaoVendasSchema, metaDoRegistro, montarDemonstrativoMes } from "./mimo-vendas-mensais";
import { hojeMimo } from "./mimo-periodo";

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

export const consultaVendasSchema = z.object({ competencia: z.iso.date().regex(/-01$/).optional() }).strict();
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
    return { ...calcularVendasMensais(escolhido), competencias: registros.map((r) => r.competencia) };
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
    return calcularVendasMensais(resposta.data);
  });
