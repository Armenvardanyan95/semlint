import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@semlintjs/core": path.resolve(import.meta.dirname, "packages/core/src/index.ts"),
      "@semlintjs/ngrx": path.resolve(import.meta.dirname, "packages/ngrx/src/index.ts"),
      "@semlintjs/rxjs": path.resolve(import.meta.dirname, "packages/rxjs/src/index.ts"),
      "@semlintjs/angular": path.resolve(import.meta.dirname, "packages/angular/src/index.ts"),
      "@semlintjs/cli": path.resolve(import.meta.dirname, "packages/cli/src/index.ts"),
    },
  },
  test: {
    include: [
      "packages/**/*.spec.ts",
    ],
    environment: "node",
  },
});
