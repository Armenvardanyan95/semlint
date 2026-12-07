import type { ExtractedSnippet, ExtractorInput, RuleExtractor, SourceRange } from "@semlintjs/core";

const RULE_ID = "angular/no-data-fetching-in-presentational-component";

const PURE_PLATFORM_DI = new Set([
  "ElementRef",
  "Renderer2",
  "ChangeDetectorRef",
  "DestroyRef",
  "Injector",
  "EnvironmentInjector",
  "ViewContainerRef",
  "TemplateRef",
  "DOCUMENT",
  "PLATFORM_ID",
  "NgZone",
  "ApplicationRef",
  "LOCALE_ID",
  "Title",
  "Meta",
  "HostAttributeToken",
  "ANIMATION_MODULE_TYPE",
]);

const HTTP_VERBS = new Set(["get", "post", "put", "patch", "delete", "request"]);
const STORE_METHODS = new Set(["dispatch", "select", "selectSignal"]);
const DIRECT_FETCH_CALLS = new Set(["httpResource", "rxResource", "resource", "fetch"]);

interface AstNode {
  type: string;
  loc?: SourceRange;
  range?: [number, number];
  [key: string]: unknown;
}

function isAstNode(value: unknown): value is AstNode {
  return typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";
}

function getPropertyKeyName(node: unknown): string | null {
  if (!isAstNode(node)) return null;
  if (node.type === "Identifier" && typeof node.name === "string") return node.name;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  return null;
}

function getDecoratorName(dec: unknown): string | null {
  if (!isAstNode(dec) || dec.type !== "Decorator") return null;
  const expr = dec.expression;
  if (!isAstNode(expr)) return null;
  if (expr.type === "Identifier" && typeof expr.name === "string") return expr.name;
  if (expr.type === "CallExpression" && isAstNode(expr.callee)) {
    if (expr.callee.type === "Identifier" && typeof expr.callee.name === "string") {
      return expr.callee.name;
    }
    if (
      expr.callee.type === "MemberExpression" &&
      isAstNode(expr.callee.property) &&
      expr.callee.property.type === "Identifier" &&
      typeof expr.callee.property.name === "string"
    ) {
      return expr.callee.property.name;
    }
  }
  return null;
}

function getComponentDecorator(cls: AstNode): AstNode | null {
  const decorators = Array.isArray(cls.decorators) ? cls.decorators : [];
  for (const dec of decorators) {
    if (getDecoratorName(dec) === "Component") {
      return dec as AstNode;
    }
  }
  return null;
}

function extractSelector(compDec: AstNode): string | null {
  const expr = compDec.expression;
  if (!isAstNode(expr) || expr.type !== "CallExpression") return null;
  const args = Array.isArray(expr.arguments) ? expr.arguments : [];
  const obj = args[0];
  if (!isAstNode(obj) || obj.type !== "ObjectExpression") return null;
  const props = Array.isArray(obj.properties) ? obj.properties : [];
  for (const p of props) {
    if (!isAstNode(p) || p.type !== "Property") continue;
    if (getPropertyKeyName(p.key) !== "selector") continue;
    if (isAstNode(p.value) && p.value.type === "Literal" && typeof p.value.value === "string") {
      return p.value.value.trim();
    }
    if (
      isAstNode(p.value) &&
      p.value.type === "TemplateLiteral" &&
      Array.isArray(p.value.quasis) &&
      p.value.quasis.length === 1 &&
      isAstNode(p.value.quasis[0]) &&
      typeof (p.value.quasis[0].value as { cooked?: unknown })?.cooked === "string"
    ) {
      return ((p.value.quasis[0].value as { cooked: string }).cooked).trim();
    }
  }
  return null;
}

function extractTypeName(typeNode: unknown): string | null {
  if (!isAstNode(typeNode)) return null;
  if (typeNode.type === "TSTypeAnnotation") {
    return extractTypeName(typeNode.typeAnnotation);
  }
  if (typeNode.type === "TSTypeReference") {
    const tn = typeNode.typeName;
    if (isAstNode(tn) && tn.type === "Identifier" && typeof tn.name === "string") {
      return tn.name;
    }
    if (
      isAstNode(tn) &&
      tn.type === "TSQualifiedName" &&
      isAstNode(tn.right) &&
      tn.right.type === "Identifier" &&
      typeof tn.right.name === "string"
    ) {
      return tn.right.name;
    }
  }
  if (typeNode.type === "TSUnionType" && Array.isArray(typeNode.types)) {
    for (const member of typeNode.types) {
      const name = extractTypeName(member);
      if (name) return name;
    }
  }
  return null;
}

function extractTokenExprName(expr: unknown): string | null {
  if (!isAstNode(expr)) return null;
  if (expr.type === "Identifier" && typeof expr.name === "string") return expr.name;
  if (expr.type === "MemberExpression" && isAstNode(expr.property) && expr.property.type === "Identifier" && typeof expr.property.name === "string") {
    return expr.property.name;
  }
  if (expr.type === "TSAsExpression" || expr.type === "TSTypeAssertion" || expr.type === "TSNonNullExpression") {
    return extractTokenExprName(expr.expression);
  }
  return null;
}

function extractInjectDecoratorToken(decorators: unknown): string | null {
  if (!Array.isArray(decorators)) return null;
  for (const dec of decorators) {
    if (getDecoratorName(dec) !== "Inject") continue;
    const expr = (dec as AstNode).expression;
    if (isAstNode(expr) && expr.type === "CallExpression" && Array.isArray(expr.arguments) && expr.arguments.length > 0) {
      return extractTokenExprName(expr.arguments[0]);
    }
  }
  return null;
}

function isSignalInputCall(init: unknown): boolean {
  if (!isAstNode(init) || init.type !== "CallExpression") return false;
  const callee = init.callee;
  if (!isAstNode(callee)) return false;
  if (callee.type === "Identifier" && (callee.name === "input" || callee.name === "model")) {
    return true;
  }
  if (
    callee.type === "MemberExpression" &&
    isAstNode(callee.object) &&
    callee.object.type === "Identifier" &&
    (callee.object.name === "input" || callee.object.name === "model") &&
    isAstNode(callee.property) &&
    callee.property.type === "Identifier" &&
    callee.property.name === "required"
  ) {
    return true;
  }
  return false;
}

function isSignalOutputCall(init: unknown): boolean {
  if (!isAstNode(init) || init.type !== "CallExpression") return false;
  const callee = init.callee;
  if (!isAstNode(callee)) return false;
  return callee.type === "Identifier" && (callee.name === "output" || callee.name === "outputFromObservable");
}

function normalizeRelativeFolder(filePath: string): string | null {
  const normalized = filePath.replace(/\\/g, "/");
  const parts = normalized.split("/").filter((p) => p.length > 0 && p !== ".");
  if (parts.length <= 1) return null;
  // Drop filename
  const dirs = parts.slice(0, -1);

  // Strip prefix up to common Angular source roots if present
  const roots = ["app", "libs", "src", "projects", "packages"];
  let startIdx = 0;
  for (const root of roots) {
    const idx = dirs.lastIndexOf(root);
    if (idx !== -1 && idx + 1 < dirs.length) {
      startIdx = idx + 1;
      break;
    }
  }

  let meaningful = dirs.slice(startIdx).filter((d) => d !== "src" && d !== "lib");
  if (meaningful.length === 0) {
    meaningful = dirs.slice(-2);
  }
  if (meaningful.length > 3) {
    meaningful = meaningful.slice(-3);
  }
  return meaningful.length > 0 ? meaningful.join("/") : null;
}

function walkSubtree(node: unknown, visit: (n: AstNode) => void): void {
  if (!isAstNode(node)) return;
  visit(node);
  for (const [key, val] of Object.entries(node)) {
    if (key === "parent" || key === "loc" || key === "range" || key === "tokens" || key === "comments") {
      continue;
    }
    if (Array.isArray(val)) {
      for (const item of val) {
        if (isAstNode(item)) walkSubtree(item, visit);
      }
    } else if (isAstNode(val)) {
      walkSubtree(val, visit);
    }
  }
}

function addUnique(list: string[], value: string | null, limit = 10): void {
  if (!value || list.length >= limit) return;
  if (!list.includes(value)) list.push(value);
}

function extractComponentSnippet(cls: AstNode, compDec: AstNode, filePath: string): ExtractedSnippet | null {
  if (!cls.loc) return null;

  const className =
    isAstNode(cls.id) && cls.id.type === "Identifier" && typeof cls.id.name === "string"
      ? cls.id.name
      : "AnonymousComponent";
  const selector = extractSelector(compDec);
  const folder = normalizeRelativeFolder(filePath);

  const inputs: string[] = [];
  const outputs: string[] = [];
  const injected: string[] = [];
  const dataCalls: string[] = [];

  const bodyNode = cls.body;
  const members = isAstNode(bodyNode) && Array.isArray(bodyNode.body) ? bodyNode.body : [];

  for (const member of members) {
    if (!isAstNode(member)) continue;

    // 1. PropertyDefinition: inputs, outputs, inject(...)
    if (member.type === "PropertyDefinition") {
      const propName = getPropertyKeyName(member.key);
      const decs = Array.isArray(member.decorators) ? member.decorators : [];
      for (const d of decs) {
        const dName = getDecoratorName(d);
        if (dName === "Input") addUnique(inputs, propName, 8);
        if (dName === "Output") addUnique(outputs, propName, 8);
      }
      if (isSignalInputCall(member.value)) addUnique(inputs, propName, 8);
      if (isSignalOutputCall(member.value)) addUnique(outputs, propName, 8);
    }

    // 2. MethodDefinition: @Input() setter, constructor DI
    if (member.type === "MethodDefinition") {
      const mName = getPropertyKeyName(member.key);
      const decs = Array.isArray(member.decorators) ? member.decorators : [];
      for (const d of decs) {
        const dName = getDecoratorName(d);
        if (dName === "Input") addUnique(inputs, mName, 8);
        if (dName === "Output") addUnique(outputs, mName, 8);
      }

      if (member.kind === "constructor" && isAstNode(member.value)) {
        const params = Array.isArray(member.value.params) ? member.value.params : [];
        for (const rawParam of params) {
          if (!isAstNode(rawParam)) continue;
          const param =
            rawParam.type === "TSParameterProperty" && isAstNode(rawParam.parameter)
              ? rawParam.parameter
              : rawParam;
          const paramDecs = rawParam.type === "TSParameterProperty" ? rawParam.decorators : param.decorators;
          const injectToken = extractInjectDecoratorToken(paramDecs);
          if (injectToken) {
            addUnique(injected, injectToken, 12);
          } else {
            const typeName = extractTypeName(param.typeAnnotation);
            if (typeName) addUnique(injected, typeName, 12);
          }
        }
      }
    }
  }

  // 3. Walk full class body for inject(...) calls and direct data/store calls
  walkSubtree(bodyNode, (node) => {
    if (node.type !== "CallExpression") return;
    const callee = node.callee;
    if (!isAstNode(callee)) return;

    if (callee.type === "Identifier" && typeof callee.name === "string") {
      if (callee.name === "inject") {
        const args = Array.isArray(node.arguments) ? node.arguments : [];
        if (args.length > 0) {
          addUnique(injected, extractTokenExprName(args[0]), 12);
        }
        return;
      }
      if (DIRECT_FETCH_CALLS.has(callee.name)) {
        addUnique(dataCalls, callee.name, 6);
        return;
      }
    }

    if (
      callee.type === "MemberExpression" &&
      callee.computed === false &&
      isAstNode(callee.property) &&
      callee.property.type === "Identifier" &&
      typeof callee.property.name === "string"
    ) {
      const method = callee.property.name;
      const objName = extractTokenExprName(callee.object);
      if (STORE_METHODS.has(method) && objName && /store|facade/i.test(objName)) {
        addUnique(dataCalls, `${objName}.${method}`, 6);
      } else if (HTTP_VERBS.has(method) && objName && /http|api|client/i.test(objName)) {
        addUnique(dataCalls, `${objName}.${method}`, 6);
      } else if (method === "fetch" && objName === "window") {
        addUnique(dataCalls, "fetch", 6);
      }
    }
  });

  // Deterministic fast-skip: zero direct data calls and zero non-platform DI
  const hasNonPlatformDi = injected.some((token) => !PURE_PLATFORM_DI.has(token));
  if (dataCalls.length === 0 && !hasNonPlatformDi) {
    return null;
  }

  const lines: string[] = [];
  if (folder) lines.push(`Folder: ${folder}`);
  lines.push(`Class: ${className}`);
  lines.push(`Selector: ${selector ?? "(none)"}`);
  lines.push(`Inputs: ${inputs.length > 0 ? inputs.join(", ") : "(none)"}`);
  lines.push(`Outputs: ${outputs.length > 0 ? outputs.join(", ") : "(none)"}`);
  lines.push(`Injected: ${injected.length > 0 ? injected.join(", ") : "(none)"}`);
  if (dataCalls.length > 0) {
    lines.push(`DataCalls: ${dataCalls.join(", ")}`);
  }

  return {
    ruleId: RULE_ID,
    filePath,
    language: "typescript",
    snippet: lines.join("\n"),
    loc: cls.loc,
  };
}

export const noDataFetchingInPresentationalComponentExtractor: RuleExtractor = {
  id: RULE_ID,
  languages: ["typescript"],
  extract(input: ExtractorInput): ExtractedSnippet[] {
    if (input.language !== "typescript") return [];
    const results: ExtractedSnippet[] = [];

    walkSubtree(input.ast, (node) => {
      if (node.type !== "ClassDeclaration" && node.type !== "ClassExpression") return;
      const compDec = getComponentDecorator(node);
      if (!compDec) return;
      const extracted = extractComponentSnippet(node, compDec, input.filePath);
      if (extracted) {
        results.push(extracted);
      }
    });

    return results;
  },
};
