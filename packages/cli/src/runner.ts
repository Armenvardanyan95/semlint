import fs from "node:fs";
import path from "node:path";
import {
  BASE_MODEL_CONFIG,
  computeCalibratedFailProb,
  type BundledRule,
  type ExtractedSnippet,
} from "@semlintjs/core";
import {
  getDefaultCacheDir,
  resolveBaseModel,
  resolveRuleAdapter,
  sha256File,
  SnippetCache,
} from "./cache.js";
import { discoverTargetFiles, isSupportedSourceFile } from "./files.js";
import { formatOutput, type LintWarning, type OutputFormat, type RunStats } from "./formatters.js";
import { getGitDiffHunks, overlapsDiffHunks, type LineHunk } from "./git-diff.js";
import {
  LlamaServerEngine,
  resolveLlamaServerBinary,
  type InferenceEngine,
  type LoadedAdapterSpec,
} from "./llama-server.js";
import { loadRulePacks } from "./packs.js";
import { extractSnippetsFromFile } from "./parser.js";

export interface LintRunOptions {
  cwd: string;
  paths: readonly string[];
  diffRef?: string | null;
  format: OutputFormat;
  thresholdOverride?: number;
  maxWarnings?: number;
  modelPathOverride?: string;
  llamaServerPathOverride?: string;
  acceptGemmaTerms?: boolean;
  noCache?: boolean;
  cacheDir?: string;
  packs?: readonly string[];
  rulesFilter?: readonly string[];
  adapterOverrides?: ReadonlyMap<string, string>;
  cliVersion?: string;
  /** Optional dependency injection for tests or custom rule lists. */
  injectedRules?: readonly BundledRule[];
  injectedEngine?: InferenceEngine;
  log?: (msg: string) => void;
}

export interface LintRunResult {
  warnings: LintWarning[];
  stats: RunStats;
  formatted: string;
  exitCode: number;
}

export async function runLint(options: LintRunOptions): Promise<LintRunResult> {
  const t0 = Date.now();
  const cacheDir = options.cacheDir ?? getDefaultCacheDir();
  const cliVersion = options.cliVersion ?? "0.1.0";
  const log = options.log ?? ((m: string) => process.stderr.write(`${m}\n`));

  const rules = options.injectedRules
    ? [...options.injectedRules]
    : await loadRulePacks({
        cwd: options.cwd,
        explicitPacks: options.packs,
        ruleFilter: options.rulesFilter,
      });

  if (rules.length === 0) {
    throw new Error(
      "No SemLint rules loaded. Install a rule pack such as @semlintjs/ngrx, @semlintjs/rxjs, or @semlintjs/angular.",
    );
  }

  const ruleById = new Map<string, BundledRule>();
  for (const r of rules) ruleById.set(r.metadata.id, r);

  // 1. Discover files (either from git diff hunks or filesystem walk)
  let targetFiles: string[];
  let diffHunks: Map<string, LineHunk[]> | null = null;

  if (options.diffRef !== undefined && options.diffRef !== null) {
    diffHunks = getGitDiffHunks(options.cwd, options.diffRef);
    const scopeRoots =
      options.paths.length > 0 ? options.paths.map((p) => path.resolve(options.cwd, p)) : null;

    targetFiles = [...diffHunks.keys()]
      .filter((f) => isSupportedSourceFile(f) && fs.existsSync(f))
      .filter((f) => {
        if (!scopeRoots) return true;
        return scopeRoots.some((root) => f === root || f.startsWith(`${root}${path.sep}`));
      })
      .sort();
  } else {
    targetFiles = discoverTargetFiles(options.paths, options.cwd);
  }

  // 2. Deterministic AST extraction pass (with inline ignores + diff hunk overlap)
  const extracted: ExtractedSnippet[] = [];
  for (const filePath of targetFiles) {
    let source: string;
    try {
      source = fs.readFileSync(filePath, "utf8");
    } catch {
      continue;
    }

    let fileSnippets: ExtractedSnippet[];
    try {
      fileSnippets = extractSnippetsFromFile(filePath, source, rules);
    } catch {
      continue;
    }

    if (diffHunks) {
      const hunks = diffHunks.get(filePath) ?? [];
      fileSnippets = fileSnippets.filter((s) => overlapsDiffHunks(s.loc, hunks));
    }

    extracted.push(...fileSnippets);
  }

  // 3. Determine base model SHA & per-rule adapter SHAs for content-addressed caching
  const baseModelSha = options.modelPathOverride
    ? await sha256File(path.resolve(options.modelPathOverride))
    : BASE_MODEL_CONFIG.sha256;

  const adapterShaByRule = new Map<string, string>();
  const neededRuleIds = new Set(extracted.map((s) => s.ruleId));

  for (const ruleId of neededRuleIds) {
    const rule = ruleById.get(ruleId)!;
    const localOverride = options.adapterOverrides?.get(ruleId);
    if (localOverride) {
      adapterShaByRule.set(ruleId, await sha256File(path.resolve(localOverride)));
    } else if (rule.metadata.adapter.sha256) {
      adapterShaByRule.set(ruleId, rule.metadata.adapter.sha256);
    } else {
      adapterShaByRule.set(ruleId, "untrained");
    }
  }

  // 4. Content-addressed snippet cache lookup (raw logit delta)
  const snippetCache = options.noCache ? null : new SnippetCache(cacheDir);
  const scoredDeltas = new Map<ExtractedSnippet, number>();
  const uncachedByRule = new Map<string, Array<{ snippet: ExtractedSnippet; cacheKey: string }>>();
  let cacheHits = 0;

  for (const item of extracted) {
    const rule = ruleById.get(item.ruleId)!;
    const loraSha = adapterShaByRule.get(item.ruleId) ?? "unknown";
    const key = SnippetCache.makeKey(baseModelSha, loraSha, rule.metadata.promptTemplate, item.snippet);
    const cachedDelta = snippetCache?.get(key);
    if (cachedDelta !== undefined) {
      scoredDeltas.set(item, cachedDelta);
      cacheHits++;
    } else {
      const list = uncachedByRule.get(item.ruleId) ?? [];
      list.push({ snippet: item, cacheKey: key });
      uncachedByRule.set(item.ruleId, list);
    }
  }

  // 5. Run CPU inference ONLY if there are uncached snippets, grouped by rule for KV prefix reuse
  let inferencesRun = 0;
  if (uncachedByRule.size > 0) {
    const rulesToRun = [...uncachedByRule.keys()].sort();
    let engine: InferenceEngine;
    let baseModelPath: string;
    const adapterSpecs: LoadedAdapterSpec[] = [];

    if (options.injectedEngine) {
      engine = options.injectedEngine;
      baseModelPath = options.modelPathOverride ?? "injected-base-model";
      for (const ruleId of rulesToRun) {
        adapterSpecs.push({ ruleId, path: options.adapterOverrides?.get(ruleId) ?? `${ruleId}.gguf` });
      }
    } else {
      const baseModel = await resolveBaseModel({
        cacheDir,
        modelPathOverride: options.modelPathOverride,
        acceptGemmaTerms: options.acceptGemmaTerms,
        log,
      });
      baseModelPath = baseModel.path;

      for (const ruleId of rulesToRun) {
        const rule = ruleById.get(ruleId)!;
        const resolvedAdapter = await resolveRuleAdapter(rule.metadata, {
          cacheDir,
          localOverrides: options.adapterOverrides,
          acceptGemmaTerms: options.acceptGemmaTerms,
          log,
        });
        adapterSpecs.push({ ruleId, path: resolvedAdapter.path });
      }

      const serverBin = await resolveLlamaServerBinary({
        cacheDir,
        overridePath: options.llamaServerPathOverride,
        log,
      });
      engine = new LlamaServerEngine(serverBin);
    }

    await engine.start(baseModelPath, adapterSpecs);
    try {
      for (const ruleId of rulesToRun) {
        const rule = ruleById.get(ruleId)!;
        const batch = uncachedByRule.get(ruleId)!;
        for (const { snippet, cacheKey } of batch) {
          const delta = await engine.scoreSnippet(ruleId, rule.metadata.promptTemplate, snippet.snippet);
          scoredDeltas.set(snippet, delta);
          snippetCache?.set(cacheKey, delta);
          inferencesRun++;
        }
      }
    } finally {
      await engine.stop();
    }

    snippetCache?.save();
  }

  // 6. Apply per-rule temperature calibration & threshold
  const warnings: LintWarning[] = [];
  for (const item of extracted) {
    const rule = ruleById.get(item.ruleId)!;
    const delta = scoredDeltas.get(item);
    if (delta === undefined) continue;
    const confidence = computeCalibratedFailProb(delta, rule.metadata.temperature);
    const threshold = options.thresholdOverride ?? rule.metadata.defaultThreshold;
    if (confidence >= threshold) {
      warnings.push({
        ruleId: item.ruleId,
        filePath: item.filePath,
        loc: item.loc,
        message: rule.metadata.message,
        confidence,
        delta,
        threshold,
        snippet: item.snippet,
      });
    }
  }

  const stats: RunStats = {
    filesScanned: targetFiles.length,
    snippetsExtracted: extracted.length,
    cacheHits,
    inferencesRun,
    warnings: warnings.length,
    elapsedMs: Date.now() - t0,
  };

  const formatted = formatOutput(options.format, {
    cwd: options.cwd,
    cliVersion,
    warnings,
    rules: rules.map((r) => r.metadata),
    stats,
  });

  const exitCode =
    options.maxWarnings !== undefined && warnings.length > options.maxWarnings ? 1 : 0;

  return { warnings, stats, formatted, exitCode };
}
