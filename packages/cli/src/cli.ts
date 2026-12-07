#!/usr/bin/env node
import {
  CLI_VERSION,
  formatHelp,
  getDefaultCacheDir,
  resolveBaseModel,
  resolveLlamaServerBinary,
  runLint,
  type OutputFormat,
} from "./index.js";

interface ParsedArgs {
  command: "lint" | "setup" | "help" | "version";
  paths: string[];
  diffRef: string | null;
  format: OutputFormat;
  threshold?: number;
  maxWarnings?: number;
  modelPath?: string;
  llamaServerPath?: string;
  cacheDir?: string;
  acceptGemmaTerms: boolean;
  noCache: boolean;
  rules: string[];
  packs: string[];
  adapters: Map<string, string>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = {
    command: "lint",
    paths: [],
    diffRef: null,
    format: "stylish",
    acceptGemmaTerms: false,
    noCache: false,
    rules: [],
    packs: [],
    adapters: new Map(),
  };

  let i = 0;
  if (argv[0] === "setup") {
    out.command = "setup";
    i = 1;
  }

  for (; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "-h" || arg === "--help") {
      out.command = "help";
      return out;
    }
    if (arg === "-v" || arg === "--version") {
      out.command = "version";
      return out;
    }
    if (arg === "--accept-gemma-terms") {
      out.acceptGemmaTerms = true;
    } else if (arg === "--no-cache") {
      out.noCache = true;
    } else if (arg === "--diff") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        out.diffRef = next;
        i++;
      } else {
        out.diffRef = "HEAD";
      }
    } else if (arg === "--format") {
      const val = argv[++i];
      if (val !== "stylish" && val !== "json" && val !== "sarif") {
        throw new Error(`Invalid --format "${val}". Expected stylish, json, or sarif.`);
      }
      out.format = val;
    } else if (arg === "--threshold") {
      const val = Number(argv[++i]);
      if (!Number.isFinite(val) || val <= 0 || val >= 1) {
        throw new Error(`Invalid --threshold "${val}". Expected number strictly between 0 and 1.`);
      }
      out.threshold = val;
    } else if (arg === "--max-warnings") {
      const val = Number(argv[++i]);
      if (!Number.isInteger(val) || val < 0) {
        throw new Error(`Invalid --max-warnings "${val}". Expected non-negative integer.`);
      }
      out.maxWarnings = val;
    } else if (arg === "--model-path") {
      out.modelPath = argv[++i];
    } else if (arg === "--llama-server-path") {
      out.llamaServerPath = argv[++i];
    } else if (arg === "--cache-dir") {
      out.cacheDir = argv[++i];
    } else if (arg === "--rule") {
      const raw = argv[++i] ?? "";
      for (const r of raw.split(",").map((s) => s.trim()).filter(Boolean)) {
        out.rules.push(r);
      }
    } else if (arg === "--pack") {
      const val = argv[++i];
      if (val) out.packs.push(val);
    } else if (arg === "--adapter") {
      const raw = argv[++i] ?? "";
      const eq = raw.indexOf("=");
      if (eq === -1) {
        throw new Error(`Invalid --adapter "${raw}". Expected <ruleId>=<path>.`);
      }
      out.adapters.set(raw.slice(0, eq).trim(), raw.slice(eq + 1).trim());
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      out.paths.push(arg);
    }
  }

  return out;
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));

  if (parsed.command === "help") {
    console.log(formatHelp());
    return;
  }
  if (parsed.command === "version") {
    console.log(CLI_VERSION);
    return;
  }

  const cacheDir = parsed.cacheDir ?? getDefaultCacheDir();

  if (parsed.command === "setup") {
    const model = await resolveBaseModel({
      cacheDir,
      modelPathOverride: parsed.modelPath,
      acceptGemmaTerms: parsed.acceptGemmaTerms,
    });
    const serverBin = await resolveLlamaServerBinary({
      cacheDir,
      overridePath: parsed.llamaServerPath,
    });
    console.log(`SemLint setup complete:`);
    console.log(`  Base model:   ${model.path} (SHA256 ${model.sha256.slice(0, 12)}...)`);
    console.log(`  llama-server: ${serverBin}`);
    return;
  }

  const res = await runLint({
    cwd: process.cwd(),
    paths: parsed.paths,
    diffRef: parsed.diffRef,
    format: parsed.format,
    thresholdOverride: parsed.threshold,
    maxWarnings: parsed.maxWarnings,
    modelPathOverride: parsed.modelPath,
    llamaServerPathOverride: parsed.llamaServerPath,
    cacheDir,
    acceptGemmaTerms: parsed.acceptGemmaTerms,
    noCache: parsed.noCache,
    packs: parsed.packs,
    rulesFilter: parsed.rules,
    adapterOverrides: parsed.adapters,
    cliVersion: CLI_VERSION,
  });

  console.log(res.formatted);
  process.exit(res.exitCode);
}

main().catch((err) => {
  console.error(`[semlint] Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
