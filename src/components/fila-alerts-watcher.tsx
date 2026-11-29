import { useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";

import { useHasSession } from "@/hooks/use-has-session";
import { supabase } from "@/integrations/supabase/client";
import { getWhatsAppConfig } from "@/lib/whatsapp.functions";

/**
 * Watcher global de alertas da fila.
 *
 * Roda em qualquer página do /app: polling a cada 30s do tamanho da fila +
 * limite do plano e do estado da fila (ativa/desativada). Quando cruza um
 * limiar (80%, 100%, desativada), insere UMA notificação na
 * central de notificações da página (sino), sem toasts nem Notification
 * do navegador — todos os avisos aparecem só no sininho.
 *
 * Dedup por nível/transição em localStorage para não repetir o alerta
 * a cada navegação, aba nova ou reabertura do app.
 */
const KEY_NIVEL = "zs:fila-alert-level";
const KEY_DESATIVADA = "zs:fila-alert-desativada";

type Level = "ok" | "perto" | "cheio";

async function notificar(payload: {
  tipo: string;
  titulo: string;
  descricao?: string;
  link?: string;
}) {
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user?.id;
    if (!uid) return;
    await supabase.from("notificacoes").insert({
      user_id: uid,
      tipo: payload.tipo,
      titulo: payload.titulo,
      descricao: payload.descricao ?? null,
      link: payload.link ?? null,
    });
  } catch {
    /* silencioso — alerta é best-effort */
  }
}

export function FilaAlertsWatcher() {
  const hasSession = useHasSession();
  const cfgFn = useServerFn(getWhatsAppConfig);

  const { data: cfg } = useQuery({
    queryKey: ["wa-config"],
    queryFn: () => cfgFn(),
    enabled: hasSession === true,
    refetchInterval: 30000,
    staleTime: 20000,
  });

  useEffect(() => {
    if (!cfg || !("filaMax" in cfg)) return;

    const filaMax = cfg.filaMax ?? 0;
    const filaAtiva = "filaAtiva" in cfg ? cfg.filaAtiva !== false : true;
    const total = cfg.filaAtual ?? 0;

    // ---- Nível de uso (perto/cheio) ----
    if (filaMax > 0) {
      const pct = Math.min(100, Math.round((total / filaMax) * 100));
      const level: Level =
        total >= filaMax ? "cheio" : total / filaMax >= 0.8 ? "perto" : "ok";

      // Lido a cada execução: outra aba pode ter avisado antes.
      let prev: Level = "ok";
      try {
        prev = (localStorage.getItem(KEY_NIVEL) as Level | null) ?? "ok";
      } catch { /* ignore */ }
      if (level !== prev) {
        try { localStorage.setItem(KEY_NIVEL, level); } catch { /* ignore */ }

        if (level === "cheio" && prev !== "cheio") {
          notificar({
            tipo: "whatsapp",
            titulo: "Fila do WhatsApp cheia",
            descricao: `${total}/${filaMax} mensagens — novos envios serão recusados até liberar espaço.`,
            link: "/planos",
          });
        } else if (level === "perto" && prev === "ok") {
          notificar({
            tipo: "whatsapp",
            titulo: "Fila do WhatsApp quase cheia",
            descricao: `Fila em ${pct}% (${total}/${filaMax}). Considere fazer upgrade.`,
            link: "/planos",
          });
        }
      }
    }

    // ---- Fila desativada (sem intervalo) ----
    const desativada = !filaAtiva;
    let estavaDesativada = false;
    try {
      estavaDesativada = localStorage.getItem(KEY_DESATIVADA) === "1";
    } catch { /* ignore */ }
    if (desativada !== estavaDesativada) {
      try { localStorage.setItem(KEY_DESATIVADA, desativada ? "1" : "0"); } catch { /* ignore */ }
      if (desativada) {
        notificar({
          tipo: "whatsapp",
          titulo: "Fila de espera desativada",
          descricao: "Mensagens sairão sem intervalo — alto risco de bloqueio no WhatsApp.",
          link: "/app/whatsapp",
        });
      }
    }
  }, [cfg]);

  return null;
}
