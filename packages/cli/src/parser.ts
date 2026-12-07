import { parseForESLint as parseAngularTemplate } from "@angular-eslint/template-parser";
import { parseForESLint as parseTypeScript } from "@typescript-eslint/parser";
import type { BundledRule, ExtractedSnippet, RuleLanguage, SourceRange } from "@semlintjs/core";
import { buildIgnoreMap, isIgnoredAtLine, type AstComment, type IgnoreRuleMap } from "./ignores.js";

export interface ParsedUnit {
  filePath: string;
  language: RuleLanguage;
  source: string;
  ast: unknown;
  ignores: IgnoreRuleMap;
  /** 0-based line delta added to template locations to map back to the host `.ts` file. */
  lineOffset: number;
  /** Column offset on line 1 of an inline template inside a `.ts` file. */
  firstLineColumnOffset: number;
}

interface InlineTemplateSpan {
  template: string;
  lineOffset: number;
  firstLineColumnOffset: number;
}

function isAstNode(value: unknown): value is Record<string, unknown> & { type: string } {
  return typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";
}

function getDecoratorName(decorator: Record<string, unknown>): string | null {
  const expr = decorator.expression as Record<string, unknown> | undefined;
  if (!expr) return null;
  if (expr.type === "CallExpression") {
    const callee = expr.callee as Record<string, unknown> | undefined;
    if (callee?.type === "Identifier" && typeof callee.name === "string") {
      return callee.name;
    }
    if (
      callee?.type === "MemberExpression" &&
      callee.computed === false &&
      isAstNode(callee.property) &&
      callee.property.type === "Identifier" &&
      typeof callee.property.name === "string"
    ) {
      return callee.property.name;
    }
  }
  return null;
}

function getPropertyKeyName(prop: Record<string, unknown>): string | null {
  if (prop.computed === true) return null;
  const key = prop.key as Record<string, unknown> | undefined;
  if (!key) return null;
  if (key.type === "Identifier" && typeof key.name === "string") return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return null;
}

/**
 * Finds inline `@Component({ template: ... })` strings in ANY TypeScript file
 * (does not assume `.component.ts` filename suffixes).
 */
export function findInlineComponentTemplates(tsAst: unknown): InlineTemplateSpan[] {
  const results: InlineTemplateSpan[] = [];

  function visit(node: unknown): void {
    if (!isAstNode(node)) return;

    if (node.type === "Decorator" && getDecoratorName(node) === "Component") {
      const expr = node.expression as Record<string, unknown>;
      const args = Array.isArray(expr.arguments) ? expr.arguments : [];
      const firstArg = args[0];
      if (isAstNode(firstArg) && firstArg.type === "ObjectExpression" && Array.isArray(firstArg.properties)) {
        for (const prop of firstArg.properties) {
          if (!isAstNode(prop) || prop.type !== "Property") continue;
          if (getPropertyKeyName(prop) !== "template") continue;
          const val = prop.value;
          if (!isAstNode(val)) continue;

          if (val.type === "TemplateLiteral") {
            const expressions = Array.isArray(val.expressions) ? val.expressions : [];
            const quasis = Array.isArray(val.quasis) ? val.quasis : [];
            if (expressions.length === 0 && quasis.length === 1 && isAstNode(quasis[0])) {
              const quasi = quasis[0];
              const rawVal = (quasi.value as { raw?: string; cooked?: string } | undefined)?.cooked ??
                (quasi.value as { raw?: string } | undefined)?.raw;
              const loc = val.loc as SourceRange | undefined;
              if (typeof rawVal === "string" && loc) {
                results.push({
                  template: rawVal,
                  lineOffset: loc.start.line - 1,
                  // +1 skips the opening backtick
                  firstLineColumnOffset: loc.start.column + 1,
                });
              }
            }
          } else if (val.type === "Literal" && typeof val.value === "string") {
            const loc = val.loc as SourceRange | undefined;
            if (loc) {
              results.push({
                template: val.value,
                lineOffset: loc.start.line - 1,
                // +1 skips the opening quote
                firstLineColumnOffset: loc.start.column + 1,
              });
            }
          }
        }
      }
    }

    for (const [key, value] of Object.entries(node)) {
      if (key === "parent" || key === "loc" || key === "range" || key === "tokens" || key === "comments") {
        continue;
      }
      if (Array.isArray(value)) {
        for (const item of value) visit(item);
      } else if (isAstNode(value)) {
        visit(value);
      }
    }
  }

  visit(tsAst);
  return results;
}

function mapTemplateLoc(loc: SourceRange, lineOffset: number, firstLineColumnOffset: number): SourceRange {
  if (lineOffset === 0 && firstLineColumnOffset === 0) return loc;
  return {
    start: {
      line: loc.start.line + lineOffset,
      column: loc.start.line === 1 ? loc.start.column + firstLineColumnOffset : loc.start.column,
    },
    end: {
      line: loc.end.line + lineOffset,
      column: loc.end.line === 1 ? loc.end.column + firstLineColumnOffset : loc.end.column,
    },
  };
}

/**
 * Parses a `.ts` or `.html` file into one or more AST units.
 * For `.ts` files containing `@Component({ template })`, returns both the TS unit
 * and one `angular-template` unit per inline template with exact source offsets.
 */
export function parseSourceFile(filePath: string, source: string): ParsedUnit[] {
  const lower = filePath.toLowerCase();

  if (lower.endsWith(".html")) {
    const parsed = parseAngularTemplate(source, { filePath });
    const comments = (parsed.ast as { comments?: AstComment[] }).comments;
    return [
      {
        filePath,
        language: "angular-template",
        source,
        ast: parsed.ast,
        ignores: buildIgnoreMap(comments, 0),
        lineOffset: 0,
        firstLineColumnOffset: 0,
      },
    ];
  }

  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".mts") || lower.endsWith(".cts")) {
    const parsed = parseTypeScript(source, {
      filePath,
      loc: true,
      range: true,
      comment: true,
      ecmaVersion: "latest",
      sourceType: "module",
      jsx: lower.endsWith(".tsx"),
    });
    const tsComments = (parsed.ast as { comments?: AstComment[] }).comments;
    const tsIgnores = buildIgnoreMap(tsComments, 0);

    const units: ParsedUnit[] = [
      {
        filePath,
        language: "typescript",
        source,
        ast: parsed.ast,
        ignores: tsIgnores,
        lineOffset: 0,
        firstLineColumnOffset: 0,
      },
    ];

    const inlineTemplates = findInlineComponentTemplates(parsed.ast);
    for (const span of inlineTemplates) {
      try {
        const parsedTpl = parseAngularTemplate(span.template, { filePath: `${filePath}#inline-template` });
        const tplComments = (parsedTpl.ast as { comments?: AstComment[] }).comments;
        units.push({
          filePath,
          language: "angular-template",
          source: span.template,
          ast: parsedTpl.ast,
          ignores: buildIgnoreMap(tplComments, span.lineOffset),
          lineOffset: span.lineOffset,
          firstLineColumnOffset: span.firstLineColumnOffset,
        });
      } catch {
        // Skip malformed inline templates gracefully so one broken snippet doesn't abort the run
      }
    }

    return units;
  }

  return [];
}

/**
 * Runs all matching rule extractors on a single file, maps inline template locations
 * back to host `.ts` coordinates, and filters out snippets suppressed by inline ignore directives.
 */
export function extractSnippetsFromFile(
  filePath: string,
  source: string,
  rules: readonly BundledRule[],
): ExtractedSnippet[] {
  const units = parseSourceFile(filePath, source);
  const tsUnit = units.find((u) => u.language === "typescript");
  const results: ExtractedSnippet[] = [];

  for (const unit of units) {
    for (const rule of rules) {
      if (!rule.extractor.languages.includes(unit.language)) continue;
      const extracted = rule.extractor.extract({
        filePath: unit.filePath,
        source: unit.source,
        language: unit.language,
        ast: unit.ast,
      });

      for (const item of extracted) {
        const mappedLoc = mapTemplateLoc(item.loc, unit.lineOffset, unit.firstLineColumnOffset);
        const startLine = mappedLoc.start.line;
        if (isIgnoredAtLine(unit.ignores, startLine, item.ruleId)) {
          continue;
        }
        // Also respect TS-level disable comments (e.g. `// semlint-disable` at top of a `.ts` file)
        if (unit.language === "angular-template" && tsUnit && isIgnoredAtLine(tsUnit.ignores, startLine, item.ruleId)) {
          continue;
        }
        results.push({
          ...item,
          loc: mappedLoc,
        });
      }
    }
  }

  return results;
}
