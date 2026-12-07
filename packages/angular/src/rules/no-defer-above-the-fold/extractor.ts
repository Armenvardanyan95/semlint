import type { ExtractedSnippet, ExtractorInput, RuleExtractor, SourceRange } from "@semlintjs/core";

const RULE_ID = "angular/no-defer-above-the-fold";
const MAX_ELEMENTS = 12;
const MAX_ELEMENTS_CHARS = 360;

// Common utility-class prefixes (Tailwind/Bootstrap layout atoms) filtered out when semantic classes exist
const UTILITY_CLASS_RE =
  /^(?:(?:sm|md|lg|xl|2xl|hover|focus|dark):)?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|w|h|min-w|max-w|min-h|max-h|gap|space-x|space-y|text|font|bg|border|rounded|shadow|flex|inline-flex|grid|block|inline-block|hidden|items|justify|self|col|row|z|top|bottom|left|right|inset|overflow|opacity|transition|duration|cursor|select|relative|absolute|fixed|sticky|container|mx-auto)(?:-.+)?$/;

interface TemplateAstNode {
  type?: string;
  name?: string;
  value?: string;
  loc?: SourceRange;
  attributes?: Array<{ name: string; value?: string }>;
  inputs?: Array<{ name: string }>;
  children?: TemplateAstNode[];
  templateNodes?: TemplateAstNode[];
  branches?: TemplateAstNode[];
  cases?: TemplateAstNode[];
  empty?: TemplateAstNode | null;
  placeholder?: TemplateAstNode | null;
  loading?: TemplateAstNode | null;
  error?: TemplateAstNode | null;
  definedTriggers?: string[];
  definedPrefetchTriggers?: string[];
  [key: string]: unknown;
}

function isNonEmptyNode(node: TemplateAstNode): boolean {
  if (node.type === "Text" || node.type === "Text$1") {
    return typeof node.value === "string" && node.value.trim().length > 0;
  }
  return true;
}

function lineColToOffset(source: string, line: number, column: number): number {
  const lines = source.split("\n");
  let offset = 0;
  const maxLine = Math.min(line - 1, lines.length);
  for (let i = 0; i < maxLine; i++) {
    offset += lines[i]!.length + 1;
  }
  return offset + column;
}

/**
 * Extracts the exact trigger header from `@defer (...) {` in source text.
 * Falls back to AST `definedTriggers` when needed.
 */
export function extractDeferTrigger(source: string, node: TemplateAstNode): string {
  if (node.loc?.start) {
    const startOffset = lineColToOffset(source, node.loc.start.line, node.loc.start.column);
    const slice = source.slice(startOffset, startOffset + 400);
    const deferMatch = /^@defer\b/.exec(slice);
    if (deferMatch) {
      let i = deferMatch[0].length;
      while (i < slice.length && /\s/.test(slice[i]!)) i++;
      if (slice[i] === "(") {
        let depth = 0;
        const startParen = i + 1;
        for (; i < slice.length; i++) {
          const ch = slice[i];
          if (ch === "(") depth++;
          else if (ch === ")") {
            depth--;
            if (depth === 0) {
              const raw = slice.slice(startParen, i).replace(/\s+/g, " ").trim();
              if (raw.length > 0) return raw;
              break;
            }
          }
        }
      } else if (slice[i] === "{") {
        return "default (on idle)";
      }
    }
  }

  const parts: string[] = [];
  if (Array.isArray(node.definedTriggers) && node.definedTriggers.length > 0) {
    parts.push(...node.definedTriggers);
  }
  if (Array.isArray(node.definedPrefetchTriggers) && node.definedPrefetchTriggers.length > 0) {
    parts.push(...node.definedPrefetchTriggers.map((t) => `prefetch ${t}`));
  }
  return parts.length > 0 ? parts.join("; ") : "default (on idle)";
}

function pickSemanticClasses(rawClass: string): string[] {
  const tokens = rawClass
    .split(/\s+/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
  const semantic = tokens.filter((c) => !UTILITY_CLASS_RE.test(c));
  return (semantic.length > 0 ? semantic : tokens).slice(0, 3);
}

function formatAncestorTag(node: TemplateAstNode): string | null {
  if (!node.name) return null;
  const attrs = Array.isArray(node.attributes) ? node.attributes : [];
  const idAttr = attrs.find((a) => a.name === "id")?.value?.trim();
  const classAttr = attrs.find((a) => a.name === "class")?.value?.trim();
  let label = node.name;
  if (idAttr) label += `#${idAttr}`;
  if (classAttr) {
    const classes = pickSemanticClasses(classAttr);
    if (classes.length > 0) label += `.${classes.join(".")}`;
  }
  return label;
}

function formatElementTag(node: TemplateAstNode): string {
  const tag = node.name ?? "unknown";
  const attrs = Array.isArray(node.attributes) ? node.attributes : [];
  const inputs = Array.isArray(node.inputs) ? node.inputs : [];
  const hints: string[] = [];

  for (const attr of attrs) {
    const name = attr.name;
    const val = attr.value?.trim() ?? "";
    if (name === "id" && val) {
      hints.push(`id="${val}"`);
    } else if (name === "role" && val) {
      hints.push(`role="${val}"`);
    } else if (name === "aria-label" && val) {
      hints.push(`aria-label="${val}"`);
    } else if (name === "priority") {
      hints.push("priority");
    } else if (name === "ngSrc") {
      hints.push("ngSrc");
    } else if (name === "class" && val) {
      const classes = pickSemanticClasses(val);
      if (classes.length > 0) {
        hints.push(`class="${classes.join(" ")}"`);
      }
    }
  }

  for (const inp of inputs) {
    if (inp.name === "priority" && !hints.includes("priority")) {
      hints.push("priority");
    } else if (inp.name === "ngSrc" && !hints.includes("ngSrc")) {
      hints.push("ngSrc");
    }
  }

  return hints.length > 0 ? `<${tag} ${hints.join(" ")}>` : `<${tag}>`;
}

function collectInnerElements(nodes: TemplateAstNode[] | undefined, depth = 0, acc: string[] = []): string[] {
  if (!nodes || depth > 3 || acc.length >= MAX_ELEMENTS) return acc;

  for (const node of nodes) {
    if (acc.length >= MAX_ELEMENTS) break;
    if (!node || typeof node !== "object") continue;

    if (node.name && (node.type === "Element" || node.type === "Element$1")) {
      acc.push(formatElementTag(node));
      collectInnerElements(node.children, depth + 1, acc);
    } else {
      if (Array.isArray(node.children)) {
        collectInnerElements(node.children, depth, acc);
      }
      if (Array.isArray(node.branches)) {
        for (const b of node.branches) collectInnerElements(b.children, depth, acc);
      }
      if (Array.isArray(node.cases)) {
        for (const c of node.cases) collectInnerElements(c.children, depth, acc);
      }
      if (node.empty && Array.isArray(node.empty.children)) {
        collectInnerElements(node.empty.children, depth, acc);
      }
    }
  }
  return acc;
}

function inferPosition(ancestorNames: string[], topIndex: number, topCount: number): "top" | "middle" | "bottom" {
  const lowerAncestors = ancestorNames.map((a) => a.toLowerCase());
  if (lowerAncestors.some((a) => a === "header" || a === "nav")) return "top";
  if (lowerAncestors.some((a) => a === "footer")) return "bottom";
  if (topCount <= 2 || topIndex <= 1) return "top";
  if (topIndex === topCount - 1) return "bottom";
  return "middle";
}

export const noDeferAboveTheFoldExtractor: RuleExtractor = {
  id: RULE_ID,
  languages: ["angular-template"],

  extract(input: ExtractorInput): ExtractedSnippet[] {
    if (input.language !== "angular-template") return [];
    const root = input.ast as TemplateAstNode | null;
    if (!root || !Array.isArray(root.templateNodes)) return [];

    const meaningfulRoots = root.templateNodes.filter(isNonEmptyNode);
    const topCount = meaningfulRoots.length;
    const results: ExtractedSnippet[] = [];

    function walk(
      nodes: TemplateAstNode[] | undefined,
      ancestorLabels: string[],
      ancestorNames: string[],
      topIndex: number,
    ): void {
      if (!Array.isArray(nodes)) return;

      for (const node of nodes) {
        if (!node || typeof node !== "object") continue;

        if (node.type === "DeferredBlock" && node.loc) {
          const trigger = extractDeferTrigger(input.source, node);
          const innerElements = collectInnerElements(node.children);
          if (innerElements.length > 0) {
            let elementsText = innerElements.join(", ");
            if (elementsText.length > MAX_ELEMENTS_CHARS) {
              elementsText = `${elementsText.slice(0, MAX_ELEMENTS_CHARS - 3).trimEnd()}...`;
            }
            const ancestorsText =
              ancestorLabels.length > 0 ? ancestorLabels.slice(-3).join(" > ") : "(root)";
            const position = inferPosition(ancestorNames, topIndex, topCount);
            const hasPlaceholder = node.placeholder ? "yes" : "no";

            const snippet = [
              `trigger: ${trigger}`,
              `ancestors: ${ancestorsText}`,
              `position: ${position}`,
              `placeholder: ${hasPlaceholder}`,
              `elements: ${elementsText}`,
            ].join("\n");

            results.push({
              ruleId: RULE_ID,
              filePath: input.filePath,
              snippet,
              loc: node.loc,
              language: "angular-template",
              meta: {
                trigger,
                position,
                hasPlaceholder: Boolean(node.placeholder),
              },
            });
          }

          walk(node.children, ancestorLabels, ancestorNames, topIndex);
          continue;
        }

        if (node.name && (node.type === "Element" || node.type === "Element$1")) {
          const label = formatAncestorTag(node);
          const nextLabels = label ? [...ancestorLabels, label] : ancestorLabels;
          const nextNames = [...ancestorNames, node.name];
          walk(node.children, nextLabels, nextNames, topIndex);
          continue;
        }

        if (Array.isArray(node.children)) {
          walk(node.children, ancestorLabels, ancestorNames, topIndex);
        }
        if (Array.isArray(node.branches)) {
          for (const b of node.branches) walk(b.children, ancestorLabels, ancestorNames, topIndex);
        }
        if (Array.isArray(node.cases)) {
          for (const c of node.cases) walk(c.children, ancestorLabels, ancestorNames, topIndex);
        }
        if (node.empty && Array.isArray(node.empty.children)) {
          walk(node.empty.children, ancestorLabels, ancestorNames, topIndex);
        }
      }
    }

    meaningfulRoots.forEach((rootNode, idx) => {
      walk([rootNode], [], [], idx);
    });

    return results;
  },
};

export default noDeferAboveTheFoldExtractor;
