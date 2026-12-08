import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  alterarFeedbackMimoSchema,
  avisoFeedbackConcluido,
  baixarAnexoFeedbackSchema,
  BUCKET_FEEDBACK_ANEXOS,
  FEEDBACK_ANEXO_BYTES,
  nomeAnexoFeedback,
  prepararAnexoFeedbackSchema,
  cursorFeedbackMimoSchema,
  lerEstadoFeedbackMimo,
  novoFeedbackMimoSchema,
} from "./mimo-feedback";

const POR_PAGINA = 20;

// O bucket é privado e só o servidor o acessa, sempre depois de conferir o vínculo com a MiMo.
async function storageAnexos() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin.storage;
}

/** Falha ao listar anexos não pode esconder os feedbacks. */
async function anexosDoFeedback(pasta: string) {
  try {
    const storage = await storageAnexos();
    const { data } = await storage.from(BUCKET_FEEDBACK_ANEXOS).list(pasta);
    return (data ?? []).map((a) => a.name).sort();
  } catch {
    return [];
  }
}

export const contarFeedbacksMimoNaoLidos = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context: { supabase, userId } }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(supabase, userId);
    if (acesso.papel !== "administrador" && acesso.papel !== "gestor") return 0;

    const { count, error } = await supabase
      .from("notificacoes")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("tipo", "feedback")
      .eq("link", "/mimo/feedbacks")
      .eq("lida", false);
    if (error) throw new Error("Não foi possível verificar novos feedbacks.");
    return count ?? 0;
  });

export const listarFeedbacksMimo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ cursor: cursorFeedbackMimoSchema.nullable() }).strict())
  .handler(async ({ context: { supabase, userId }, data: { cursor } }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(supabase, userId);
    const consulta = supabase
      .from("mimo_feedbacks")
      .select("id,titulo,mensagem,estado,versao,created_at")
      .eq("empresa_id", acesso.empresaId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(POR_PAGINA + 1);
    if (cursor) {
      consulta.or(
        `created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`,
      );
    }
    const { data, error } = await consulta;
    if (error) throw new Error("Não foi possível carregar os feedbacks.");
    const feedbacks = await Promise.all(
      data.slice(0, POR_PAGINA).map(async (f) => ({
        ...f,
        estado: lerEstadoFeedbackMimo(f.estado),
        anexos: await anexosDoFeedback(`${acesso.empresaId}/${f.id}`),
      })),
    );
    const ultimo = feedbacks.at(-1);
    return {
      feedbacks,
      proximo:
        data.length > POR_PAGINA && ultimo
          ? { id: ultimo.id, created_at: ultimo.created_at }
          : null,
      podeGerenciar: acesso.papel === "administrador",
    };
  });

export const enviarFeedbackMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(novoFeedbackMimoSchema)
  .handler(async ({ context: { supabase, userId }, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(supabase, userId);
    const { error } = await supabase
      .from("mimo_feedbacks")
      .insert({ ...data, empresa_id: acesso.empresaId });
    if (!error) return { id: data.id };

    if (error.code === "23505") {
      // Uma tentativa repetida após perda da resposta pode ter sido salva.
      const { data: existente } = await supabase
        .from("mimo_feedbacks")
        .select("id,titulo,mensagem")
        .eq("empresa_id", acesso.empresaId)
        .eq("id", data.id)
        .eq("criado_por", userId)
        .maybeSingle();
      if (existente?.titulo === data.titulo && existente.mensagem === data.mensagem)
        return { id: existente.id };
    }
    throw new Error("Não foi possível enviar a sugestão. Tente novamente.");
  });

export const prepararAnexoFeedbackMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(prepararAnexoFeedbackSchema)
  .handler(async ({ context: { supabase, userId }, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(supabase, userId);
    const { data: proprio } = await supabase
      .from("mimo_feedbacks")
      .select("id")
      .eq("empresa_id", acesso.empresaId)
      .eq("id", data.feedbackId)
      .eq("criado_por", userId)
      .maybeSingle();
    if (!proprio) throw new Error("Feedback não encontrado.");

    const storage = await storageAnexos();
    const caminho = `${acesso.empresaId}/${data.feedbackId}/${nomeAnexoFeedback(data.posicao, data.nome)}`;
    const assinar = () =>
      storage.from(BUCKET_FEEDBACK_ANEXOS).createSignedUploadUrl(caminho, { upsert: true });
    let assinado = await assinar();
    if (assinado.error) {
      // Primeiro anexo do projeto: cria o bucket privado, sem restrição de tipo.
      await storage.createBucket(BUCKET_FEEDBACK_ANEXOS, {
        public: false,
        fileSizeLimit: FEEDBACK_ANEXO_BYTES,
      });
      assinado = await assinar();
    }
    if (assinado.error || !assinado.data) throw new Error("Não foi possível preparar o anexo.");
    return { caminho, token: assinado.data.token };
  });

export const baixarAnexoFeedbackMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(baixarAnexoFeedbackSchema)
  .handler(async ({ context: { supabase, userId }, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(supabase, userId);
    const storage = await storageAnexos();
    // Sempre como download: um HTML ou SVG anexado não é aberto no navegador.
    const { data: assinado, error } = await storage
      .from(BUCKET_FEEDBACK_ANEXOS)
      .createSignedUrl(`${acesso.empresaId}/${data.feedbackId}/${data.arquivo}`, 60, {
        download: data.arquivo.slice(2),
      });
    if (error || !assinado) throw new Error("Não foi possível baixar o anexo.");
    return { url: assinado.signedUrl };
  });

export const alterarFeedbackMimo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(alterarFeedbackMimoSchema)
  .handler(async ({ context: { supabase, userId }, data }) => {
    const { exigirMimo } = await import("./mimo-leads.server");
    const acesso = await exigirMimo(supabase, userId);
    if (acesso.papel !== "administrador")
      throw new Error("Somente o administrador pode gerenciar feedbacks.");

    // Situação anterior, para avisar o autor só quando o feedback passa a concluído.
    const { data: anterior } = await supabase
      .from("mimo_feedbacks")
      .select("estado,titulo,criado_por")
      .eq("empresa_id", acesso.empresaId)
      .eq("id", data.id)
      .eq("versao", data.versao)
      .maybeSingle();

    const { data: atualizado, error } = await supabase
      .from("mimo_feedbacks")
      .update({ estado: data.estado })
      .eq("empresa_id", acesso.empresaId)
      .eq("id", data.id)
      .eq("versao", data.versao)
      .select("id")
      .maybeSingle();
    if (error) throw new Error("Não foi possível atualizar o feedback. Tente novamente.");
    if (!atualizado)
      throw new Error("O feedback foi alterado. Confira o status atual e tente novamente.");

    const aviso = anterior
      ? avisoFeedbackConcluido({ ...anterior, novoEstado: data.estado, alteradoPor: userId })
      : null;
    if (aviso) {
      // O aviso nunca impede a mudança de situação.
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error: falha } = await supabaseAdmin.from("notificacoes").insert(aviso);
        if (falha) console.error("[mimo-feedback] Aviso de conclusão não gravado");
      } catch {
        console.error("[mimo-feedback] Aviso de conclusão não gravado");
      }
    }
    return atualizado;
  });
