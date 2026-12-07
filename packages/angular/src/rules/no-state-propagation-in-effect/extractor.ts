import type { ExtractedSnippet, ExtractorInput, RuleExtractor, SourceRange } from "@semlintjs/core";

const RULE_ID = "angular/no-state-propagation-in-effect";
const MAX_SNIPPET_CHARS = 800;

interface AstNode {
  type: string;
  loc?: SourceRange;
  range?: [number, number];
  [key: string]: unknown;
}

function isAstNode(value: unknown): value is AstNode {
  return typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";
}

function isAngularEffectCall(callee: unknown): boolean {
  if (!isAstNode(callee)) return false;
  if (callee.type === "Identifier" && callee.name === "effect") {
    return true;
  }
  if (
    callee.type === "MemberExpression" &&
    callee.computed === false &&
    isAstNode(callee.object) &&
    callee.object.type === "Identifier" &&
    (callee.object.name === "core" || callee.object.name === "ngCore") &&
    isAstNode(callee.property) &&
    callee.property.type === "Identifier" &&
    callee.property.name === "effect"
  ) {
    return true;
  }
  return false;
}

function isFunctionNode(node: unknown): node is AstNode {
  return isAstNode(node) && (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression");
}

function isEmptyFunctionBody(fn: AstNode): boolean {
  const body = fn.body;
  if (!isAstNode(body)) return true;
  if (body.type === "BlockStatement") {
    const stmts = Array.isArray(body.body) ? body.body : [];
    return stmts.length === 0;
  }
  return false;
}

function dedentAndNormalize(raw: string): string {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  if (lines.length === 1) {
    return lines[0]!.trim();
  }

  let minIndent = Number.POSITIVE_INFINITY;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim().length === 0) continue;
    const indent = line.match(/^[ \t]*/)?.[0].length ?? 0;
    if (indent < minIndent) minIndent = indent;
  }

  const normalized = lines
    .map((line, idx) => {
      if (idx === 0) return line.trim();
      if (line.trim().length === 0) return "";
      const trimAmt = Number.isFinite(minIndent) ? minIndent : 0;
      return line.slice(trimAmt).trimEnd();
    })
    .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
    .join("\n")
    .trim();

  if (normalized.length > MAX_SNIPPET_CHARS) {
    return `${normalized.slice(0, MAX_SNIPPET_CHARS - 3).trimEnd()}...`;
  }
  return normalized;
}

function sliceNodeSource(source: string, node: AstNode): string | null {
  if (!Array.isArray(node.range) || node.range.length !== 2) return null;
  const [start, end] = node.range;
  if (typeof start !== "number" || typeof end !== "number" || end <= start) return null;
  return source.slice(start, end);
}

export const noStatePropagationInEffectExtractor: RuleExtractor = {
  id: RULE_ID,
  languages: ["typescript"],

  extract(input: ExtractorInput): ExtractedSnippet[] {
    if (input.language !== "typescript") return [];
    const results: ExtractedSnippet[] = [];

    function visit(node: unknown): void {
      if (!isAstNode(node)) return;

      if (node.type === "CallExpression" && isAngularEffectCall(node.callee) && node.loc) {
        const args = Array.isArray(node.arguments) ? node.arguments : [];
        const fn = args[0];
        if (isFunctionNode(fn) && !isEmptyFunctionBody(fn)) {
          const raw = sliceNodeSource(input.source, fn);
          if (raw) {
            const normalized = dedentAndNormalize(raw);
            if (normalized) {
              results.push({
                ruleId: RULE_ID,
                filePath: input.filePath,
                snippet: `effect(${normalized})`,
                loc: node.loc,
                language: "typescript",
              });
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

    visit(input.ast);
    return results;
  },
};

export default noStatePropagationInEffectExtractor;
