import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { renderMensagemProspeccao } from "./mimo-prospeccao";
import { tokenRemetenteProspeccao } from "./mimo-prospeccao-remetente.server";
import { arteDoEnvio } from "./mimo-campanhas-arte.server";
import { BUCKET_IMAGEM_DISPARO } from "./mimo-central-disparos";
import { UazApiError, uazSendMedia, uazSendText } from "./uazapi.server";

/**
 * Prospecção em massa da Carteira: no máximo uma mensagem por execução do cron (a cada 5 min).
 * As travas (horário, limite diário, intervalo, número do agente, lead existente) estão na RPC
 * `mimo_prospeccao_reservar`. Aqui só se resolve o número de envio, envia e registra o resultado.
 * Uma falha depois da reserva nunca provoca repetição automática.
 */
export const INTERVALO_MINIMO_MINUTOS = 6;
/** Uma em cada três execuções é pulada ao acaso, para os intervalos não serem regulares. */
export const CHANCE_DE_PULAR = 1 / 3;
/** Limite usado para o ritmo quando não dá para ler as campanhas: fica no lado lento. */
const LIMITE_RITMO_PADRAO = 10;
/**
 * Intervalo mínimo entre envios do mesmo chip, para espalhar o limite do dia pela janela das 9h às
 * 18h em vez de mandar tudo de manhã. Usa 80% da janela (sobra folga para caber tudo) e varia 20%
 * para mais ou para menos. Com 10 por dia: cerca de 35 a 52 minutos.
 */
export function intervaloEntreEnvios(limiteDiario: number, sortear: () => number = Math.random) {
  const base = ((18 - 9) * 60 * 0.8) / Math.max(1, limiteDiario);
  return Math.max(INTERVALO_MINIMO_MINUTOS, Math.round(base * (0.8 + sortear() * 0.4)));
}

export type TrabalhoProspeccao = {
  id: string;
  reserva: string;
  empresa_id: string;
  campanha_id: string;
  vinculo_id: string;
  telefone: string;
  nome: string;
  unidade: string;
  mensagem: string;
};
type DB = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Database["public"]["Functions"] & {
      mimo_prospeccao_reservar: {
        Args: { _intervalo_minutos: number };
        Returns: TrabalhoProspeccao[];
      };
      mimo_prospeccao_concluir: {
        Args: {
          _id: string;
          _reserva: string;
          _estado: string;
          _message_id?: string | null;
          _motivo?: string;
          _texto?: string;
        };
        Returns: boolean;
      };
    };
  };
};

export type ResultadoProspeccao =
  "indisponivel" | "aguardando" | "vazia" | "enviada" | "falha" | "incerta" | "pausada";

export type DependenciasProspeccao = {
  reservar(): Promise<{ trabalho: TrabalhoProspeccao | null; indisponivel: boolean }>;
  token(trabalho: TrabalhoProspeccao): Promise<string>;
  /** Link da imagem da campanha; null = campanha só de texto. Falha aqui nunca vira envio sem arte. */
  imagem(trabalho: TrabalhoProspeccao): Promise<string | null>;
  enviar(
    token: string,
    telefone: string,
    texto: string,
    imagem: string | null,
  ): Promise<{ id?: string }>;
  concluir(
    trabalho: TrabalhoProspeccao,
    estado: string,
    extra?: { messageId?: string; motivo?: string; texto?: string },
  ): Promise<void>;
  sortear?: () => number;
};

export async function processarProspeccao(
  deps: DependenciasProspeccao,
): Promise<ResultadoProspeccao> {
  const sortear = deps.sortear ?? Math.random;
  if (sortear() < CHANCE_DE_PULAR) return "aguardando";
  const { trabalho, indisponivel } = await deps.reservar();
  if (indisponivel) return "indisponivel";
  if (!trabalho) return "vazia";
  let token: string;
  let imagem: string | null;
  try {
    token = await deps.token(trabalho);
    imagem = await deps.imagem(trabalho);
  } catch (erro) {
    // Nada foi enviado: a mensagem volta para a fila e a campanha pausa até alguém reconectar o número.
    await deps.concluir(trabalho, "pendente", {
      motivo: `Pausada sozinha: ${erro instanceof Error && erro.message ? erro.message : "o número de envio está indisponível."}`,
    });
    return "pausada";
  }
  const texto = renderMensagemProspeccao(trabalho.mensagem, trabalho, sortear);
  try {
    const r = await deps.enviar(token, trabalho.telefone, texto, imagem);
    if (!r.id) throw Error("aceite_sem_identificador");
    await deps.concluir(trabalho, "enviada", { messageId: r.id, texto });
    return "enviada";
  } catch (erro) {
    if (erro instanceof UazApiError && erro.tipo === "http" && /disconnected/i.test(erro.message)) {
      await deps.concluir(trabalho, "pendente", {
        motivo: "Pausada sozinha: o WhatsApp do número de envio desconectou.",
      });
      return "pausada";
    }
    // Recusa clara do provedor (número sem WhatsApp, por exemplo): não foi entregue.
    if (
      erro instanceof UazApiError &&
      erro.tipo === "http" &&
      erro.status &&
      erro.status >= 400 &&
      erro.status < 500
    ) {
      await deps.concluir(trabalho, "falha", {
        motivo: `O WhatsApp recusou o envio (código ${erro.status}).`,
        texto,
      });
      return "falha";
    }
    // Rede, tempo esgotado ou resposta sem identificador: pode ter sido entregue. Não repetir.
    await deps.concluir(trabalho, "incerta", {
      motivo: "Sem confirmação do WhatsApp; confira antes de reenviar à mão.",
      texto,
    });
    return "incerta";
  }
}

export async function executarProspeccaoMimo(): Promise<ResultadoProspeccao> {
  const db = supabaseAdmin as unknown as SupabaseClient<DB>;
  return processarProspeccao({
    reservar: async () => {
      // O ritmo é um só por execução: vale o maior limite entre as campanhas ligadas, para ninguém
      // deixar de cumprir o próprio limite.
      const l = await (supabaseAdmin as unknown as SupabaseClient)
        .from("mimo_prospeccao_campanhas")
        .select("limite_diario")
        .eq("estado", "ativa")
        .order("limite_diario", { ascending: false })
        .limit(1);
      const limite =
        (l.data as { limite_diario: number }[] | null)?.[0]?.limite_diario ?? LIMITE_RITMO_PADRAO;
      const r = await db.rpc("mimo_prospeccao_reservar", {
        _intervalo_minutos: intervaloEntreEnvios(limite),
      });
      // Migração 0073 ainda não aplicada: a função não existe. Não é erro do cron.
      if (r.error && (r.error.code === "PGRST202" || r.error.code === "42883"))
        return { trabalho: null, indisponivel: true };
      if (r.error) throw Error("prospeccao_reserva_falhou");
      return { trabalho: r.data?.[0] ?? null, indisponivel: false };
    },
    token: (t) => tokenRemetenteProspeccao(supabaseAdmin, t.empresa_id, t.vinculo_id),
    imagem: async (t) => {
      const falha = "não foi possível abrir a imagem da campanha.";
      const c = await (supabaseAdmin as unknown as SupabaseClient)
        .from("mimo_prospeccao_campanhas")
        .select("*")
        .eq("empresa_id", t.empresa_id)
        .eq("id", t.campanha_id)
        .maybeSingle();
      if (c.error || !c.data) throw Error(falha);
      const { imagem_path: path, inicio } = c.data as {
        imagem_path?: string | null;
        inicio?: string | null;
      };
      // Campanha do mês: a arte é sempre a de Marketing › Campanhas, pela rede da loja.
      if (inicio) return arteDoEnvio(t.empresa_id, t.id);
      if (!path) return null;
      const s = await supabaseAdmin.storage.from(BUCKET_IMAGEM_DISPARO).createSignedUrl(path, 600);
      if (s.error || !s.data?.signedUrl) throw Error(falha);
      return s.data.signedUrl;
    },
    enviar: (token, telefone, texto, imagem) =>
      imagem
        ? uazSendMedia(token, telefone, imagem, { type: "image", caption: texto })
        : uazSendText(token, telefone, texto, { delay: 2500 }),
    concluir: async (t, estado, extra = {}) => {
      const r = await db.rpc("mimo_prospeccao_concluir", {
        _id: t.id,
        _reserva: t.reserva,
        _estado: estado,
        _message_id: (extra.messageId ?? null) as unknown as string,
        _motivo: extra.motivo ?? "",
        _texto: extra.texto ?? "",
      });
      if (r.error) throw Error("prospeccao_resultado_falhou");
    },
  });
}
