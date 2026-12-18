import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { chipsDaEmpresa, statusVinculo } from "./mimo-central-disparos.server";
import { finalNumero, type StatusChip } from "./mimo-central-disparos";

const banco = () => supabaseAdmin as unknown as SupabaseClient;
const UM_DIA = 86_400_000;

export type DependenciasVigia = {
  agora(): Date;
  empresas(): Promise<string[]>;
  chips(empresa: string): Promise<{ id: string; numero: string }[]>;
  status(empresa: string, id: string): Promise<StatusChip>;
  /** Administração e gestão, menos quem já recebeu este aviso desde a data. */
  destinatarios(empresa: string, titulo: string, desde: Date): Promise<string[]>;
  avisar(usuarios: string[], titulo: string): Promise<void>;
};

/**
 * Chip de disparo que caiu vira aviso no sino da administração e da gestão, uma vez por dia
 * enquanto continuar fora. Roda no cron de 5 minutos, mas só confere a cada meia hora.
 */
export async function vigiarChips(
  d: DependenciasVigia,
): Promise<"aguardando" | { caidos: number }> {
  const agora = d.agora();
  if (agora.getMinutes() % 30 >= 5) return "aguardando";
  let caidos = 0;
  for (const empresa of await d.empresas())
    for (const chip of await d.chips(empresa)) {
      if ((await d.status(empresa, chip.id)) !== "desconectado") continue;
      caidos += 1;
      const titulo = `Chip final ${finalNumero(chip.numero)} desconectado`;
      const quem = await d.destinatarios(empresa, titulo, new Date(agora.getTime() - UM_DIA));
      if (quem.length) await d.avisar(quem, titulo);
    }
  return { caidos };
}

export async function executarVigiaChips() {
  const db = banco();
  return vigiarChips({
    agora: () => new Date(),
    empresas: async () => {
      const r = await db
        .from("mimo_whatsapp_vinculos")
        .select("empresa_id")
        .eq("ativo", true)
        .eq("finalidade", "entrada")
        .not("instancia_id", "is", null);
      if (r.error) throw Error("vigia_empresas_falhou");
      return [...new Set((r.data ?? []).map((x) => x.empresa_id as string))];
    },
    chips: async (empresa) => {
      const [todos, fora] = await Promise.all([
        chipsDaEmpresa(empresa),
        db
          .from("mimo_disparo_chips")
          .select("vinculo_id")
          .eq("empresa_id", empresa)
          .not("aposentado_em", "is", null),
      ]);
      if (fora.error) throw Error("vigia_chips_falhou");
      const aposentados = new Set((fora.data ?? []).map((x) => x.vinculo_id as string));
      return todos
        .filter((v) => v.ativo && !aposentados.has(v.id))
        .map((v) => ({ id: v.id, numero: v.numero_comercial }));
    },
    status: async (empresa, id) => (await statusVinculo(empresa, id)).status,
    destinatarios: async (empresa, titulo, desde) => {
      const m = await db
        .from("empresa_membros")
        .select("user_id")
        .eq("empresa_id", empresa)
        .eq("ativo", true)
        .in("papel", ["administrador", "gestor"]);
      if (m.error) throw Error("vigia_membros_falhou");
      const ids = [...new Set((m.data ?? []).map((x) => x.user_id as string))];
      const n = await db
        .from("notificacoes")
        .select("user_id")
        .in("user_id", ids)
        .eq("titulo", titulo)
        .gte("created_at", desde.toISOString());
      if (n.error) throw Error("vigia_avisos_falhou");
      const avisados = new Set((n.data ?? []).map((x) => x.user_id as string));
      return ids.filter((id) => !avisados.has(id));
    },
    avisar: async (usuarios, titulo) => {
      const r = await db.from("notificacoes").insert(
        usuarios.map((user_id) => ({
          user_id,
          tipo: "whatsapp",
          titulo,
          descricao:
            "Veja no celular do chip se há aviso de restrição do WhatsApp. Se houver, espere terminar antes de reconectar.",
          link: "/mimo/whatsapp",
        })),
      );
      if (r.error) throw Error("vigia_aviso_falhou");
    },
  });
}
