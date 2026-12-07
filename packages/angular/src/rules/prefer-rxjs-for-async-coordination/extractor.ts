import type { ExtractedSnippet, ExtractorInput, RuleExtractor, SourceRange } from "@semlintjs/core";

const RULE_ID = "angular/prefer-rxjs-for-async-coordination";
const MAX_SNIPPET_CHARS = 1000;

const TIMER_CALLS = new Set(["setTimeout", "setInterval", "clearTimeout", "clearInterval"]);
const ASYNC_EFFECT_CALLS = new Set([
  "setTimeout",
  "setInterval",
  "clearTimeout",
  "clearInterval",
  "fetch",
  "addEventListener",
  "subscribe",
  "unsubscribe",
  "then",
  "abort",
  "now",
  "requestAnimationFrame",
]);
const ASYNC_CTORS = new Set([
  "AbortController",
  "Promise",
  "WebSocket",
  "EventSource",
  "ResizeObserver",
  "MutationObserver",
  "IntersectionObserver",
]);
const CANCEL_FLAG_RE = /^(?:is)?(?:cancel(?:led|ed)|aborted|stale|disposed|destroyed)$/i;

interface AstNode {
  type: string;
  loc?: SourceRange;
  range?: [number, number];
  [key: string]: unknown;
}

interface CoordinationSignals {
  hasSetTimer: boolean;
  hasClearTimer: boolean;
  hasAbortController: boolean;
  hasSubscribe: boolean;
  hasUnsubscribe: boolean;
  hasNow: boolean;
  hasTimeComparison: boolean;
  hasAsyncWork: boolean;
  hasIncrement: boolean;
  hasRetryOrQueueLoop: boolean;
  hasChainedThenAssign: boolean;
  hasCancelFlag: boolean;
  hasEffectAsyncCue: boolean;
}

function isAstNode(value: unknown): value is AstNode {
  return typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";
}

function getCalleeName(callee: unknown): string | null {
  if (!isAstNode(callee)) return null;
  if (callee.type === "Identifier" && typeof callee.name === "string") return callee.name;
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

function isEffectCall(node: AstNode): boolean {
  if (node.type !== "CallExpression") return false;
  const callee = node.callee;
  if (!isAstNode(callee)) return false;
  if (callee.type === "Identifier" && callee.name === "effect") return true;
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

function isResourceObjectCall(node: AstNode): boolean {
  if (node.type !== "CallExpression") return false;
  const callee = node.callee;
  if (!isAstNode(callee)) return false;
  const isRes =
    (callee.type === "Identifier" && callee.name === "resource") ||
    (callee.type === "MemberExpression" &&
      callee.computed === false &&
      isAstNode(callee.property) &&
      callee.property.type === "Identifier" &&
      callee.property.name === "resource");
  if (!isRes) return false;
  const args = Array.isArray(node.arguments) ? node.arguments : [];
  return args.length >= 1 && isAstNode(args[0]) && args[0].type === "ObjectExpression";
}

function isFunctionNode(node: unknown): node is AstNode {
  return isAstNode(node) && (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression");
}

function isEmptyBody(fn: AstNode): boolean {
  const body = fn.body;
  if (!isAstNode(body)) return true;
  if (body.type === "BlockStatement") {
    return !Array.isArray(body.body) || body.body.length === 0;
  }
  return false;
}

interface WalkContext {
  inLoop: boolean;
  inWhileLoop: boolean;
  inTry: boolean;
}

function walkNode(
  node: unknown,
  visit: (n: AstNode, ctx: WalkContext) => boolean | void,
  ctx: WalkContext = { inLoop: false, inWhileLoop: false, inTry: false },
): void {
  if (!isAstNode(node)) return;
  const descend = visit(node, ctx);
  if (descend === false) return;

  const isWhile = node.type === "WhileStatement" || node.type === "DoWhileStatement";
  const isLoop =
    isWhile ||
    node.type === "ForStatement" ||
    node.type === "ForOfStatement" ||
    node.type === "ForInStatement";
  const nextCtx: WalkContext = {
    inLoop: ctx.inLoop || isLoop,
    inWhileLoop: ctx.inWhileLoop || isWhile,
    inTry: ctx.inTry || node.type === "TryStatement",
  };

  for (const [key, val] of Object.entries(node)) {
    if (key === "parent" || key === "loc" || key === "range" || key === "tokens" || key === "comments") {
      continue;
    }
    if (Array.isArray(val)) {
      for (const item of val) {
        if (isAstNode(item)) walkNode(item, visit, nextCtx);
      }
    } else if (isAstNode(val)) {
      walkNode(val, visit, nextCtx);
    }
  }
}

function scanSignals(root: AstNode, skipNestedEffectAndResource: boolean): CoordinationSignals {
  const sig: CoordinationSignals = {
    hasSetTimer: false,
    hasClearTimer: false,
    hasAbortController: false,
    hasSubscribe: false,
    hasUnsubscribe: false,
    hasNow: false,
    hasTimeComparison: false,
    hasAsyncWork: false,
    hasIncrement: false,
    hasRetryOrQueueLoop: false,
    hasChainedThenAssign: false,
    hasCancelFlag: false,
    hasEffectAsyncCue: false,
  };

  walkNode(root, (node, ctx) => {
    if (skipNestedEffectAndResource && node !== root && (isEffectCall(node) || isResourceObjectCall(node))) {
      return false;
    }

    if (node.type === "BinaryExpression" && typeof node.operator === "string") {
      if (
        node.operator === "-" ||
        node.operator === "<" ||
        node.operator === "<=" ||
        node.operator === ">" ||
        node.operator === ">="
      ) {
        sig.hasTimeComparison = true;
      }
    }

    if (node.type === "AwaitExpression") {
      sig.hasAsyncWork = true;
      sig.hasEffectAsyncCue = true;
      if (ctx.inWhileLoop || (ctx.inLoop && ctx.inTry)) {
        sig.hasRetryOrQueueLoop = true;
      }
    }

    if (isFunctionNode(node) && node.async === true) {
      sig.hasAsyncWork = true;
      sig.hasEffectAsyncCue = true;
    }

    if (node.type === "UpdateExpression" && node.operator === "++") {
      sig.hasIncrement = true;
      sig.hasEffectAsyncCue = true;
    }

    if (node.type === "VariableDeclarator" && isAstNode(node.id) && node.id.type === "Identifier") {
      if (typeof node.id.name === "string" && CANCEL_FLAG_RE.test(node.id.name)) {
        sig.hasCancelFlag = true;
      }
    }

    if (node.type === "NewExpression" && isAstNode(node.callee) && node.callee.type === "Identifier") {
      const ctor = node.callee.name;
      if (ctor === "AbortController") {
        sig.hasAbortController = true;
        sig.hasEffectAsyncCue = true;
      }
      if (typeof ctor === "string" && ASYNC_CTORS.has(ctor)) {
        sig.hasEffectAsyncCue = true;
      }
    }

    if (node.type === "AssignmentExpression" && isAstNode(node.right) && node.right.type === "CallExpression") {
      const rightCallee = getCalleeName(node.right.callee);
      if (rightCallee === "then") {
        sig.hasChainedThenAssign = true;
        sig.hasAsyncWork = true;
      }
    }

    if (node.type === "CallExpression") {
      const name = getCalleeName(node.callee);
      if (!name) return;

      if (name === "setTimeout" || name === "setInterval") {
        sig.hasSetTimer = true;
        sig.hasEffectAsyncCue = true;
        if (ctx.inLoop) sig.hasRetryOrQueueLoop = true;
      } else if (name === "clearTimeout" || name === "clearInterval") {
        sig.hasClearTimer = true;
        sig.hasEffectAsyncCue = true;
      } else if (name === "abort") {
        sig.hasAbortController = true;
        sig.hasEffectAsyncCue = true;
      } else if (name === "subscribe") {
        sig.hasSubscribe = true;
        sig.hasAsyncWork = true;
        sig.hasEffectAsyncCue = true;
      } else if (name === "unsubscribe") {
        sig.hasUnsubscribe = true;
        sig.hasEffectAsyncCue = true;
      } else if (name === "fetch" || name === "then" || name === "firstValueFrom" || name === "lastValueFrom") {
        sig.hasAsyncWork = true;
        sig.hasEffectAsyncCue = true;
        if (ctx.inWhileLoop || (ctx.inLoop && ctx.inTry)) {
          sig.hasRetryOrQueueLoop = true;
        }
      } else if (name === "now") {
        // Date.now() or performance.now()
        if (
          isAstNode(node.callee) &&
          node.callee.type === "MemberExpression" &&
          isAstNode(node.callee.object) &&
          node.callee.object.type === "Identifier" &&
          (node.callee.object.name === "Date" || node.callee.object.name === "performance")
        ) {
          sig.hasNow = true;
          sig.hasEffectAsyncCue = true;
        }
      } else if (ASYNC_EFFECT_CALLS.has(name) || TIMER_CALLS.has(name)) {
        sig.hasEffectAsyncCue = true;
      }
    }
  });

  return sig;
}

function shouldExtractMethod(sig: CoordinationSignals, methodName: string | null): boolean {
  // Never flag pure teardown ngOnDestroy that only unsubscribes/clears timers
  if (
    methodName === "ngOnDestroy" &&
    !sig.hasSetTimer &&
    !sig.hasSubscribe &&
    !sig.hasAsyncWork &&
    !sig.hasRetryOrQueueLoop
  ) {
    return false;
  }

  return (
    sig.hasSetTimer ||
    sig.hasAbortController ||
    (sig.hasUnsubscribe && sig.hasSubscribe) ||
    (sig.hasNow && sig.hasTimeComparison) ||
    (sig.hasIncrement && sig.hasAsyncWork) ||
    sig.hasRetryOrQueueLoop ||
    sig.hasChainedThenAssign ||
    (sig.hasCancelFlag && sig.hasAsyncWork)
  );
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

function getMemberName(node: AstNode): string | null {
  const key = node.key;
  if (!isAstNode(key)) return null;
  if (key.type === "Identifier" && typeof key.name === "string") return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return null;
}

export const preferRxjsForAsyncCoordinationExtractor: RuleExtractor = {
  id: RULE_ID,
  languages: ["typescript"],
  extract(input: ExtractorInput): ExtractedSnippet[] {
    if (input.language !== "typescript") return [];
    const results: ExtractedSnippet[] = [];

    walkNode(input.ast, (node) => {
      // 1. effect(...) calls with async / timing / cleanup cues
      if (isEffectCall(node) && node.loc) {
        const args = Array.isArray(node.arguments) ? node.arguments : [];
        const cb = args[0];
        if (!isFunctionNode(cb) || isEmptyBody(cb)) return;
        const hasCleanupParam = Array.isArray(cb.params) && cb.params.length > 0;
        const sig = scanSignals(cb, false);
        if (!hasCleanupParam && !sig.hasEffectAsyncCue) return;
        const raw = sliceNodeSource(input.source, node);
        if (!raw) return;
        results.push({
          ruleId: RULE_ID,
          filePath: input.filePath,
          language: "typescript",
          snippet: dedentAndNormalize(raw),
          loc: node.loc,
        });
        return false;
      }

      // 2. resource({ ... }) calls
      if (isResourceObjectCall(node) && node.loc) {
        const raw = sliceNodeSource(input.source, node);
        if (!raw) return;
        results.push({
          ruleId: RULE_ID,
          filePath: input.filePath,
          language: "typescript",
          snippet: dedentAndNormalize(raw),
          loc: node.loc,
        });
        return false;
      }

      // 3. Class methods with manual async-coordination triggers (excluding nested effect/resource)
      if (node.type === "MethodDefinition" && node.loc && isFunctionNode(node.value) && !isEmptyBody(node.value)) {
        const name = getMemberName(node);
        const sig = scanSignals(node.value, true);
        if (shouldExtractMethod(sig, name)) {
          const raw = sliceNodeSource(input.source, node);
          if (raw) {
            results.push({
              ruleId: RULE_ID,
              filePath: input.filePath,
              language: "typescript",
              snippet: dedentAndNormalize(raw),
              loc: node.loc,
            });
          }
        }
        // Still descend into method body so nested effect()/resource() inside constructor/ngOnInit get extracted!
        return;
      }

      // 4. Arrow-function class fields (e.g. onSearch = (q: string) => { ... })
      if (node.type === "PropertyDefinition" && node.loc && isFunctionNode(node.value) && !isEmptyBody(node.value)) {
        const name = getMemberName(node);
        const sig = scanSignals(node.value, true);
        if (shouldExtractMethod(sig, name)) {
          const raw = sliceNodeSource(input.source, node);
          if (raw) {
            results.push({
              ruleId: RULE_ID,
              filePath: input.filePath,
              language: "typescript",
              snippet: dedentAndNormalize(raw),
              loc: node.loc,
            });
          }
        }
        return;
      }
    });

    return results;
  },
};
