import fs from "node:fs";
import path from "node:path";
import { parseForESLint as parseTemplate } from "@angular-eslint/template-parser";
import { checkExtractorSource } from "@semlintjs/core";
import { extractSnippetsFromFile } from "@semlintjs/cli";
import { describe, expect, it } from "vitest";
import angularRulePack from "../../index.js";
import { noDeferAboveTheFoldExtractor } from "./extractor.js";

function runHtml(template: string) {
  const parsed = parseTemplate(template, { filePath: "page.html" });
  return noDeferAboveTheFoldExtractor.extract({
    filePath: "page.html",
    source: template,
    language: "angular-template",
    ast: parsed.ast,
  });
}

describe("angular/no-defer-above-the-fold extractor", () => {
  it("passes AST purity guardrails", () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, "extractor.ts"), "utf8");
    expect(checkExtractorSource(src, "extractor.ts")).toEqual([]);
  });

  it("extracts exact trigger, ancestors, position, placeholder, and semantic elements from HTML", () => {
    const html = [
      `<header class="flex p-4 site-header">`,
      `  @defer (on viewport; prefetch on idle) {`,
      `    <app-hero-banner id="main-hero" class="w-full hero-banner">`,
      `      <h1>Welcome</h1>`,
      `      <img ngSrc="hero.jpg" priority />`,
      `    </app-hero-banner>`,
      `  } @placeholder {`,
      `    <div class="skeleton"></div>`,
      `  }`,
      `</header>`,
      `<main>`,
      `  <section><p>Body</p></section>`,
      `</main>`,
      `<footer>`,
      `  @defer (on interaction) {`,
      `    <app-newsletter-modal role="dialog"></app-newsletter-modal>`,
      `  }`,
      `</footer>`,
    ].join("\n");

    const snippets = runHtml(html);
    expect(snippets).toHaveLength(2);

    expect(snippets[0]?.snippet).toContain("trigger: on viewport; prefetch on idle");
    expect(snippets[0]?.snippet).toContain("ancestors: header.site-header");
    expect(snippets[0]?.snippet).toContain("position: top");
    expect(snippets[0]?.snippet).toContain("placeholder: yes");
    expect(snippets[0]?.snippet).toContain('<app-hero-banner id="main-hero" class="hero-banner">');
    expect(snippets[0]?.snippet).toContain("<h1>");
    expect(snippets[0]?.snippet).toContain("<img ngSrc priority>");
    expect(snippets[0]?.loc.start.line).toBe(2);

    expect(snippets[1]?.snippet).toContain("trigger: on interaction");
    expect(snippets[1]?.snippet).toContain("ancestors: footer");
    expect(snippets[1]?.snippet).toContain("position: bottom");
    expect(snippets[1]?.snippet).toContain("placeholder: no");
    expect(snippets[1]?.snippet).toContain('<app-newsletter-modal role="dialog">');
    expect(snippets[1]?.loc.start.line).toBe(15);
  });

  it("handles bare @defer and @if-wrapped elements", () => {
    const html = [
      `@defer {`,
      `  @if (showNav) {`,
      `    <app-top-navbar></app-top-navbar>`,
      `  }`,
      `}`,
    ].join("\n");

    const snippets = runHtml(html);
    expect(snippets).toHaveLength(1);
    expect(snippets[0]?.snippet).toContain("trigger: default (on idle)");
    expect(snippets[0]?.snippet).toContain("<app-top-navbar>");
  });

  it("extracts inline @Component templates from non-.component.ts files with accurate .ts line numbers", () => {
    const tsCode = [
      `import { Component } from "@angular/core";`,
      ``,
      `@Component({`,
      `  selector: "app-landing",`,
      `  template: \``,
      `    <main>`,
      `      @defer (on timer(500ms)) {`,
      `        <app-hero-section><h1>Hello</h1></app-hero-section>`,
      `      }`,
      `    </main>`,
      `  \`,`,
      `})`,
      `export class Landing {}`,
    ].join("\n");

    const snippets = extractSnippetsFromFile("src/features/landing.ts", tsCode, angularRulePack.rules);
    expect(snippets).toHaveLength(1);
    expect(snippets[0]?.filePath).toBe("src/features/landing.ts");
    expect(snippets[0]?.loc.start.line).toBe(7);
    expect(snippets[0]?.snippet).toContain("trigger: on timer(500ms)");
    expect(snippets[0]?.snippet).toContain("<app-hero-section>");
  });
});
