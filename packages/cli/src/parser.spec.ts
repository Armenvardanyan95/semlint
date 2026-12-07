import { describe, expect, it } from "vitest";
import type { BundledRule } from "@semlintjs/core";
import { BASE_MODEL_CONFIG } from "@semlintjs/core";
import { extractSnippetsFromFile, parseSourceFile } from "./parser.js";

function makeDummyRule(id: string, language: "typescript" | "angular-template"): BundledRule {
  return {
    metadata: {
      id,
      version: "0.1.0",
      languages: [language],
      description: "Test dummy rule for parser pipeline verification.",
      message: "Dummy warning",
      promptTemplate: "Test prompt template for unit test.",
      defaultThreshold: 0.85,
      temperature: 1.0,
      baseModel: { id: BASE_MODEL_CONFIG.id, sha256: BASE_MODEL_CONFIG.sha256 },
      adapter: { url: null, sha256: null },
    },
    extractor: {
      id,
      languages: [language],
      extract({ filePath, ast }) {
        if (language === "angular-template") {
          const nodes = (ast as { templateNodes?: Array<{ type: string; loc: { start: { line: number; column: number }; end: { line: number; column: number } } }> }).templateNodes ?? [];
          return nodes
            .filter((n) => n.type === "DeferredBlock")
            .map((n) => ({
              ruleId: id,
              filePath,
              snippet: "defer-block",
              loc: n.loc,
              language,
            }));
        }
        return [
          {
            ruleId: id,
            filePath,
            snippet: "line-2",
            loc: { start: { line: 2, column: 0 }, end: { line: 2, column: 10 } },
            language,
          },
          {
            ruleId: id,
            filePath,
            snippet: "line-5",
            loc: { start: { line: 5, column: 0 }, end: { line: 5, column: 10 } },
            language,
          },
        ];
      },
    },
  };
}

describe("parseSourceFile & inline @Component templates", () => {
  it("parses inline @Component templates in any .ts file (not just .component.ts) and maps line offsets", () => {
    const tsSource = [
      `import { Component } from "@angular/core";`,
      ``,
      `@Component({`,
      `  selector: "app-home",`,
      `  template: \``,
      `    @defer (on idle) { <app-hero></app-hero> }`,
      `    <!-- semlint-disable-next-line angular/no-defer-above-the-fold -->`,
      `    @defer (on viewport) { <app-nav></app-nav> }`,
      `  \`,`,
      `})`,
      `export class Home {}`,
    ].join("\n");

    const units = parseSourceFile("src/pages/home.ts", tsSource);
    expect(units.map((u) => u.language)).toEqual(["typescript", "angular-template"]);

    const snippets = extractSnippetsFromFile("src/pages/home.ts", tsSource, [
      makeDummyRule("angular/no-defer-above-the-fold", "angular-template"),
    ]);
    // Second @defer (line 8) is suppressed by the HTML ignore directive on line 7!
    expect(snippets).toHaveLength(1);
    expect(snippets[0]?.loc.start.line).toBe(6);
  });

  it("handles TS semlint-disable-next-line and block disable/enable directives", () => {
    const tsSource = [
      `// semlint-disable-next-line ngrx/action-as-event -- intentional`,
      `export const a = 1;`,
      `/* semlint-disable ngrx/action-as-event */`,
      `export const b = 2;`,
      `export const c = 3;`,
      `/* semlint-enable ngrx/action-as-event */`,
    ].join("\n");

    const snippets = extractSnippetsFromFile("src/actions.ts", tsSource, [
      makeDummyRule("ngrx/action-as-event", "typescript"),
    ]);
    expect(snippets).toEqual([]);
  });

  it("handles HTML semlint-disable-next-line in standalone .html files", () => {
    const html = [
      `<!-- semlint-disable-next-line angular/no-defer-above-the-fold -->`,
      `@defer (on idle) { <app-hero></app-hero> }`,
      `@defer (on idle) { <app-navbar></app-navbar> }`,
    ].join("\n");

    const snippets = extractSnippetsFromFile("src/app/home.html", html, [
      makeDummyRule("angular/no-defer-above-the-fold", "angular-template"),
    ]);
    expect(snippets).toHaveLength(1);
    expect(snippets[0]?.loc.start.line).toBe(3);
  });
});
