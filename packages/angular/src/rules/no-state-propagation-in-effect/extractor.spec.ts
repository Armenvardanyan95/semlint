import fs from "node:fs";
import path from "node:path";
import { parse } from "@typescript-eslint/parser";
import { checkExtractorSource } from "@semlintjs/core";
import { describe, expect, it } from "vitest";
import { noStatePropagationInEffectExtractor } from "./extractor.js";

function runExtract(source: string) {
  const ast = parse(source, {
    filePath: "cart.ts",
    loc: true,
    range: true,
    ecmaVersion: "latest",
    sourceType: "module",
  });
  return noStatePropagationInEffectExtractor.extract({
    filePath: "cart.ts",
    source,
    language: "typescript",
    ast,
  });
}

describe("angular/no-state-propagation-in-effect extractor", () => {
  it("passes AST purity guardrails", () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, "extractor.ts"), "utf8");
    expect(checkExtractorSource(src, "extractor.ts")).toEqual([]);
  });

  it("extracts effect() callbacks with normalized indentation and exact line locations", () => {
    const code = [
      `import { effect, afterRenderEffect } from "@angular/core";`,
      `export class CartComponent {`,
      `  constructor() {`,
      `    effect(() => {`,
      `      this.total.set(this.subtotal() + this.tax());`,
      `    });`,
      `    effect((onCleanup) => {`,
      `      const id = setInterval(() => this.ping(), 1000);`,
      `      onCleanup(() => clearInterval(id));`,
      `    });`,
      `  }`,
      `}`,
    ].join("\n");

    const snippets = runExtract(code);
    expect(snippets).toHaveLength(2);
    expect(snippets[0]?.snippet).toBe(
      "effect(() => {\n  this.total.set(this.subtotal() + this.tax());\n})",
    );
    expect(snippets[0]?.loc.start.line).toBe(4);
    expect(snippets[1]?.loc.start.line).toBe(7);
  });

  it("skips afterRenderEffect, empty callbacks, bare refs, and non-Angular .effect() methods", () => {
    const code = [
      `afterRenderEffect(() => { this.chart.resize(); });`,
      `effect(() => {});`,
      `effect(this.syncTheme);`,
      `createEffect(() => this.actions$);`,
      `soundEngine.effect(() => {});`,
    ].join("\n");

    expect(runExtract(code)).toEqual([]);
  });
});
