import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { obterRemetenteAgente } from "./mimo-agente-worker.server";
import { MARCAS_SEM_RESPOSTA } from "./mimo-agente-sem-resposta";
import { uazConfirmarGrupoQuentes, uazListarReacoesGrupoQuentes } from "./uazapi.server";

type Db = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      mimo_quentes_reacoes: { Args: { _acao: string; _p: Json }; Returns: Json };
    };
  };
};
type GrupoComAvisos = { empresa: string; vinculo: string; versao: number; jid: string; desde: string };

export async function sincronizarReacoesMimo() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as SupabaseClient<Db>;
  const consulta = await db.rpc("mimo_quentes_reacoes", { _acao: "consultar", _p: {} });
  if (consulta.error) throw Error("grupo_reacoes_configuracao_indisponivel");
  if (!consulta.data) return "sem_avisos";
  const destino = consulta.data as GrupoComAvisos;
  const token = await obterRemetenteAgente(destino.empresa, destino.vinculo);
  if (!token) return "remetente_indisponivel";
  const grupo = await uazConfirmarGrupoQuentes(token, destino.jid);
  // Reação no segundo aviso (sem resposta há 1 h) vale para o primeiro, que é o que o banco conhece.
  const segundos = await db.from("mimo_agente_alertas").select("message_id,erro").eq("empresa_id", destino.empresa)
    .gte("created_at", destino.desde).like("erro", MARCAS_SEM_RESPOSTA.enviado + ":%");
  if (segundos.error) throw Error("grupo_reacoes_segundo_aviso_indisponivel");
  const idCurto = (id: string) => id.split(":").at(-1)!;
  const primeiro = new Map((segundos.data ?? []).map((a) => [idCurto(a.erro!), a.message_id!]));
  const reacoes = (await uazListarReacoesGrupoQuentes(token, grupo, destino.desde))
    .map((r) => ({ ...r, alvo: primeiro.get(idCurto(r.alvo)) ?? r.alvo }));
  let atendidos = 0;
  for (let inicio = 0; inicio < reacoes.length; inicio += 100) {
    const r = await db.rpc("mimo_quentes_reacoes", {
      _acao: "registrar",
      _p: { ...destino, reacoes: reacoes.slice(inicio, inicio + 100) },
    });
    if (r.error) throw Error("grupo_reacoes_registro_indisponivel");
    if (typeof r.data === "number") atendidos += r.data;
  }
  return { observadas: reacoes.length, atendidos };
}
