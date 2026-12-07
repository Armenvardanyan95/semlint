import { describe, expect, it } from "vitest";
import { checkExtractorSource } from "./guardrails.js";

describe("checkExtractorSource", () => {
  it("passes a clean extractor importing only @semlintjs/core", () => {
    const src = `
      import type { RuleExtractor } from "@semlintjs/core";
      export const extractor: RuleExtractor = {
        id: "ngrx/action-as-event",
        languages: ["typescript"],
        extract({ filePath }) {
          const obj = { process: true };
          return obj.process ? [] : [{ ruleId: "ngrx/action-as-event", filePath, snippet: "", loc: { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } }, language: "typescript" }];
        },
      };
    `;
    expect(checkExtractorSource(src)).toEqual([]);
  });

  it("blocks Node built-ins and external packages", () => {
    const src = `
      import fs from "node:fs";
      import cp from "child_process";
      import axios from "axios";
      export const x = [fs, cp, axios];
    `;
    const violations = checkExtractorSource(src);
    expect(violations).toHaveLength(3);
  });

  it("blocks dynamic import, eval, Function, process.env, and globalThis", () => {
    const src = `
      const a = process.env.SECRET;
      const b = globalThis["fetch"];
      const c = eval("1+1");
      const d = new Function("return 1");
      const e = import("fs");
      export const all = [a, b, c, d, e];
    `;
    const violations = checkExtractorSource(src);
    expect(violations.length).toBeGreaterThanOrEqual(5);
  });
});
