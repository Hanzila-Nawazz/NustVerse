import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)), "server-only": fileURLToPath(new URL("./tests/server-only.ts", import.meta.url)) } },
  test: { environment: "node", include: ["tests/**/*.test.ts"], setupFiles: ["tests/setup.ts"], fileParallelism: false, maxWorkers: 1, testTimeout: 10000,
    coverage: { provider: "v8", include: ["src/**/*.ts"], exclude: ["**/*.d.ts"], reporter: ["text", "lcov"], thresholds: { statements: 60, branches: 60, functions: 60, lines: 60 } },
  },
});
