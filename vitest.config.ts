import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@semlint/core": path.resolve(import.meta.dirname, "packages/core/src/index.ts"),
      "@semlint/ngrx": path.resolve(import.meta.dirname, "packages/ngrx/src/index.ts"),
      "@semlint/rxjs": path.resolve(import.meta.dirname, "packages/rxjs/src/index.ts"),
      "@semlint/angular": path.resolve(import.meta.dirname, "packages/angular/src/index.ts"),
      "@semlint/cli": path.resolve(import.meta.dirname, "packages/cli/src/index.ts"),
    },
  },
  test: {
    include: [
      "packages/**/*.spec.ts",
    ],
    environment: "node",
  },
});
