import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// O PGlite compila WASM por instância: poucos workers evitam disputa de CPU e memória.
// VITEST_MAX_WORKERS no ambiente manda (CI e PCs com pouca memória usam 1).
export default defineConfig({
  test: {
    environment: "node",
    globalSetup: ["tests/apoio/setup-global.ts"],
    testTimeout: Number(process.env.VITEST_TIMEOUT_MS) || 20000,
    hookTimeout: Number(process.env.VITEST_TIMEOUT_MS) || 30000,
    pool: "threads",
    maxWorkers: process.env.VITEST_MAX_WORKERS ?? 2,
    include: ["tests/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/apoio/vazio.ts", import.meta.url)),
    },
  },
});
