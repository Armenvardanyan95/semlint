import fs from "node:fs";
import path from "node:path";
import { parseForESLint as parseTemplate } from "@angular-eslint/template-parser";
import { checkExtractorSource } from "@semlintjs/core";
import { extractSnippetsFromFile } from "@semlintjs/cli";
import { describe, expect, it } from "vitest";
import angularRulePack from "../../index.js";
import { eventHandlerNamesActionExtractor } from "./extractor.js";

function runHtml(template: string) {
  const parsed = parseTemplate(template, { filePath: "page.html" });
  return eventHandlerNamesActionExtractor.extract({
    filePath: "page.html",
    source: template,
    language: "angular-template",
    ast: parsed.ast,
  });
}

describe("angular/event-handler-names-action extractor", () => {
  it("passes AST purity guardrails", () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, "extractor.ts"), "utf8");
    expect(checkExtractorSource(src, "extractor.ts")).toEqual([]);
  });

  it("extracts event bindings from HTML and ignores inline assignments, $event plumbing, and emit/set", () => {
    const html = [
      `<form (ngSubmit)="onFormSubmit()">`,
      `  <button (click)="handleButtonClick($event)">Save</button>`,
      `  <button (click)="saveUserData()">Save</button>`,
      `  <input (keydown.enter)="onEnterPressed()" (blur)="validateEmail()" />`,
      `  <button (click)="isOpen = !isOpen">Toggle</button>`,
      `  <button (click)="$event.stopPropagation(); onRowClick(row.id)">Row</button>`,
      `  <button (click)="closed.emit()">Emit</button>`,
      `  <button (click)="vm.onClick()">VM</button>`,
      `  <input [(ngModel)]="username" />`,
      `</form>`,
    ].join("\n");

    const snippets = runHtml(html);
    expect(snippets.map((s) => ({ snippet: s.snippet, line: s.loc.start.line }))).toEqual([
      { snippet: "(ngSubmit) -> onFormSubmit", line: 1 },
      { snippet: "(click) -> handleButtonClick", line: 2 },
      { snippet: "(click) -> saveUserData", line: 3 },
      { snippet: "(keydown.enter) -> onEnterPressed", line: 4 },
      { snippet: "(blur) -> validateEmail", line: 4 },
      { snippet: "(click) -> onRowClick", line: 6 },
      { snippet: "(click) -> onClick", line: 8 },
    ]);
  });

  it("extracts event bindings from inline @Component templates in non-.component.ts files", () => {
    const tsCode = [
      `import { Component } from "@angular/core";`,
      `@Component({`,
      `  selector: "app-toolbar",`,
      `  template: \``,
      `    <button (click)="onBtnClick()">A</button>`,
      `    <!-- semlint-disable-next-line angular/event-handler-names-action -->`,
      `    <button (click)="onClick()">Ignored</button>`,
      `    <button (click)="exportCsv()">Export</button>`,
      `  \`,`,
      `})`,
      `export class Toolbar {}`,
    ].join("\n");

    const snippets = extractSnippetsFromFile("src/ui/toolbar.ts", tsCode, angularRulePack.rules);
    expect(snippets.map((s) => ({ snippet: s.snippet, line: s.loc.start.line }))).toEqual([
      { snippet: "(click) -> onBtnClick", line: 5 },
      { snippet: "(click) -> exportCsv", line: 8 },
    ]);
  });
});
