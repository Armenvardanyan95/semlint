import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { BASE_MODEL_CONFIG } from "@semlintjs/core";

export const GEMMA_TERMS_URL = "https://ai.google.dev/gemma/terms";
export const GEMMA_PROHIBITED_USE_URL = "https://ai.google.dev/gemma/prohibited_use_policy";

export interface TermsCheckOptions {
  cacheDir: string;
  acceptFlag?: boolean;
  stdin?: NodeJS.ReadableStream & { isTTY?: boolean };
  stdout?: NodeJS.WritableStream;
}

export function getTermsMarkerPath(cacheDir: string): string {
  return path.join(cacheDir, "gemma-terms-accepted.json");
}

export function hasAcceptedGemmaTerms(cacheDir: string): boolean {
  return fs.existsSync(getTermsMarkerPath(cacheDir));
}

function recordAcceptance(cacheDir: string, via: string): void {
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(
    getTermsMarkerPath(cacheDir),
    JSON.stringify(
      {
        acceptedAt: new Date().toISOString(),
        via,
        baseModelId: BASE_MODEL_CONFIG.id,
        termsUrl: GEMMA_TERMS_URL,
      },
      null,
      2,
    ),
    "utf8",
  );
}

/**
 * Ensures the user has accepted Google's Gemma Terms of Use before auto-downloading
 * base model weights or derivative LoRA adapters.
 */
export async function ensureGemmaTermsAccepted(options: TermsCheckOptions): Promise<void> {
  const { cacheDir, acceptFlag = false } = options;
  const envAccepted =
    process.env.SEMLINT_ACCEPT_GEMMA_TERMS === "1" ||
    process.env.SEMLINT_ACCEPT_GEMMA_TERMS?.toLowerCase() === "true";

  if (acceptFlag || envAccepted) {
    if (!hasAcceptedGemmaTerms(cacheDir)) {
      recordAcceptance(cacheDir, acceptFlag ? "cli-flag" : "env-var");
    }
    return;
  }

  if (hasAcceptedGemmaTerms(cacheDir)) {
    return;
  }

  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;

  const notice = [
    "",
    "SemLint uses Google's gemma-3-270m-it base model and derivative LoRA adapters.",
    "Gemma is provided under and subject to the Gemma Terms of Use:",
    `  Terms of Use:          ${GEMMA_TERMS_URL}`,
    `  Prohibited Use Policy: ${GEMMA_PROHIBITED_USE_URL}`,
    `  Upstream Base Model:   ${BASE_MODEL_CONFIG.downloadUrl}`,
    `  Verified SHA256:       ${BASE_MODEL_CONFIG.sha256}`,
    "",
  ].join("\n");

  if (!stdin.isTTY) {
    throw new Error(
      `${notice}Non-interactive environment detected. Pass --accept-gemma-terms or set SEMLINT_ACCEPT_GEMMA_TERMS=1 to proceed.`,
    );
  }

  stdout.write(notice);
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    const answer = (await rl.question("Accept Gemma Terms of Use to download model weights? [y/N] "))
      .trim()
      .toLowerCase();
    if (answer !== "y" && answer !== "yes") {
      throw new Error("Gemma Terms of Use were not accepted. Aborting model download.");
    }
    recordAcceptance(cacheDir, "interactive-prompt");
  } finally {
    rl.close();
  }
}
