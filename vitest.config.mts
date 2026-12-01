import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["src/**/*.test.ts", "packages/**/*.test.ts", "apps/*/src/**/*.test.ts", "scripts/lib/paper-bets.test.mjs", "scripts/lib/edge.test.mjs", "bot/*.test.mjs"], environment: "node" },
});
