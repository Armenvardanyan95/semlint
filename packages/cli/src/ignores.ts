export interface AstComment {
  value: string;
  loc?: {
    start: { line: number; column: number };
    end: { line: number; column: number };
  };
}

export interface IgnoreRuleMap {
  /** Rules disabled for a specific 1-based line (null = all rules disabled). */
  lineDisables: Map<number, Set<string> | null>;
  /** Active disable ranges: [startLine, endLine (inclusive, Infinity if unclosed), ruleSet | null]. */
  blockDisables: Array<{ startLine: number; endLine: number; rules: Set<string> | null }>;
}

const DIRECTIVE_RE =
  /^\s*semlint-(disable-next-line|disable-line|disable|enable)(?:\s+([^\n]*?))?\s*$/;

function parseRuleList(raw?: string): Set<string> | null {
  if (!raw) return null;
  // Strip trailing "-- reason" comment if present
  const withoutReason = raw.split(/\s+--\s+/)[0]?.trim() ?? "";
  if (withoutReason.length === 0) return null;
  const ids = withoutReason
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return ids.length > 0 ? new Set(ids) : null;
}

function addLineDisable(map: Map<number, Set<string> | null>, line: number, rules: Set<string> | null): void {
  const existing = map.get(line);
  if (existing === null) return; // already all rules disabled
  if (rules === null) {
    map.set(line, null);
    return;
  }
  const merged = new Set<string>(existing ?? []);
  for (const r of rules) merged.add(r);
  map.set(line, merged);
}

/**
 * Parses `semlint-disable*` / `semlint-enable` directives from TS or HTML AST comments.
 * Applies `lineOffset` (0-based delta) so inline template comments map to `.ts` line numbers.
 */
export function buildIgnoreMap(comments: readonly AstComment[] | undefined, lineOffset = 0): IgnoreRuleMap {
  const lineDisables = new Map<number, Set<string> | null>();
  const blockDisables: Array<{ startLine: number; endLine: number; rules: Set<string> | null }> = [];

  if (!comments || comments.length === 0) {
    return { lineDisables, blockDisables };
  }

  const sorted = [...comments]
    .filter((c) => c.loc?.start && c.loc?.end)
    .sort((a, b) => a.loc!.start.line - b.loc!.start.line);

  // Track open disable directives so `semlint-enable` can close them cleanly.
  const openBlocks: Array<{ startLine: number; rules: Set<string> | null }> = [];

  for (const comment of sorted) {
    const text = comment.value.trim();
    const match = DIRECTIVE_RE.exec(text);
    if (!match) continue;

    const kind = match[1];
    const rules = parseRuleList(match[2]);
    const startLine = comment.loc!.start.line + lineOffset;
    const endLine = comment.loc!.end.line + lineOffset;

    if (kind === "disable-next-line") {
      addLineDisable(lineDisables, endLine + 1, rules);
    } else if (kind === "disable-line") {
      addLineDisable(lineDisables, startLine, rules);
    } else if (kind === "disable") {
      openBlocks.push({ startLine, rules });
    } else if (kind === "enable") {
      if (rules === null) {
        // Close all currently open blocks at this line
        while (openBlocks.length > 0) {
          const open = openBlocks.pop()!;
          blockDisables.push({ startLine: open.startLine, endLine: startLine, rules: open.rules });
        }
      } else {
        // Close matching rules from open blocks
        for (let i = openBlocks.length - 1; i >= 0; i--) {
          const open = openBlocks[i]!;
          if (open.rules === null) {
            // Re-enabling a specific rule while all rules were disabled is uncommon; close matching slice
            blockDisables.push({ startLine: open.startLine, endLine: startLine, rules });
          } else {
            const remaining = new Set<string>();
            let closedAny = false;
            for (const r of open.rules) {
              if (rules.has(r)) {
                closedAny = true;
              } else {
                remaining.add(r);
              }
            }
            if (closedAny) {
              blockDisables.push({ startLine: open.startLine, endLine: startLine, rules });
              if (remaining.size === 0) {
                openBlocks.splice(i, 1);
              } else {
                open.rules = remaining;
              }
            }
          }
        }
      }
    }
  }

  for (const open of openBlocks) {
    blockDisables.push({ startLine: open.startLine, endLine: Number.POSITIVE_INFINITY, rules: open.rules });
  }

  return { lineDisables, blockDisables };
}

export function isIgnoredAtLine(map: IgnoreRuleMap, line: number, ruleId: string): boolean {
  const lineEntry = map.lineDisables.get(line);
  if (lineEntry === null) return true;
  if (lineEntry?.has(ruleId)) return true;

  for (const block of map.blockDisables) {
    if (line >= block.startLine && line <= block.endLine) {
      if (block.rules === null || block.rules.has(ruleId)) {
        return true;
      }
    }
  }

  return false;
}
