import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  campanhaMimoSchema,
  podeGerenciarCampanhas,
  prepararArteSchema,
  statusCampanhaMimoSchema,
  type ArteCampanha,
} from "./mimo-campanhas";

export const listarCampanhasMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(context.supabase, context.userId);
    const { data, error } = await context.supabase
      .from("mimo_campanhas_comerciais")
      .select("id,nome,inicio,fim,produtos,condicoes,status,versao,updated_at,imagens")
      .eq("empresa_id", acesso.empresaId)
      .order("inicio", { ascending: false });
    if (error) throw new Error("Não foi possível carregar as campanhas. Tente novamente.");
    const { linksDasArtes } = await import("./mimo-campanhas-arte.server");
    const artes = (c: (typeof data)[number]) => c.imagens as unknown as ArteCampanha[];
    const links = await linksDasArtes(data.flatMap((c) => artes(c).map((a) => a.path)));
    return {
      campanhas: data.map((c) => ({
        ...c,
        status: statusCampanhaMimoSchema.parse(c.status),
        imagens: artes(c).map((a) => ({ ...a, url: links.get(a.path) ?? null })),
      })),
      podeGerenciar: podeGerenciarCampanhas(acesso.papel),
    };
  });

export const salvarCampanhaMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => campanhaMimoSchema.parse(v))
  .handler(async ({ data, context }) => {
    const acesso = await exigirGestaoCampanhas(context);
    const { id, versao, ...campos } = data;
    if (campos.imagens?.length) {
      const { conferirArtes } = await import("./mimo-campanhas-arte.server");
      await conferirArtes(acesso.empresaId, id, campos.imagens);
    }
    const query = id
      ? context.supabase
          .from("mimo_campanhas_comerciais")
          .update(campos)
          .eq("empresa_id", acesso.empresaId)
          .eq("id", id)
          .eq("versao", versao!)
      : context.supabase
          .from("mimo_campanhas_comerciais")
          .insert({ ...campos, empresa_id: acesso.empresaId });
    const { data: salvo, error } = await query.select("id").maybeSingle();
    if (error)
      throw new Error("Não foi possível salvar a campanha. Confira os campos e tente novamente.");
    if (!salvo)
      throw new Error("A campanha foi alterada por outra pessoa. Reabra a edição para atualizar.");
    return salvo;
  });

async function exigirGestaoCampanhas(context: {
  supabase: SupabaseClient<Database>;
  userId: string;
}) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const acesso = await exigirMimo(context.supabase, context.userId);
  if (!podeGerenciarCampanhas(acesso.papel))
    throw new Error("Somente administração, gestão e marketing podem editar campanhas.");
  return acesso;
}

export const prepararArteCampanhaMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v: unknown) => prepararArteSchema.parse(v))
  .handler(async ({ data, context }) => {
    const acesso = await exigirGestaoCampanhas(context);
    const { prepararArte } = await import("./mimo-campanhas-arte.server");
    return prepararArte(acesso.empresaId, context.userId, data.mime);
  });

export const redesCampanhaMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const acesso = await exigirGestaoCampanhas(context);
    const { redesDaCarteira } = await import("./mimo-campanhas-arte.server");
    return redesDaCarteira(acesso.empresaId);
  });
