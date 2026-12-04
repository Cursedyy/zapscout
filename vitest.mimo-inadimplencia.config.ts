import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: [
      "src/lib/mimo-inadimplencia*.test.ts",
      "src/lib/mimo-credito*.test.ts",
      "src/components/mimo-inadimplencia-page.test.tsx",
      "src/components/mimo-analise-credito-page.test.tsx",
      "src/components/mimo-pedido-analise-credito.test.tsx",
    ],
  },
});
