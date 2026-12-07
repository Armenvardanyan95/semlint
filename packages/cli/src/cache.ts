import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { BASE_MODEL_CONFIG, type RuleMetadata } from "@semlintjs/core";
import { ensureGemmaTermsAccepted } from "./terms.js";

export function getDefaultCacheDir(): string {
  if (process.env.SEMLINT_CACHE_DIR) {
    return path.resolve(process.env.SEMLINT_CACHE_DIR);
  }
  const xdg = process.env.XDG_CACHE_HOME;
  if (xdg) {
    return path.join(xdg, "semlint");
  }
  return path.join(os.homedir(), ".cache", "semlint");
}

export function sha256String(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

export async function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

export async function ensureVerifiedDownload(
  url: string,
  destPath: string,
  expectedSha256: string,
  label: string,
  log: (msg: string) => void = (m) => process.stderr.write(`${m}\n`),
): Promise<string> {
  if (fs.existsSync(destPath)) {
    const actual = await sha256File(destPath);
    if (actual === expectedSha256) {
      return destPath;
    }
    log(`[semlint] Cached ${label} failed SHA256 verification; re-downloading...`);
  }

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}`;
  log(`[semlint] Downloading ${label} from ${url} ...`);

  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok || !response.body) {
    throw new Error(`Failed to download ${label} (HTTP ${response.status}): ${url}`);
  }

  const hash = crypto.createHash("sha256");
  const writeStream = fs.createWriteStream(tmpPath);
  const nodeStream = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);

  try {
    await new Promise<void>((resolve, reject) => {
      nodeStream.on("error", reject);
      writeStream.on("error", reject);
      writeStream.on("finish", resolve);
      nodeStream.on("data", (chunk: Buffer) => {
        hash.update(chunk);
      });
      nodeStream.pipe(writeStream);
    });

    const actualSha = hash.digest("hex");
    if (actualSha !== expectedSha256) {
      fs.rmSync(tmpPath, { force: true });
      throw new Error(
        `SHA256 mismatch for ${label}:\n  expected: ${expectedSha256}\n  actual:   ${actualSha}`,
      );
    }

    fs.renameSync(tmpPath, destPath);
    log(`[semlint] Verified ${label} (SHA256 ${actualSha.slice(0, 12)}...).`);
    return destPath;
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    throw err;
  }
}

export interface ResolveBaseModelOptions {
  cacheDir: string;
  modelPathOverride?: string;
  acceptGemmaTerms?: boolean;
  log?: (msg: string) => void;
}

export interface ResolvedModel {
  path: string;
  sha256: string;
}

export async function resolveBaseModel(options: ResolveBaseModelOptions): Promise<ResolvedModel> {
  const { cacheDir, modelPathOverride, acceptGemmaTerms = false, log } = options;

  if (modelPathOverride) {
    const resolved = path.resolve(modelPathOverride);
    if (!fs.existsSync(resolved)) {
      throw new Error(`--model-path file not found: ${resolved}`);
    }
    const sha256 = await sha256File(resolved);
    return { path: resolved, sha256 };
  }

  const destPath = path.join(cacheDir, "models", BASE_MODEL_CONFIG.ggufFilename);
  if (!fs.existsSync(destPath)) {
    await ensureGemmaTermsAccepted({ cacheDir, acceptFlag: acceptGemmaTerms });
  }

  await ensureVerifiedDownload(
    BASE_MODEL_CONFIG.downloadUrl,
    destPath,
    BASE_MODEL_CONFIG.sha256,
    BASE_MODEL_CONFIG.ggufFilename,
    log,
  );
  return { path: destPath, sha256: BASE_MODEL_CONFIG.sha256 };
}

export interface ResolveAdapterOptions {
  cacheDir: string;
  localOverrides?: ReadonlyMap<string, string>;
  acceptGemmaTerms?: boolean;
  log?: (msg: string) => void;
}

export async function resolveRuleAdapter(
  rule: RuleMetadata,
  options: ResolveAdapterOptions,
): Promise<ResolvedModel> {
  const overridePath = options.localOverrides?.get(rule.id);
  if (overridePath) {
    const resolved = path.resolve(overridePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Adapter override for "${rule.id}" not found: ${resolved}`);
    }
    const sha256 = await sha256File(resolved);
    return { path: resolved, sha256 };
  }

  if (!rule.adapter.url || !rule.adapter.sha256) {
    throw new Error(
      `Rule "${rule.id}" has no published LoRA adapter URL/SHA256 yet (staging rule). ` +
        `Provide a local adapter with --adapter ${rule.id}=/path/to/adapter.gguf.`,
    );
  }

  const slug = rule.id.replace(/\//g, "-");
  const destPath = path.join(
    options.cacheDir,
    "adapters",
    `${slug}-${rule.adapter.sha256.slice(0, 12)}.gguf`,
  );

  if (!fs.existsSync(destPath)) {
    await ensureGemmaTermsAccepted({
      cacheDir: options.cacheDir,
      acceptFlag: options.acceptGemmaTerms ?? false,
    });
  }

  await ensureVerifiedDownload(
    rule.adapter.url,
    destPath,
    rule.adapter.sha256,
    `${rule.id} LoRA adapter`,
    options.log,
  );
  return { path: destPath, sha256: rule.adapter.sha256 };
}

interface SnippetCacheEntry {
  delta: number;
  updatedAt: number;
}

interface SnippetCacheFile {
  version: 1;
  entries: Record<string, SnippetCacheEntry>;
}

const MAX_CACHE_ENTRIES = 20_000;

/**
 * Content-addressed snippet score cache storing raw logit margins (`delta`).
 * Keyed on baseModelSha256 + loraSha256 + promptTemplateHash + normalizedSnippet,
 * so changing confidence thresholds or calibration temperature never busts the cache.
 */
export class SnippetCache {
  private readonly filePath: string;
  private entries: Record<string, SnippetCacheEntry> = {};
  private dirty = false;

  constructor(cacheDir: string) {
    this.filePath = path.join(cacheDir, "snippets-v1.json");
    this.load();
  }

  static makeKey(
    baseModelSha256: string,
    loraSha256: string,
    promptTemplate: string,
    normalizedSnippet: string,
  ): string {
    const promptHash = sha256String(promptTemplate.trim());
    return sha256String(`${baseModelSha256}\0${loraSha256}\0${promptHash}\0${normalizedSnippet}`);
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as SnippetCacheFile;
      if (parsed && parsed.version === 1 && parsed.entries && typeof parsed.entries === "object") {
        this.entries = parsed.entries;
      }
    } catch {
      this.entries = {};
    }
  }

  get(key: string): number | undefined {
    const entry = this.entries[key];
    return entry && Number.isFinite(entry.delta) ? entry.delta : undefined;
  }

  set(key: string, delta: number): void {
    this.entries[key] = { delta, updatedAt: Date.now() };
    this.dirty = true;
  }

  save(): void {
    if (!this.dirty) return;
    const keys = Object.keys(this.entries);
    if (keys.length > MAX_CACHE_ENTRIES) {
      // Evict oldest entries
      keys.sort((a, b) => (this.entries[a]!.updatedAt ?? 0) - (this.entries[b]!.updatedAt ?? 0));
      const toRemove = keys.length - MAX_CACHE_ENTRIES;
      for (let i = 0; i < toRemove; i++) {
        delete this.entries[keys[i]!];
      }
    }
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp-${process.pid}`;
    const payload: SnippetCacheFile = { version: 1, entries: this.entries };
    fs.writeFileSync(tmp, JSON.stringify(payload), "utf8");
    fs.renameSync(tmp, this.filePath);
    this.dirty = false;
  }
}
