import { execFileSync } from "node:child_process";
import path from "node:path";
import type { SourceRange } from "@semlintjs/core";

export interface LineHunk {
  startLine: number;
  endLine: number;
}

const HUNK_HEADER_RE = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/**
 * Parses unified-0 `git diff` output into per-file changed line ranges (1-based inclusive).
 */
export function parseUnifiedDiffHunks(diffText: string, repoRoot: string): Map<string, LineHunk[]> {
  const result = new Map<string, LineHunk[]>();
  let currentFile: string | null = null;

  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith("+++ b/")) {
      const rel = line.slice("+++ b/".length).trim();
      currentFile = path.resolve(repoRoot, rel);
      if (!result.has(currentFile)) {
        result.set(currentFile, []);
      }
      continue;
    }

    if (line.startsWith("+++ /dev/null")) {
      currentFile = null;
      continue;
    }

    if (currentFile && line.startsWith("@@ ")) {
      const match = HUNK_HEADER_RE.exec(line);
      if (!match) continue;
      const startLine = Number(match[1]);
      const count = match[2] === undefined ? 1 : Number(match[2]);
      if (count <= 0) continue; // pure deletion hunk
      result.get(currentFile)!.push({
        startLine,
        endLine: startLine + count - 1,
      });
    }
  }

  return result;
}

export function getGitRepoRoot(cwd: string): string {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/**
 * Computes changed files and 1-based line hunks relative to `baseRef` (defaults to `HEAD`).
 */
export function getGitDiffHunks(cwd: string, baseRef = "HEAD"): Map<string, LineHunk[]> {
  const repoRoot = getGitRepoRoot(cwd);
  const diffText = execFileSync(
    "git",
    ["diff", "--unified=0", "--no-color", "--diff-filter=ACMR", baseRef],
    {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  return parseUnifiedDiffHunks(diffText, repoRoot);
}

/**
 * Returns true if the extracted snippet's source line range overlaps any modified diff hunk.
 */
export function overlapsDiffHunks(loc: SourceRange, hunks: readonly LineHunk[]): boolean {
  for (const hunk of hunks) {
    if (loc.start.line <= hunk.endLine && loc.end.line >= hunk.startLine) {
      return true;
    }
  }
  return false;
}
