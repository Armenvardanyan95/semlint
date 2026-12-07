import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import type { BundledRule } from "@semlintjs/core";
import { BASE_MODEL_CONFIG } from "@semlintjs/core";
import ngrxRulePack from "@semlintjs/ngrx";
import {
  ensureGemmaTermsAccepted,
  hasAcceptedGemmaTerms,
  overlapsDiffHunks,
  parseDecisionDelta,
  parseUnifiedDiffHunks,
  runLint,
  type InferenceEngine,
} from "./index.js";

describe("git-diff hunk parser", () => {
  it("parses unified-0 diff hunks and checks overlap accurately", () => {
    const diff = [
      `diff --git a/src/actions.ts b/src/actions.ts`,
      `--- a/src/actions.ts`,
      `+++ b/src/actions.ts`,
      `@@ -10,0 +11,3 @@`,
      `+export const a = 1;`,
      `+export const b = 2;`,
      `+export const c = 3;`,
      `@@ -30,2 +33,0 @@`,
    ].join("\n");

    const map = parseUnifiedDiffHunks(diff, "/repo");
    const hunks = map.get("/repo/src/actions.ts") ?? [];
    expect(hunks).toEqual([{ startLine: 11, endLine: 13 }]);

    expect(
      overlapsDiffHunks({ start: { line: 9, column: 0 }, end: { line: 10, column: 5 } }, hunks),
    ).toBe(false);
    expect(
      overlapsDiffHunks({ start: { line: 12, column: 0 }, end: { line: 12, column: 5 } }, hunks),
    ).toBe(true);
    expect(
      overlapsDiffHunks({ start: { line: 13, column: 0 }, end: { line: 15, column: 5 } }, hunks),
    ).toBe(true);
  });
});

describe("Gemma Terms interactive y/N gate", () => {
  it("accepts interactive 'y' and persists marker", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "semlint-terms-"));
    try {
      const input = new PassThrough() as PassThrough & { isTTY?: boolean };
      input.isTTY = true;
      const output = new PassThrough();
      input.end("y\n");

      await ensureGemmaTermsAccepted({ cacheDir: tmp, stdin: input, stdout: output });
      expect(hasAcceptedGemmaTerms(tmp)).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("rejects interactive 'n' and does not persist marker", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "semlint-terms-"));
    try {
      const input = new PassThrough() as PassThrough & { isTTY?: boolean };
      input.isTTY = true;
      const output = new PassThrough();
      input.end("n\n");

      await expect(
        ensureGemmaTermsAccepted({ cacheDir: tmp, stdin: input, stdout: output }),
      ).rejects.toThrow(/not accepted/i);
      expect(hasAcceptedGemmaTerms(tmp)).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("parseDecisionDelta", () => {
  it("computes exact log-ratio delta from llama-server top_probs", () => {
    const delta = parseDecisionDelta({
      completion_probabilities: [
        {
          top_probs: [
            { token: "1", prob: 0.9 },
            { token: "0", prob: 0.1 },
          ],
        },
      ],
    });
    expect(delta).toBeCloseTo(Math.log(9), 6);
  });
});

describe("runLint end-to-end orchestration with caching & formatters", () => {
  it("groups snippets by rule, caches raw delta across threshold changes, and formats SARIF", async () => {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "semlint-repo-"));
    const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "semlint-cache-"));
    try {
      fs.writeFileSync(
        path.join(tmpRepo, "actions.ts"),
        [
          `import { createAction } from "@ngrx/store";`,
          `export const loadUsers = createAction("[Users Page] Load Users");`,
          `export const usersLoaded = createAction("[Users API] Users Loaded");`,
        ].join("\n"),
        "utf8",
      );
      fs.writeFileSync(
        path.join(tmpRepo, "service.ts"),
        [
          `import { tap } from "rxjs";`,
          `obs$.pipe(tap(o => { o.discount = 0.2; this.billing.recalc(o); }));`,
        ].join("\n"),
        "utf8",
      );

      const callOrder: string[] = [];
      let startCount = 0;
      const mockEngine: InferenceEngine = {
        async start() {
          startCount++;
        },
        async scoreSnippet(ruleId, _prompt, snippet) {
          callOrder.push(ruleId);
          if (snippet.includes("Load Users")) return 3.0; // p_fail ~ 0.9526
          if (snippet.includes("discount")) return 1.5;   // p_fail ~ 0.8176
          return -4.0;                                    // p_fail ~ 0.0180
        },
        async stop() {},
      };

      const mockSecondRule: BundledRule = {
        metadata: {
          id: "test/second-rule",
          version: "0.1.0",
          languages: ["typescript"],
          description: "Synthetic second rule to verify rule-grouped scoring.",
          message: "Synthetic rule warning",
          promptTemplate: "Synthetic test prompt template for unit test.",
          defaultThreshold: 0.85,
          temperature: 1.0,
          baseModel: { id: BASE_MODEL_CONFIG.id, sha256: BASE_MODEL_CONFIG.sha256 },
          adapter: { url: null, sha256: null },
        },
        extractor: {
          id: "test/second-rule",
          languages: ["typescript"],
          extract({ filePath, source }) {
            if (!source.includes("discount")) return [];
            return [
              {
                ruleId: "test/second-rule",
                filePath,
                snippet: "discount-mutation",
                loc: { start: { line: 2, column: 0 }, end: { line: 2, column: 10 } },
                language: "typescript",
              },
            ];
          },
        },
      };

      const rules = [...ngrxRulePack.rules, mockSecondRule];

      // Run 1 (cold cache, default 0.85 threshold -> 1 warning)
      const r1 = await runLint({
        cwd: tmpRepo,
        paths: ["."],
        format: "sarif",
        cacheDir: tmpCache,
        injectedRules: rules,
        injectedEngine: mockEngine,
      });

      expect(startCount).toBe(1);
      expect(r1.stats.snippetsExtracted).toBe(3);
      expect(r1.stats.inferencesRun).toBe(3);
      expect(r1.stats.cacheHits).toBe(0);
      expect(r1.warnings).toHaveLength(1);
      expect(r1.warnings[0]?.ruleId).toBe("ngrx/action-as-event");
      expect(r1.exitCode).toBe(0);
      // Verify rule-grouped ordering
      expect(callOrder).toEqual([
        "ngrx/action-as-event",
        "ngrx/action-as-event",
        "test/second-rule",
      ]);

      // Verify SARIF structure
      const sarif = JSON.parse(r1.formatted);
      expect(sarif.version).toBe("2.1.0");
      expect(sarif.runs[0].results).toHaveLength(1);

      // Run 2 (warm cache, LOWER threshold 0.80 -> 2 warnings, ZERO llama-server starts!)
      const r2 = await runLint({
        cwd: tmpRepo,
        paths: ["."],
        format: "stylish",
        thresholdOverride: 0.8,
        maxWarnings: 1,
        cacheDir: tmpCache,
        injectedRules: rules,
        injectedEngine: mockEngine,
      });

      expect(startCount).toBe(1); // Engine never started on full cache hit!
      expect(r2.stats.cacheHits).toBe(3);
      expect(r2.stats.inferencesRun).toBe(0);
      expect(r2.warnings).toHaveLength(2);
      expect(r2.exitCode).toBe(1); // Exceeded --max-warnings 1
    } finally {
      fs.rmSync(tmpRepo, { recursive: true, force: true });
      fs.rmSync(tmpCache, { recursive: true, force: true });
    }
  });
});
