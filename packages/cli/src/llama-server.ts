import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { BASE_MODEL_CONFIG, formatGemma3Prompt } from "@semlintjs/core";

export interface LoadedAdapterSpec {
  ruleId: string;
  path: string;
}

export interface InferenceEngine {
  start(baseModelPath: string, adapters: readonly LoadedAdapterSpec[]): Promise<void>;
  scoreSnippet(ruleId: string, promptTemplate: string, snippet: string): Promise<number>;
  stop(): Promise<void>;
}

const PINNED_LLAMA_CPP_TAG = "b13044";
const LLAMA_CPP_DOWNLOAD_BASE = `https://github.com/ggml-org/llama.cpp/releases/download/${PINNED_LLAMA_CPP_TAG}`;

function getBinaryFilename(): string {
  return process.platform === "win32" ? "llama-server.exe" : "llama-server";
}

function findInPath(binaryName: string): string | null {
  try {
    const cmd = process.platform === "win32" ? "where" : "which";
    const out = execFileSync(cmd, [binaryName], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    return first && fs.existsSync(first) ? first : null;
  } catch {
    return null;
  }
}

function getPinnedReleaseAssetName(): string | null {
  const { platform, arch } = process;
  if (platform === "darwin" && arch === "arm64") {
    return `llama-${PINNED_LLAMA_CPP_TAG}-bin-macos-arm64.tar.gz`;
  }
  if (platform === "darwin" && arch === "x64") {
    return `llama-${PINNED_LLAMA_CPP_TAG}-bin-macos-x64.tar.gz`;
  }
  if (platform === "linux" && arch === "x64") {
    return `llama-${PINNED_LLAMA_CPP_TAG}-bin-ubuntu-x64.tar.gz`;
  }
  if (platform === "linux" && arch === "arm64") {
    return `llama-${PINNED_LLAMA_CPP_TAG}-bin-ubuntu-arm64.tar.gz`;
  }
  if (platform === "win32" && arch === "x64") {
    return `llama-${PINNED_LLAMA_CPP_TAG}-bin-win-cpu-x64.zip`;
  }
  if (platform === "win32" && arch === "arm64") {
    return `llama-${PINNED_LLAMA_CPP_TAG}-bin-win-cpu-arm64.zip`;
  }
  return null;
}

function findFileRecursive(dir: string, filename: string): string | null {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findFileRecursive(full, filename);
      if (found) return found;
    } else if (entry.name === filename) {
      return full;
    }
  }
  return null;
}

async function downloadLlamaServer(
  cacheDir: string,
  log: (msg: string) => void = (m) => process.stderr.write(`${m}\n`),
): Promise<string> {
  const assetName = getPinnedReleaseAssetName();
  if (!assetName) {
    throw new Error(
      `No prebuilt upstream llama-server binary for ${process.platform}/${process.arch}. ` +
        `Install llama.cpp locally and pass --llama-server-path /path/to/llama-server (or set SEMLINT_LLAMA_SERVER_PATH).`,
    );
  }

  const binRoot = path.join(cacheDir, "bin", PINNED_LLAMA_CPP_TAG);
  const binName = getBinaryFilename();
  const existing = fs.existsSync(binRoot) ? findFileRecursive(binRoot, binName) : null;
  if (existing) return existing;

  fs.mkdirSync(binRoot, { recursive: true });
  const archivePath = path.join(binRoot, assetName);
  const downloadUrl = `${LLAMA_CPP_DOWNLOAD_BASE}/${assetName}`;
  log(`[semlint] Downloading ${assetName} (${PINNED_LLAMA_CPP_TAG})...`);

  const dlResp = await fetch(downloadUrl, { redirect: "follow" });
  if (!dlResp.ok || !dlResp.body) {
    throw new Error(`Failed to download ${assetName} (HTTP ${dlResp.status}): ${downloadUrl}`);
  }

  const writeStream = fs.createWriteStream(archivePath);
  const nodeStream = Readable.fromWeb(dlResp.body as Parameters<typeof Readable.fromWeb>[0]);
  await new Promise<void>((resolve, reject) => {
    nodeStream.on("error", reject);
    writeStream.on("error", reject);
    writeStream.on("close", resolve);
    nodeStream.pipe(writeStream);
  });

  if (assetName.endsWith(".tar.gz")) {
    execFileSync("tar", ["-xzf", archivePath, "-C", binRoot], { stdio: "pipe" });
  } else if (assetName.endsWith(".zip")) {
    if (process.platform === "win32") {
      try {
        // Windows 10 1803+ / Windows 11 includes bsdtar which extracts .zip natively and reliably
        execFileSync("tar", ["-xf", archivePath, "-C", binRoot], { stdio: "pipe" });
      } catch {
        execFileSync(
          "powershell",
          [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "$ErrorActionPreference='Stop'; Expand-Archive -LiteralPath $env:SEMLINT_ZIP -DestinationPath $env:SEMLINT_DEST -Force",
          ],
          {
            stdio: "pipe",
            env: {
              ...process.env,
              SEMLINT_ZIP: archivePath,
              SEMLINT_DEST: binRoot,
            },
          },
        );
      }
    } else {
      execFileSync("unzip", ["-oq", archivePath, "-d", binRoot], { stdio: "pipe" });
    }
  }
  fs.rmSync(archivePath, { force: true });

  const extracted = findFileRecursive(binRoot, binName);
  if (!extracted) {
    throw new Error(`Downloaded archive ${assetName} did not contain ${binName}.`);
  }

  if (process.platform !== "win32") {
    fs.chmodSync(extracted, 0o755);
  }
  if (process.platform === "darwin") {
    try {
      execFileSync("xattr", ["-dr", "com.apple.quarantine", binRoot], { stdio: "ignore" });
    } catch {
      // Best-effort macOS Gatekeeper quarantine removal
    }
  }
  log(`[semlint] Installed llama-server to ${extracted}`);
  return extracted;
}

export interface ResolveLlamaServerOptions {
  cacheDir: string;
  overridePath?: string;
  log?: (msg: string) => void;
}

/**
 * Resolves `llama-server` binary in priority order:
 * 1. `--llama-server-path` flag or `SEMLINT_LLAMA_SERVER_PATH` env var
 * 2. Cached binary under `<cacheDir>/bin`
 * 3. System `PATH`
 * 4. Lazy download from official `ggml-org/llama.cpp` GitHub Releases
 */
export async function resolveLlamaServerBinary(options: ResolveLlamaServerOptions): Promise<string> {
  const override = options.overridePath ?? process.env.SEMLINT_LLAMA_SERVER_PATH;
  if (override) {
    const resolved = path.resolve(override);
    if (!fs.existsSync(resolved)) {
      throw new Error(`llama-server binary not found at: ${resolved}`);
    }
    return resolved;
  }

  const binName = getBinaryFilename();
  const cachedBinDir = path.join(options.cacheDir, "bin");
  if (fs.existsSync(cachedBinDir)) {
    const found = findFileRecursive(cachedBinDir, binName);
    if (found) return found;
  }

  const inPath = findInPath(binName);
  if (inPath) return inPath;

  return downloadLlamaServer(options.cacheDir, options.log);
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (addr && typeof addr === "object") {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error("Failed to allocate ephemeral localhost port")));
      }
    });
  });
}

async function waitForHealth(baseUrl: string, proc: ChildProcess, timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`llama-server exited prematurely with code ${proc.exitCode}`);
    }
    try {
      const resp = await fetch(`${baseUrl}/health`);
      if (resp.ok) {
        const data = (await resp.json()) as { status?: string };
        if (data.status === "ok") return;
      }
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for llama-server /health at ${baseUrl}`);
}

interface CompletionProbItem {
  token: string;
  prob?: number;
  logprob?: number;
}

interface CompletionResponse {
  completion_probabilities?: Array<{
    top_probs?: CompletionProbItem[];
    top_logprobs?: CompletionProbItem[];
  }>;
}

/**
 * Extracts raw logit margin `delta = log P("1") - log P("0")` from a `llama-server` completion response.
 */
export function parseDecisionDelta(res: CompletionResponse): number {
  const first = res.completion_probabilities?.[0];
  const items = first?.top_probs ?? first?.top_logprobs;
  if (!items || items.length < 2) {
    throw new Error(`Unexpected llama-server completion_probabilities payload: ${JSON.stringify(res)}`);
  }

  const passTok = BASE_MODEL_CONFIG.decisionTokens.pass.text;
  const failTok = BASE_MODEL_CONFIG.decisionTokens.fail.text;
  const passItem = items.find((i) => i.token === passTok);
  const failItem = items.find((i) => i.token === failTok);
  if (!passItem || !failItem) {
    throw new Error(
      `Missing decision tokens "${passTok}"/"${failTok}" in llama-server response: ${JSON.stringify(items)}`,
    );
  }

  if (typeof passItem.logprob === "number" && typeof failItem.logprob === "number") {
    return failItem.logprob - passItem.logprob;
  }
  const p0 = Math.max(passItem.prob ?? 0, 1e-38);
  const p1 = Math.max(failItem.prob ?? 0, 1e-38);
  return Math.log(p1) - Math.log(p0);
}

export class LlamaServerEngine implements InferenceEngine {
  private proc: ChildProcess | null = null;
  private baseUrl: string | null = null;
  private adapterIds = new Map<string, number>();
  private stderrBuf = "";

  constructor(private readonly binaryPath: string) {}

  async start(baseModelPath: string, adapters: readonly LoadedAdapterSpec[]): Promise<void> {
    if (adapters.length === 0) {
      throw new Error("LlamaServerEngine.start requires at least one LoRA adapter");
    }

    const port = await findFreePort();
    this.baseUrl = `http://127.0.0.1:${port}`;
    this.adapterIds.clear();
    adapters.forEach((a, idx) => this.adapterIds.set(a.ruleId, idx));

    const args = [
      "-m",
      baseModelPath,
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "-ngl",
      "0",
      "-c",
      "2048",
      "--parallel",
      "1",
      "--swa-full",
      "-ctk",
      "f32",
      "-ctv",
      "f32",
      "-fa",
      "off",
      "--lora",
      adapters.map((a) => a.path).join(","),
      "--lora-init-without-apply",
    ];

    this.stderrBuf = "";
    const binDir = path.dirname(this.binaryPath);
    const pathSep = process.platform === "win32" ? ";" : ":";
    this.proc = spawn(this.binaryPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        PATH: `${binDir}${process.env.PATH ? `${pathSep}${process.env.PATH}` : ""}`,
        LD_LIBRARY_PATH: `${binDir}${process.env.LD_LIBRARY_PATH ? `:${process.env.LD_LIBRARY_PATH}` : ""}`,
        DYLD_LIBRARY_PATH: `${binDir}${process.env.DYLD_LIBRARY_PATH ? `:${process.env.DYLD_LIBRARY_PATH}` : ""}`,
      },
    });

    this.proc.stderr?.on("data", (chunk: Buffer) => {
      this.stderrBuf = (this.stderrBuf + chunk.toString("utf8")).slice(-4000);
    });
    this.proc.stdout?.on("data", (chunk: Buffer) => {
      this.stderrBuf = (this.stderrBuf + chunk.toString("utf8")).slice(-4000);
    });

    try {
      await waitForHealth(this.baseUrl, this.proc);
    } catch (err) {
      await this.stop();
      throw new Error(
        `${err instanceof Error ? err.message : String(err)}\nllama-server output:\n${this.stderrBuf}`,
      );
    }
  }

  async scoreSnippet(ruleId: string, promptTemplate: string, snippet: string): Promise<number> {
    if (!this.baseUrl) {
      throw new Error("LlamaServerEngine is not started");
    }
    const adapterId = this.adapterIds.get(ruleId);
    if (adapterId === undefined) {
      throw new Error(`Adapter for rule "${ruleId}" was not loaded into llama-server`);
    }

    const prompt = formatGemma3Prompt(promptTemplate, snippet);
    const resp = await fetch(`${this.baseUrl}/completion`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt,
        n_predict: 1,
        cache_prompt: true,
        logit_bias: [
          [BASE_MODEL_CONFIG.decisionTokens.pass.id, 100.0],
          [BASE_MODEL_CONFIG.decisionTokens.fail.id, 100.0],
        ],
        samplers: ["temperature"],
        temperature: 1.0,
        n_probs: 2,
        post_sampling_probs: true,
        lora: [{ id: adapterId, scale: 1.0 }],
      }),
    });

    if (!resp.ok) {
      const txt = await resp.text();
      throw new Error(`llama-server /completion failed (HTTP ${resp.status}): ${txt}`);
    }

    const data = (await resp.json()) as CompletionResponse;
    return parseDecisionDelta(data);
  }

  async stop(): Promise<void> {
    const proc = this.proc;
    this.proc = null;
    this.baseUrl = null;
    if (!proc || proc.exitCode !== null) return;

    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {
          // ignore
        }
        resolve();
      }, 3000);
      proc.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        proc.kill("SIGTERM");
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });
  }
}
