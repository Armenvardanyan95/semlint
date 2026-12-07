import fs from "node:fs";
import path from "node:path";
import { parse } from "@typescript-eslint/parser";
import { checkExtractorSource } from "@semlintjs/core";
import { describe, expect, it } from "vitest";
import { noBusinessLogicInTapExtractor } from "./extractor.js";

function runExtract(source: string) {
  const ast = parse(source, {
    filePath: "service.ts",
    loc: true,
    range: true,
    ecmaVersion: "latest",
    sourceType: "module",
  });
  return noBusinessLogicInTapExtractor.extract({
    filePath: "service.ts",
    source,
    language: "typescript",
    ast,
  });
}

describe("rxjs/no-business-logic-in-tap extractor", () => {
  it("passes AST purity guardrails", () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, "extractor.ts"), "utf8");
    expect(checkExtractorSource(src, "extractor.ts")).toEqual([]);
  });

  it("extracts arrow and block tap() callbacks with normalized indentation", () => {
    const code = [
      `import { tap, map } from "rxjs";`,
      `export function load(obs$: any) {`,
      `  return obs$.pipe(`,
      `    map((x: any) => x),`,
      `    tap(user => console.log(user.id)),`,
      `    tap(order => {`,
      `      if (order.total > 100) {`,
      `        order.discount = 0.15;`,
      `      }`,
      `    }),`,
      `  );`,
      `}`,
    ].join("\n");

    const snippets = runExtract(code);
    expect(snippets).toHaveLength(2);
    expect(snippets[0]?.snippet).toBe("tap(user => console.log(user.id))");
    expect(snippets[0]?.loc.start.line).toBe(5);
    expect(snippets[1]?.snippet).toBe(
      "tap(order => {\n  if (order.total > 100) {\n    order.discount = 0.15;\n  }\n})",
    );
    expect(snippets[1]?.loc.start.line).toBe(6);
  });

  it("extracts observer object handlers (next, error, complete)", () => {
    const code = [
      `obs$.pipe(`,
      `  tap({`,
      `    next: (user) => { this.isLoading = false; },`,
      `    error(err) { this.logger.error(err); },`,
      `    complete: () => {},`,
      `  })`,
      `);`,
    ].join("\n");

    const snippets = runExtract(code);
    expect(snippets).toHaveLength(2);
    expect(snippets[0]?.snippet).toBe("tap((user) => { this.isLoading = false; })");
    expect(snippets[0]?.loc.start.line).toBe(3);
    expect(snippets[1]?.meta?.handler).toBe("error");
    expect(snippets[1]?.loc.start.line).toBe(4);
  });

  it("skips empty callbacks, bare identifier refs, and non-rxjs .tap() methods", () => {
    const code = [
      `obs$.pipe(`,
      `  tap(() => {}),`,
      `  tap(console.log),`,
      `);`,
      `myWidget.tap(() => doSomething());`,
    ].join("\n");

    expect(runExtract(code)).toEqual([]);
  });
});
