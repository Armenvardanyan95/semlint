import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { BundledRule, RulePack } from "@semlintjs/core";

const DEFAULT_PACK_NAMES = ["@semlintjs/ngrx", "@semlintjs/rxjs", "@semlintjs/angular"];
const NON_PACK_SCOPED = new Set(["@semlintjs/core", "@semlintjs/cli"]);

function discoverPackNamesFromPackageJson(cwd: string): string[] {
  const pkgPath = path.join(cwd, "package.json");
  if (!fs.existsSync(pkgPath)) return [];
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    return names.filter((n) => n.startsWith("@semlintjs/") && !NON_PACK_SCOPED.has(n));
  } catch {
    return [];
  }
}

function isRulePack(value: unknown): value is RulePack {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as RulePack).namespace === "string" &&
    Array.isArray((value as RulePack).rules)
  );
}

function resolvePackageEntryFromDir(pkgName: string, startDir: string): string | null {
  let dir = path.resolve(startDir);
  while (true) {
    const pkgDir = path.join(dir, "node_modules", ...pkgName.split("/"));
    const pkgJsonPath = path.join(pkgDir, "package.json");
    if (fs.existsSync(pkgJsonPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as {
          main?: string;
          exports?: unknown;
        };
        let entry: string | undefined;
        if (pkg.exports && typeof pkg.exports === "object") {
          const rootExport = (pkg.exports as Record<string, unknown>)["."] ?? pkg.exports;
          if (typeof rootExport === "string") {
            entry = rootExport;
          } else if (rootExport && typeof rootExport === "object") {
            const cond = rootExport as Record<string, unknown>;
            if (typeof cond.import === "string") entry = cond.import;
            else if (typeof cond.default === "string") entry = cond.default;
          }
        }
        entry = entry ?? pkg.main ?? "index.js";
        const resolved = path.resolve(pkgDir, entry);
        if (fs.existsSync(resolved)) return resolved;
      } catch {
        // continue walking
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

async function tryImportPack(pkgName: string, cwd: string): Promise<RulePack | null> {
  // 1. Resolve from user's cwd node_modules (supports ESM-only packages cleanly)
  const fromCwd = resolvePackageEntryFromDir(pkgName, cwd);
  const candidates: string[] = [];
  if (fromCwd) candidates.push(pathToFileURL(fromCwd).href);

  // 2. Fall back to native ESM resolution relative to @semlintjs/cli
  candidates.push(pkgName);

  for (const specifier of candidates) {
    try {
      const mod = (await import(specifier)) as Record<string, unknown>;
      const candidate = mod.default ?? Object.values(mod).find(isRulePack);
      if (isRulePack(candidate)) {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

export async function loadRulePacks(options: {
  cwd: string;
  explicitPacks?: readonly string[];
  ruleFilter?: readonly string[];
}): Promise<BundledRule[]> {
  const packNames = new Set<string>(
    options.explicitPacks && options.explicitPacks.length > 0
      ? options.explicitPacks
      : [...discoverPackNamesFromPackageJson(options.cwd), ...DEFAULT_PACK_NAMES],
  );

  const loadedRules = new Map<string, BundledRule>();
  for (const pkgName of packNames) {
    const pack = await tryImportPack(pkgName, options.cwd);
    if (!pack) {
      if (options.explicitPacks && options.explicitPacks.includes(pkgName)) {
        throw new Error(`Failed to load rule pack "${pkgName}". Is it installed?`);
      }
      continue;
    }
    for (const rule of pack.rules) {
      loadedRules.set(rule.metadata.id, rule);
    }
  }

  let rules = [...loadedRules.values()];
  if (options.ruleFilter && options.ruleFilter.length > 0) {
    const allowed = new Set(options.ruleFilter);
    rules = rules.filter((r) => allowed.has(r.metadata.id));
  }

  return rules.sort((a, b) => a.metadata.id.localeCompare(b.metadata.id));
}
