import fs from "node:fs";
import path from "node:path";

const DEFAULT_IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  "coverage",
  ".angular",
  ".nx",
  ".cache",
  ".turbo",
  ".next",
]);

export function isSupportedSourceFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".d.ts") || lower.endsWith(".d.mts") || lower.endsWith(".d.cts")) {
    return false;
  }
  return (
    lower.endsWith(".ts") ||
    lower.endsWith(".tsx") ||
    lower.endsWith(".mts") ||
    lower.endsWith(".cts") ||
    lower.endsWith(".html")
  );
}

function walkPath(target: string, acc: Set<string>): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch {
    return;
  }

  if (stat.isFile()) {
    if (isSupportedSourceFile(target)) {
      acc.add(path.resolve(target));
    }
    return;
  }

  if (stat.isDirectory()) {
    const entries = fs.readdirSync(target, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (DEFAULT_IGNORED_DIRS.has(entry.name)) continue;
        walkPath(path.join(target, entry.name), acc);
      } else if (entry.isFile()) {
        const full = path.join(target, entry.name);
        if (isSupportedSourceFile(full)) {
          acc.add(path.resolve(full));
        }
      }
    }
  }
}

export function discoverTargetFiles(inputPaths: readonly string[], cwd: string): string[] {
  const roots = inputPaths.length > 0 ? inputPaths : ["."];
  const acc = new Set<string>();
  for (const p of roots) {
    walkPath(path.resolve(cwd, p), acc);
  }
  return [...acc].sort();
}
