import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { arvoreSchema, ehArvore, type Arvore } from "./mimo-arvore";

type Documento = {
  id: string;
  empresa_id: string;
  tipo: "base" | "cenario";
  versao: number;
  dados: unknown;
  updated_at: string;
};
type Historico = {
  empresa_id: string;
  documento_id: string;
  versao: number;
  autor: string;
  origem: string | null;
  created_at: string;
};
type DB = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables" | "Functions"> & {
    Tables: Database["public"]["Tables"] & {
      mimo_pricing_documentos: { Row: Documento; Insert: never; Update: never; Relationships: [] };
      mimo_pricing_historico: { Row: Historico; Insert: never; Update: never; Relationships: [] };
    };
    Functions: Omit<Database["public"]["Functions"], "mimo_pricing_salvar"> & {
      mimo_pricing_salvar: {
        Args: {
          _empresa: string;
          _id: string | null;
          _versao: number;
          _tipo: string;
          _dados: Json;
          _hash: string | null;
          _origem: string | null;
        };
        Returns: string;
      };
    };
  };
};

async function acesso(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { exigirMimo } = await import("./mimo-leads.server");
  const a = await exigirMimo(context.supabase, context.userId);
  // Custos e margens são exclusivos da administração e da gestão (também garantido por RLS e RPC).
  if (!["administrador", "gestor"].includes(a.papel))
    throw Error("Acesso exclusivo à administração e gestão.");
  return { ...a, db: context.supabase as unknown as SupabaseClient<DB> };
}

function mensagemRpc(mensagem: string) {
  if (/SKU\/canal inv/i.test(mensagem))
    return "O banco ainda não aceita o canal TikTok Shop. A atualização do banco (migração 0069) precisa ser aplicada.";
  if (/Arquivo j/i.test(mensagem))
    return "Esta mesma planilha já foi importada. Altere-a ou edite os valores direto no painel.";
  if (/Estudo alterado/i.test(mensagem))
    return "Outra pessoa salvou a Árvore Comercial agora há pouco. Recarregue antes de salvar.";
  if (/Acesso negado/i.test(mensagem)) return "Acesso exclusivo à administração e gestão.";
  return "Não foi possível salvar a Árvore Comercial.";
}

async function baseAtual(a: Awaited<ReturnType<typeof acesso>>) {
  const { data, error } = await a.db
    .from("mimo_pricing_documentos")
    .select("id,empresa_id,tipo,versao,dados,updated_at")
    .eq("empresa_id", a.empresaId)
    .eq("tipo", "base")
    .maybeSingle();
  if (error) throw Error("Não foi possível carregar a Árvore Comercial.");
  return data;
}

export const carregarArvoreMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const a = await acesso(context);
    const base = await baseAtual(a);
    const historico = base
      ? await a.db
          .from("mimo_pricing_historico")
          .select("versao,autor,origem,created_at")
          .eq("empresa_id", a.empresaId)
          .eq("documento_id", base.id)
          .order("versao", { ascending: false })
          .limit(15)
      : { data: [], error: null };
    if (historico.error) throw Error("Não foi possível carregar o histórico.");
    const valido = base && ehArvore(base.dados) ? arvoreSchema.safeParse(base.dados) : null;
    return {
      id: base?.id ?? null,
      versao: base?.versao ?? 0,
      atualizadoEm: base?.updated_at ?? null,
      // Base antiga (modelo anterior, com volumes e políticas): fica no histórico e pede nova importação.
      legado: !!base && !valido?.success,
      dados: valido?.success ? valido.data : null,
      historico: (historico.data ?? []).map((h) => ({
        versao: h.versao,
        origem: h.origem,
        em: h.created_at,
        autor: h.autor === context.userId ? "Você" : "Outro membro da gestão",
      })),
    };
  });

const entradaSalvar = z
  .object({
    id: z.string().uuid().nullable(),
    versao: z.number().int().nonnegative(),
    dados: arvoreSchema,
  })
  .strict();

async function gravar(
  a: Awaited<ReturnType<typeof acesso>>,
  id: string | null,
  versao: number,
  dados: Arvore,
  hash: string | null,
  origem: string | null,
) {
  const { data, error } = await a.db.rpc("mimo_pricing_salvar", {
    _empresa: a.empresaId,
    _id: id,
    _versao: versao,
    _tipo: "base",
    _dados: dados as unknown as Json,
    _hash: hash,
    _origem: origem,
  });
  if (error) {
    console.error("mimo arvore salvar", error.code);
    throw Error(mensagemRpc(error.message));
  }
  return data;
}

export const salvarArvoreMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => entradaSalvar.parse(v))
  .handler(async ({ context, data }) => {
    const a = await acesso(context);
    return { id: await gravar(a, data.id, data.versao, data.dados, null, "Edição no painel") };
  });

const entradaImportar = z
  .object({
    id: z.string().uuid().nullable(),
    versao: z.number().int().nonnegative(),
    arquivo: z.string().trim().min(1).max(200),
    dados: arvoreSchema,
  })
  .strict();

export const importarArvoreMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((v) => entradaImportar.parse(v))
  .handler(async ({ context, data }) => {
    const a = await acesso(context);
    // O hash cobre o conteúdo normalizado: a mesma planilha não é importada duas vezes.
    const { sha256Hex } = await import("./mimo-meta-ads");
    const hash = await sha256Hex(
      JSON.stringify({
        canais: data.dados.canais,
        linhas: data.dados.linhas,
        formacao: data.dados.formacao,
      }),
    );
    return {
      id: await gravar(a, data.id, data.versao, data.dados, hash, `Planilha ${data.arquivo}`),
    };
  });
