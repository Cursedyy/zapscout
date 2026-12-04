import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/lib/mimo-meta-conversoes.test.ts", "src/lib/mimo-agente-criativo.test.ts"],
    testTimeout: 15000,
  },
});
