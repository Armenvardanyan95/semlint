import { parse } from "@typescript-eslint/parser";

const ALLOWED_EXTERNAL_IMPORTS = new Set(["@semlintjs/core"]);

const FORBIDDEN_GLOBALS = new Set([
  "process",
  "globalThis",
  "global",
  "require",
  "eval",
  "Function",
  "__dirname",
  "__filename",
  "Deno",
  "Bun",
  "fetch",
]);

export interface GuardrailViolation {
  line: number;
  column: number;
  message: string;
}

function isAstNode(value: unknown): value is Record<string, unknown> & { type: string } {
  return typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";
}

function getLoc(node: Record<string, unknown>): { line: number; column: number } {
  const loc = node.loc as { start?: { line: number; column: number } } | undefined;
  return loc?.start ?? { line: 1, column: 0 };
}

/**
 * Static AST guardrail for contributor `extractor.ts` files.
 * Enforces purity hygiene: only `@semlintjs/core` (or same-folder `./` helpers) may be imported,
 * and bans Node built-ins, dynamic `import()`, `eval`, `Function`, `require`, `process`, and `globalThis`.
 */
export function checkExtractorSource(source: string, filePath = "extractor.ts"): GuardrailViolation[] {
  const violations: GuardrailViolation[] = [];

  let ast: unknown;
  try {
    ast = parse(source, {
      filePath,
      loc: true,
      range: true,
      ecmaVersion: "latest",
      sourceType: "module",
    });
  } catch (err) {
    return [
      {
        line: 1,
        column: 0,
        message: `Failed to parse extractor TypeScript: ${err instanceof Error ? err.message : String(err)}`,
      },
    ];
  }

  function visit(node: unknown, parent?: Record<string, unknown>, parentKey?: string): void {
    if (!isAstNode(node)) return;

    if (node.type === "ImportDeclaration" || node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration") {
      const src = node.source as { value?: unknown } | null | undefined;
      if (src && typeof src.value === "string") {
        const spec = src.value;
        const isAllowedLocal = spec.startsWith("./") && !spec.includes("..");
        if (!ALLOWED_EXTERNAL_IMPORTS.has(spec) && !isAllowedLocal) {
          const { line, column } = getLoc(node);
          violations.push({
            line,
            column,
            message: `Disallowed import "${spec}". Extractors may only import from "@semlintjs/core" or same-folder "./" modules.`,
          });
        }
      }
    }

    if (node.type === "ImportExpression") {
      const { line, column } = getLoc(node);
      violations.push({
        line,
        column,
        message: `Dynamic import() is forbidden in extractor.ts.`,
      });
    }

    if (node.type === "TSImportType") {
      const arg = node.argument as { literal?: { value?: unknown } } | undefined;
      const spec = arg?.literal?.value;
      if (typeof spec === "string" && !ALLOWED_EXTERNAL_IMPORTS.has(spec) && !(spec.startsWith("./") && !spec.includes(".."))) {
        const { line, column } = getLoc(node);
        violations.push({
          line,
          column,
          message: `Disallowed type import "${spec}" in extractor.ts.`,
        });
      }
    }

    if (node.type === "Identifier" && typeof node.name === "string" && FORBIDDEN_GLOBALS.has(node.name)) {
      const isNonComputedProperty =
        parent?.type === "MemberExpression" && parentKey === "property" && parent.computed === false;
      const isObjectPropertyKey =
        parent?.type === "Property" && parentKey === "key" && parent.computed === false;
      const isTypePropertyKey =
        (parent?.type === "TSPropertySignature" || parent?.type === "MethodDefinition" || parent?.type === "PropertyDefinition") &&
        parentKey === "key" &&
        parent.computed === false;
      const isImportSpecifier =
        parent?.type === "ImportSpecifier" || parent?.type === "ExportSpecifier";

      if (!isNonComputedProperty && !isObjectPropertyKey && !isTypePropertyKey && !isImportSpecifier) {
        const { line, column } = getLoc(node);
        violations.push({
          line,
          column,
          message: `Forbidden global or runtime primitive "${node.name}" in extractor.ts.`,
        });
      }
    }

    for (const [key, value] of Object.entries(node)) {
      if (key === "parent" || key === "loc" || key === "range" || key === "tokens" || key === "comments") {
        continue;
      }
      if (Array.isArray(value)) {
        for (const item of value) {
          visit(item, node, key);
        }
      } else if (isAstNode(value)) {
        visit(value, node, key);
      }
    }
  }

  visit(ast);
  return violations;
}
