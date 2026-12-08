import { createFileRoute } from "@tanstack/react-router";
import {
  AVISO_CAMPANHA_ENCERRADA,
  CAMPANHA_DESENHOS_ENCERRADA,
} from "@/lib/mimo-campanha-desenhos";
import { receberDesenhoMimo } from "@/lib/mimo-campanha-desenhos.server";

export const Route = createFileRoute("/api/public/mimo-campanha-desenhos")({
  server: {
    handlers: {
      POST: ({ request }) =>
        CAMPANHA_DESENHOS_ENCERRADA
          ? Response.json({ mensagem: AVISO_CAMPANHA_ENCERRADA }, { status: 410 })
          : receberDesenhoMimo(request),
    },
  },
});
