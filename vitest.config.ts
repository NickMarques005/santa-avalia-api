import path from "path";
import { defineConfig } from "vitest/config";

// Testes só de funções PURAS (regras de ciclo de vida, datas, status) — sem Mongo/Redis. Os aliases espelham o tsconfig.
export default defineConfig({
  resolve: {
    alias: {
      "@app-types": path.resolve(__dirname, "src/types"),
      "@routes": path.resolve(__dirname, "src/routes"),
      "@resources": path.resolve(__dirname, "src/resources"),
      "@utils": path.resolve(__dirname, "src/utils"),
      "@middlewares": path.resolve(__dirname, "src/middlewares"),
      "@config": path.resolve(__dirname, "src/config"),
      "@domains": path.resolve(__dirname, "src/domains"),
      "@enums": path.resolve(__dirname, "src/enums"),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
