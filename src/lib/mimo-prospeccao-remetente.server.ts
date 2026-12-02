import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { numeroConectadoMimo } from "./mimo-whatsapp";
import { tokenVinculoComercial } from "./mimo-recuperacao-remetente.server";

type DB = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      mimo_recuperacao_vinculo_ia: { Args: { _empresa: string }; Returns: string | null };
    };
  };
};

/**
 * Número de envio da prospecção em massa. Nunca é o número em que o agente de IA atende: um
 * bloqueio do WhatsApp por envio em massa não pode derrubar o atendimento. Números pessoais de
 * vendedor (finalidade "fechamento") também ficam fora, porque a resposta do contato não viraria
 * lead no painel.
 */
export type RemetenteProspeccao = {
  id: string;
  numero: string;
  permitido: boolean;
  motivo: string;
};

export async function remetentesProspeccao(
  db: SupabaseClient<Database>,
  empresa: string,
): Promise<RemetenteProspeccao[]> {
  // O service_role não tem SELECT em mimo_agente_config; o número do agente vem da mesma
  // função security definer que a recuperação de carrinhos usa.
  const [v, a] = await Promise.all([
    db.from("mimo_whatsapp_vinculos").select("*").eq("empresa_id", empresa),
    (db as unknown as SupabaseClient<DB>).rpc("mimo_recuperacao_vinculo_ia", { _empresa: empresa }),
  ]);
  if (v.error || a.error) throw Error("Não foi possível consultar os números de envio.");
  const linhas = v.data ?? [];
  const idIa = a.data ?? null;
  const ia = linhas.find((l) => l.id === idIa);
  const numeroIa = ia ? numeroConectadoMimo(ia.numero_comercial) : null;
  return linhas
    .filter((l) => l.ativo)
    .map((l) => {
      const numero = numeroConectadoMimo(l.numero_comercial);
      const motivo = !numero
        ? "Número ainda não confirmado."
        : l.id === idIa || (numeroIa && numero === numeroIa)
          ? "É o número do agente de atendimento."
          : idIa && !ia
            ? "Não foi possível conferir o número do agente."
            : "finalidade" in l && l.finalidade === "fechamento"
              ? "Número pessoal de vendedor."
              : "";
      return { id: l.id, numero: l.numero_comercial, permitido: !motivo, motivo };
    });
}

export async function tokenRemetenteProspeccao(
  db: SupabaseClient<Database>,
  empresa: string,
  id: string,
) {
  const opcoes = await remetentesProspeccao(db, empresa);
  if (!opcoes.some((l) => l.id === id && l.permitido))
    throw Error("o número de envio não pode mais ser usado na prospecção.");
  return tokenVinculoComercial(db, empresa, id);
}
