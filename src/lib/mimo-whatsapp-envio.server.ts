import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { catalogoChatMimo, operarConversaComercial, suportaConversaPessoal, workerAgente } from "./mimo-agente-db.server";
import { tiraClient } from "./mimo-pedido-db";
import { exigirAtivacaoTira } from "./mimo-tira.server";
import { obterRemetenteAgente } from "./mimo-whatsapp-remetente.server";
import { CATALOGO_CHAT_MIMO, hashTokenMimo, idEnvioMimo, legendaPropostaChatMimo } from "./mimo-whatsapp";
import { uazSendMedia, uazSendText } from "./uazapi.server";

const resultado = z.discriminatedUnion("estado", [
  z.object({
    estado: z.literal("reservada"),
    id: z.string().uuid(),
    reserva: z.string().uuid(),
    telefone: z.string(),
    vinculo: z.string().uuid(),
    numeroComercial: z.string(),
  }),
  z.object({
    estado: z.enum([
      "enviada", "incerta", "falha", "cancelada", "em_andamento", "envio_pendente",
      "linha_indisponivel", "destino_indisponivel", "bloqueada", "indisponivel",
    ]),
  }),
]);

type ResultadoEnvio = {
  estado: Exclude<z.infer<typeof resultado>["estado"], "reservada"> | "catalogo_indisponivel" | "proposta_indisponivel";
  identidade?: { messageId: string; vinculoId: string };
  numeroSaida?: string;
};

/** Issued proposal of an order of this very lead, read with the sender's own access (RLS). */
export async function propostaDoLeadMimo(db: SupabaseClient<Database>, empresa: string, lead: string, id: string) {
  exigirAtivacaoTira();
  const tira = tiraClient(db);
  const { data: proposta } = await tira.from("mimo_tira_propostas").select("arquivo,numero,pedido_id")
    .eq("empresa_id", empresa).eq("id", id).maybeSingle();
  const { data: pedido } = proposta ? await tira.from("mimo_tira_pedidos_seguros").select("lead_id")
    .eq("empresa_id", empresa).eq("id", proposta.pedido_id).maybeSingle() : { data: null };
  // Other private documents share the bucket, so the file must be in this order's folder.
  if (!proposta || !pedido || pedido.lead_id !== lead || !proposta.arquivo.startsWith(`${empresa}/${proposta.pedido_id}/`))
    throw Error("Proposta indisponível para este lead.");
  return { arquivo: proposta.arquivo, numero: proposta.numero };
}

export async function enviarMensagemComercialMimo(
  empresa: string,
  ator: string,
  lead: string,
  conteudo: { texto: string } | { tipo: "catalogo" } | { tipo: "proposta"; arquivo: string; numero: string },
  solicitacao: string,
  pessoal = true,
): Promise<ResultadoEnvio> {
  if (pessoal && !(await suportaConversaPessoal(empresa, ator))) return { estado: "indisponivel" };
  const proposta = "numero" in conteudo ? conteudo : undefined;
  const nomeProposta = proposta && `Proposta-MiMo-${proposta.numero}.pdf`;
  const mensagem = "texto" in conteudo ? conteudo.texto.trim()
    : proposta ? legendaPropostaChatMimo(proposta.numero) : CATALOGO_CHAT_MIMO;
  let arquivo: { path: string; url: string } | undefined;
  if ("tipo" in conteudo) {
    const indisponivel = proposta ? "proposta_indisponivel" : "catalogo_indisponivel";
    try {
      const path = proposta ? proposta.arquivo : await catalogoChatMimo(empresa, ator, lead);
      if (!path) return { estado: indisponivel };
      const { data, error } = await supabaseAdmin.storage.from(proposta ? "mimo-propostas" : "mimo-agente-materiais")
        .createSignedUrl(path, 90, { download: nomeProposta ?? "Catalogo-MiMo.pdf" });
      if (error || !data?.signedUrl) return { estado: indisponivel };
      arquivo = { path, url: data.signedUrl };
    } catch {
      return { estado: indisponivel };
    }
  }
  const r = resultado.parse(await operarConversaComercial(empresa, ator, lead, "reservar", {
    texto: mensagem, solicitacao,
  }));
  if (r.estado !== "reservada") return { estado: r.estado };

  const tarefa = { id: r.id, reserva: r.reserva };
  let tentouEnviar = false;
  let identidade: ResultadoEnvio["identidade"];
  try {
    const token = pessoal
      ? await obterRemetenteAgente(empresa, r.vinculo, ator)
      : await obterRemetenteAgente(empresa, r.vinculo);
    if (!token) {
      await workerAgente("falha", tarefa);
      return { estado: "linha_indisponivel" as const };
    }
    // Only the catalog can be unpublished meanwhile; an issued proposal never changes.
    if (arquivo && !proposta && await catalogoChatMimo(empresa, ator, lead) !== arquivo.path) {
      await workerAgente("cancelar", tarefa);
      return { estado: "catalogo_indisponivel" };
    }
    const autorizada = await operarConversaComercial(empresa, ator, lead, "autorizar", {
      ...tarefa, tokenHash: await hashTokenMimo(token),
    });
    if (autorizada !== true) {
      await workerAgente("cancelar", tarefa);
      return { estado: "cancelada" as const };
    }

    tentouEnviar = true;
    const { id } = arquivo
      ? await uazSendMedia(token, r.telefone, arquivo.url, { type: "document", caption: mensagem, docName: nomeProposta })
      : await uazSendText(token, r.telefone, mensagem);
    if (!id) {
      await workerAgente("incerta", tarefa);
      return { estado: "incerta" as const };
    }
    identidade = { messageId: idEnvioMimo(id, r.numeroComercial), vinculoId: r.vinculo };
    const registrada = await workerAgente("enviada", { ...tarefa, messageId: identidade.messageId });
    return { estado: registrada === true ? "enviada" : "incerta", identidade, numeroSaida: r.numeroComercial };
  } catch {
    // A provider timeout can happen after acceptance. The reservation is never reused to send again.
    await workerAgente(tentouEnviar ? "incerta" : "falha", tarefa).catch(() => undefined);
    return { estado: tentouEnviar ? "incerta" : "falha", ...(identidade ? { identidade } : {}) };
  }
}
