import type { ExtractedSnippet, ExtractorInput, RuleExtractor, SourceRange } from "@semlintjs/core";

const RULE_ID = "angular/event-handler-names-action";

// Angular / RxJS / DOM plumbing methods that aren't user-defined event handler names
const IGNORED_METHOD_NAMES = new Set([
  "stopPropagation",
  "stopImmediatePropagation",
  "preventDefault",
  "emit",
  "next",
  "set",
  "update",
]);

interface TemplateAstNode {
  type?: string;
  name?: string;
  loc?: SourceRange;
  receiver?: TemplateAstNode;
  handler?: { ast?: TemplateAstNode };
  ast?: TemplateAstNode;
  expressions?: TemplateAstNode[];
  [key: string]: unknown;
}

function isNode(value: unknown): value is TemplateAstNode {
  return typeof value === "object" && value !== null;
}

function isEventRootReceiver(node: TemplateAstNode | undefined): boolean {
  let cur = node;
  let guard = 0;
  while (cur && guard++ < 10) {
    if (cur.type === "PropertyRead" && cur.name === "$event") return true;
    cur = cur.receiver;
  }
  return false;
}

function extractCalledMethodNames(expr: TemplateAstNode | undefined, out: string[] = []): string[] {
  if (!expr || typeof expr !== "object") return out;

  if (expr.type === "Chain" && Array.isArray(expr.expressions)) {
    for (const sub of expr.expressions) {
      extractCalledMethodNames(sub, out);
    }
    return out;
  }

  if (expr.type === "Call" || expr.type === "SafeCall") {
    const recv = expr.receiver;
    if (recv && (recv.type === "PropertyRead" || recv.type === "SafePropertyRead") && typeof recv.name === "string") {
      if (!isEventRootReceiver(recv.receiver) && !IGNORED_METHOD_NAMES.has(recv.name)) {
        out.push(recv.name);
      }
    }
  }

  return out;
}

export const eventHandlerNamesActionExtractor: RuleExtractor = {
  id: RULE_ID,
  languages: ["angular-template"],

  extract(input: ExtractorInput): ExtractedSnippet[] {
    if (input.language !== "angular-template") return [];
    const results: ExtractedSnippet[] = [];

    function visit(node: unknown): void {
      if (!isNode(node)) return;

      if (node.type === "BoundEvent" && typeof node.name === "string" && node.loc) {
        const rootExpr = node.handler?.ast ?? node.ast;
        const methodNames = extractCalledMethodNames(rootExpr);
        for (const methodName of methodNames) {
          results.push({
            ruleId: RULE_ID,
            filePath: input.filePath,
            snippet: `(${node.name}) -> ${methodName}`,
            loc: node.loc,
            language: "angular-template",
            meta: {
              event: node.name,
              handler: methodName,
            },
          });
        }
        return;
      }

      for (const [key, value] of Object.entries(node)) {
        if (
          key === "parent" ||
          key === "loc" ||
          key === "range" ||
          key === "tokens" ||
          key === "comments" ||
          key === "sourceSpan" ||
          key === "startSourceSpan" ||
          key === "endSourceSpan" ||
          key === "handlerSpan"
        ) {
          continue;
        }
        if (Array.isArray(value)) {
          for (const item of value) visit(item);
        } else if (isNode(value)) {
          visit(value);
        }
      }
    }

    visit(input.ast);
    return results;
  },
};

export default eventHandlerNamesActionExtractor;
