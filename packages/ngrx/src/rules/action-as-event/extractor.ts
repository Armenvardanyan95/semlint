import type { ExtractedSnippet, ExtractorInput, RuleExtractor, SourceRange } from "@semlintjs/core";

const RULE_ID = "ngrx/action-as-event";

interface AstNode {
  type: string;
  loc?: SourceRange;
  [key: string]: unknown;
}

function isAstNode(value: unknown): value is AstNode {
  return typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";
}

function getCalleeName(callee: unknown): string | null {
  if (!isAstNode(callee)) return null;
  if (callee.type === "Identifier" && typeof callee.name === "string") {
    return callee.name;
  }
  if (
    callee.type === "MemberExpression" &&
    callee.computed === false &&
    isAstNode(callee.property) &&
    callee.property.type === "Identifier" &&
    typeof callee.property.name === "string"
  ) {
    return callee.property.name;
  }
  return null;
}

function extractStaticString(node: unknown): string | null {
  if (!isAstNode(node)) return null;
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node.type === "TemplateLiteral") {
    const expressions = Array.isArray(node.expressions) ? node.expressions : [];
    const quasis = Array.isArray(node.quasis) ? node.quasis : [];
    if (expressions.length === 0 && quasis.length === 1 && isAstNode(quasis[0])) {
      const val = quasis[0].value as { cooked?: string; raw?: string } | undefined;
      return val?.cooked ?? val?.raw ?? null;
    }
  }
  return null;
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function capitalizeWord(word: string): string {
  if (word.length === 0) return word;
  // Preserve all-caps acronyms like API, HTTP, ID, URL
  if (/^[A-Z0-9]{2,}$/.test(word)) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Splits camelCase / PascalCase / snake_case / kebab-case keys into readable Title Case words.
 * Multi-word strings (containing spaces) preserve their wording with normalized whitespace.
 */
export function normalizeEventName(rawKey: string, isIdentifierKey: boolean): string {
  const trimmed = normalizeWhitespace(rawKey);
  if (!trimmed) return "";

  if (!isIdentifierKey && trimmed.includes(" ")) {
    return trimmed;
  }

  // Split camelCase, acronym boundaries (HTTPRequest -> HTTP Request), digits, underscores, hyphens
  const spaced = trimmed
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");

  return spaced
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .map(capitalizeWord)
    .join(" ");
}

function normalizeSourceName(rawSource: string): string {
  let cleaned = normalizeWhitespace(rawSource);
  if (cleaned.startsWith("[") && cleaned.endsWith("]") && cleaned.length >= 2) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function getObjectProperty(obj: AstNode, propName: string): AstNode | null {
  const properties = Array.isArray(obj.properties) ? obj.properties : [];
  for (const prop of properties) {
    if (!isAstNode(prop) || prop.type !== "Property" || prop.computed === true) continue;
    const key = prop.key;
    if (!isAstNode(key)) continue;
    if (key.type === "Identifier" && key.name === propName) return prop;
    if (key.type === "Literal" && key.value === propName) return prop;
  }
  return null;
}

export const actionAsEventExtractor: RuleExtractor = {
  id: RULE_ID,
  languages: ["typescript"],

  extract(input: ExtractorInput): ExtractedSnippet[] {
    if (input.language !== "typescript") return [];
    const results: ExtractedSnippet[] = [];

    function visit(node: unknown): void {
      if (!isAstNode(node)) return;

      if (node.type === "CallExpression") {
        const calleeName = getCalleeName(node.callee);
        const args = Array.isArray(node.arguments) ? node.arguments : [];

        if (calleeName === "createAction" && args.length >= 1) {
          const typeArg = args[0];
          const actionType = extractStaticString(typeArg);
          if (actionType && isAstNode(typeArg) && typeArg.loc) {
            const normalized = normalizeWhitespace(actionType);
            if (normalized.length > 0) {
              results.push({
                ruleId: RULE_ID,
                filePath: input.filePath,
                snippet: normalized,
                loc: typeArg.loc,
                language: "typescript",
                meta: { api: "createAction" },
              });
            }
          }
        } else if (calleeName === "createActionGroup" && args.length >= 1) {
          const configArg = args[0];
          if (isAstNode(configArg) && configArg.type === "ObjectExpression") {
            const sourceProp = getObjectProperty(configArg, "source");
            const eventsProp = getObjectProperty(configArg, "events");
            const rawSource = sourceProp ? extractStaticString(sourceProp.value) : null;

            if (rawSource && eventsProp && isAstNode(eventsProp.value) && eventsProp.value.type === "ObjectExpression") {
              const sourceName = normalizeSourceName(rawSource);
              const eventProps = Array.isArray(eventsProp.value.properties) ? eventsProp.value.properties : [];

              for (const evProp of eventProps) {
                if (!isAstNode(evProp) || evProp.type !== "Property" || evProp.computed === true) {
                  continue;
                }
                const key = evProp.key;
                if (!isAstNode(key) || !key.loc) continue;

                let normalizedEvent = "";
                if (key.type === "Identifier" && typeof key.name === "string") {
                  normalizedEvent = normalizeEventName(key.name, true);
                } else if (key.type === "Literal" && typeof key.value === "string") {
                  normalizedEvent = normalizeEventName(key.value, false);
                } else {
                  continue;
                }

                if (normalizedEvent.length > 0) {
                  results.push({
                    ruleId: RULE_ID,
                    filePath: input.filePath,
                    snippet: `[${sourceName}] ${normalizedEvent}`,
                    loc: key.loc,
                    language: "typescript",
                    meta: { api: "createActionGroup" },
                  });
                }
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

    visit(input.ast);
    return results;
  },
};

export default actionAsEventExtractor;
