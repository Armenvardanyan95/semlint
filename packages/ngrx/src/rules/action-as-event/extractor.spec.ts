import fs from "node:fs";
import path from "node:path";
import { parse } from "@typescript-eslint/parser";
import { checkExtractorSource } from "@semlintjs/core";
import { describe, expect, it } from "vitest";
import { actionAsEventExtractor, normalizeEventName } from "./extractor.js";

function runExtract(source: string) {
  const ast = parse(source, {
    filePath: "actions.ts",
    loc: true,
    range: true,
    ecmaVersion: "latest",
    sourceType: "module",
  });
  return actionAsEventExtractor.extract({
    filePath: "actions.ts",
    source,
    language: "typescript",
    ast,
  });
}

describe("ngrx/action-as-event extractor", () => {
  it("passes AST purity guardrails", () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, "extractor.ts"), "utf8");
    expect(checkExtractorSource(src, "extractor.ts")).toEqual([]);
  });

  it("extracts static createAction string and template literals while skipping dynamic ones", () => {
    const code = [
      `import { createAction, props } from "@ngrx/store";`,
      `const prefix = "Users";`,
      `export const loadUsers = createAction("[Users Page] Load Users");`,
      `export const usersLoaded = createAction(\`[Users API] Users Loaded\`, props<{ users: string[] }>());`,
      `export const dynamic1 = createAction(\`[\${prefix}] Load\`);`,
      `export const dynamic2 = createAction(prefix + " Load");`,
      `export const dynamic3 = createAction(prefix);`,
    ].join("\n");

    const snippets = runExtract(code);
    expect(snippets.map((s) => s.snippet)).toEqual([
      "[Users Page] Load Users",
      "[Users API] Users Loaded",
    ]);
    expect(snippets[0]?.loc.start.line).toBe(3);
    expect(snippets[1]?.loc.start.line).toBe(4);
  });

  it("normalizes createActionGroup keys (string, camelCase, acronyms) and maps loc to exact event key", () => {
    const code = [
      `import { createActionGroup, emptyProps, props } from "@ngrx/store";`,
      `const DYN = "dynamic";`,
      `export const UsersActions = createActionGroup({`,
      `  source: "Users Page",`,
      `  events: {`,
      `    "Load Users": emptyProps(),`,
      `    pageOpened: emptyProps(),`,
      `    fetchAPIKeys: props<{ orgId: string }>(),`,
      `    "userLoggedIn": emptyProps(),`,
      `    [DYN]: emptyProps(),`,
      `    ...extraEvents,`,
      `  },`,
      `});`,
    ].join("\n");

    const snippets = runExtract(code);
    expect(snippets.map((s) => ({ snippet: s.snippet, line: s.loc.start.line }))).toEqual([
      { snippet: "[Users Page] Load Users", line: 6 },
      { snippet: "[Users Page] Page Opened", line: 7 },
      { snippet: "[Users Page] Fetch API Keys", line: 8 },
      { snippet: "[Users Page] User Logged In", line: 9 },
    ]);
  });

  it("avoids double brackets when source is already bracketed and skips dynamic source", () => {
    const code = [
      `export const A = createActionGroup({`,
      `  source: "[Cart]",`,
      `  events: { itemAdded: emptyProps() },`,
      `});`,
      `export const B = createActionGroup({`,
      `  source: DYNAMIC_SOURCE,`,
      `  events: { itemRemoved: emptyProps() },`,
      `});`,
    ].join("\n");

    const snippets = runExtract(code);
    expect(snippets.map((s) => s.snippet)).toEqual(["[Cart] Item Added"]);
  });

  it("splits camelCase and acronym event names cleanly", () => {
    expect(normalizeEventName("loginButtonClicked", true)).toBe("Login Button Clicked");
    expect(normalizeEventName("loadHTTPData", true)).toBe("Load HTTP Data");
    expect(normalizeEventName("Users Loaded Success", false)).toBe("Users Loaded Success");
  });
});
