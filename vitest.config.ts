import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
  test: {
    environment: "node",
    exclude: ["temp/**", "e2e/**", ".claude/**", "**/node_modules/**", "**/.next/**"],
    globals: false,
    testTimeout: 20000,
  },
});
