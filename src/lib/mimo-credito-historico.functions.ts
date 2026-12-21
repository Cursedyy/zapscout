import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  anularAnaliseSchema,
  decidirAnaliseSchema,
  decidirEtapaSchema,
  documentoAnaliseSchema,
  prepararAnexoSchema,
  registrarAnaliseSchema,
  salvarFluxoSchema,
} from "./mimo-credito-historico";
import { atenderSolicitacaoSchema, solicitarCreditoSchema } from "./mimo-credito-solicitacoes";

/**
 * Histórico de análise de crédito (migração 0077). Cada chamada revalida empresa fixa, vínculo
 * ativo e papel; as RPCs repetem a checagem no banco.
 */
async function contexto(context: {
  supabase: Parameters<typeof import("./mimo-leads.server").exigirMimo>[0];
  userId: string;
}) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const acesso = await exigirMimo(context.supabase, context.userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const srv = await import("./mimo-credito-historico.server");
  // As tabelas da 0077 ainda não estão nos tipos gerados.
  type Db = import("@supabase/supabase-js").SupabaseClient;
  return {
    acesso,
    db: context.supabase as unknown as Db,
    admin: supabaseAdmin as unknown as Db,
    srv,
  };
}

export const listarAnalisesCreditoMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { acesso, db, admin, srv } = await contexto(context);
    return srv.listarClientesCredito(db, acesso, admin);
  });

export const historicoCreditoClienteMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => z.object({ documento: documentoAnaliseSchema }).parse(v))
  .handler(async ({ context, data }) => {
    const { acesso, db, admin, srv } = await contexto(context);
    return srv.historicoCliente(db, acesso, data.documento, admin);
  });

export const prepararAnexoCreditoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => prepararAnexoSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { acesso, admin, srv } = await contexto(context);
    return srv.prepararAnexo(admin, acesso, data);
  });

export const registrarAnaliseCreditoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => registrarAnaliseSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { acesso, admin, srv } = await contexto(context);
    return srv.registrarAnalise(admin, acesso, data);
  });

export const decidirAnaliseCreditoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => decidirAnaliseSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { acesso, admin, srv } = await contexto(context);
    return srv.decidirAnalise(admin, acesso, data);
  });

export const decidirEtapaCreditoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => decidirEtapaSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { acesso, admin, srv } = await contexto(context);
    return srv.decidirEtapa(admin, acesso, data);
  });

export const fluxoCreditoMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { acesso, db, admin, srv } = await contexto(context);
    return srv.fluxoCredito(db, admin, acesso);
  });

export const salvarFluxoCreditoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => salvarFluxoSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { acesso, admin, srv } = await contexto(context);
    return srv.salvarFluxo(admin, acesso, data);
  });

export const anularAnaliseCreditoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => anularAnaliseSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { acesso, admin, srv } = await contexto(context);
    return srv.anularAnalise(admin, acesso, data);
  });

export const baixarAnexoCreditoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => z.object({ id: z.string().uuid() }).parse(v))
  .handler(async ({ context, data }) => {
    const { acesso, db, admin, srv } = await contexto(context);
    return srv.urlArquivoAnalise(db, admin, acesso, data.id);
  });

export const listarSolicitacoesCreditoMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { acesso, db, admin } = await contexto(context);
    const { listarSolicitacoes } = await import("./mimo-credito-solicitacoes.server");
    return listarSolicitacoes(db, admin, acesso);
  });

export const solicitarCreditoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => solicitarCreditoSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { acesso, admin } = await contexto(context);
    const { solicitarCredito } = await import("./mimo-credito-solicitacoes.server");
    return solicitarCredito(admin, acesso, data);
  });

export const atenderSolicitacaoCreditoMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => atenderSolicitacaoSchema.parse(v))
  .handler(async ({ context, data }) => {
    const { acesso, admin } = await contexto(context);
    const { atenderSolicitacao } = await import("./mimo-credito-solicitacoes.server");
    return atenderSolicitacao(admin, acesso, data);
  });
