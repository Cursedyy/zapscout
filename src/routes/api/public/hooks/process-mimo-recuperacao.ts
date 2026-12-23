import { createFileRoute } from "@tanstack/react-router";
import { gateCronHook } from "@/lib/hook-gate.server";
export const Route = createFileRoute("/api/public/hooks/process-mimo-recuperacao")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const gate = await gateCronHook(request, "process-mimo-recuperacao");
        if (gate) return gate;
        try {
          const { executarRecuperacaoMimo } = await import("@/lib/mimo-recuperacao-worker.server");
          const { executarEmailMimo } = await import("@/lib/mimo-email-worker.server");
          const { executarProspeccaoMimo } = await import("@/lib/mimo-prospeccao-worker.server");
          const { executarAquecimentoMimo } = await import("@/lib/mimo-aquecimento.server");
          const { executarVigiaChips } = await import("@/lib/mimo-chips-vigia.server");
          const { sincronizarMetaAdsAutomatico } = await import("@/lib/mimo-meta-ads-api.server");
          const { avisarSaldoMeta } = await import("@/lib/mimo-meta-saldo.server");
          const { executarRetornoRedes } = await import("@/lib/mimo-redes-retorno.server");
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const [whatsapp, email, prospeccao, aquecimento, metaAds, chips, saldoMeta, redes] =
            await Promise.allSettled([
              executarRecuperacaoMimo(),
              executarEmailMimo(),
              executarProspeccaoMimo(),
              executarAquecimentoMimo(),
              sincronizarMetaAdsAutomatico(supabaseAdmin),
              executarVigiaChips(),
              avisarSaldoMeta(supabaseAdmin),
              executarRetornoRedes(),
            ]);
          if (prospeccao.status === "rejected")
            console.error("[mimo-prospeccao] processamento_falhou");
          if (aquecimento.status === "rejected")
            console.error("[mimo-aquecimento] processamento_falhou");
          if (chips.status === "rejected") console.error("[mimo-chips] vigia_falhou");
          if (metaAds.status === "rejected") console.error("[mimo-meta-ads] atualizacao_falhou");
          if (saldoMeta.status === "rejected") console.error("[mimo-meta-saldo] aviso_falhou");
          if (redes.status === "rejected") console.error("[mimo-redes] retorno_falhou");
          return Response.json(
            {
              resultado: whatsapp.status === "fulfilled" ? whatsapp.value : "erro",
              email: email.status === "fulfilled" ? email.value : "erro",
              // A prospecção não altera o status do cron da recuperação.
              prospeccao: prospeccao.status === "fulfilled" ? prospeccao.value : "erro",
              aquecimento: aquecimento.status === "fulfilled" ? aquecimento.value : "erro",
              metaAds: metaAds.status === "fulfilled" ? metaAds.value : "erro",
              chips: chips.status === "fulfilled" ? chips.value : "erro",
              saldoMeta: saldoMeta.status === "fulfilled" ? saldoMeta.value : "erro",
              redes: redes.status === "fulfilled" ? redes.value : "erro",
            },
            {
              status: whatsapp.status === "rejected" || email.status === "rejected" ? 503 : 200,
              headers: { "Cache-Control": "no-store" },
            },
          );
        } catch (error) {
          console.error("[mimo-recuperacao] processamento_falhou");
          const codigo =
            error instanceof Error && /^recuperacao_[a-z_]+$/.test(error.message)
              ? error.message
              : "processamento_falhou";
          return Response.json({ erro: codigo }, { status: 503 });
        }
      },
    },
  },
});
