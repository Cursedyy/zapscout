import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/components/mimo-menu.test.tsx", "src/components/mimo-condicoes-comerciais-page.test.tsx", "src/lib/mimo-cerebro-mapa.test.ts"],
    testTimeout: 30000,
  },
});
