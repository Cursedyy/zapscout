import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: [
      "src/lib/mimo-pedidos*.test.ts",
      "src/lib/mimo-comprovante-pix.test.ts",
      "src/lib/mimo-comissao-time*.test.ts",
      "src/components/mimo-painel-pedidos.test.tsx",
      "src/lib/mimo-tira-regras.test.ts",
      "src/lib/versao-nova.test.ts",
      "src/lib/mimo-faturar-omie*.test.ts",
      "src/components/mimo-faturar-omie.test.tsx",
      "src/components/mimo-tira-interface.test.tsx",
      "src/components/mimo-pedidos-sem-estoque.test.tsx",
    ],
    testTimeout: 15000,
  },
});
