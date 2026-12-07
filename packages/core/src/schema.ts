import { BASE_MODEL_CONFIG, type RuleLanguage, type RuleMetadata } from "./types.js";

const RULE_ID_RE = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const VALID_LANGUAGES = new Set<RuleLanguage>(["typescript", "angular-template"]);

export interface ValidateRuleOptions {
  /** When true (e.g. main branch gate), adapter.url and adapter.sha256 must be populated and valid. */
  requireAdapter?: boolean;
}

export interface ValidationResult<T> {
  ok: boolean;
  value?: T;
  errors: string[];
}

export function validateRuleMetadata(
  raw: unknown,
  options: ValidateRuleOptions = {},
): ValidationResult<RuleMetadata> {
  const errors: string[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ["rule.json must be a JSON object"] };
  }

  const obj = raw as Record<string, unknown>;

  if (typeof obj.id !== "string" || !RULE_ID_RE.test(obj.id)) {
    errors.push(`Invalid "id": expected "<namespace>/<rule-name>" lowercase slug`);
  }

  if (typeof obj.version !== "string" || !SEMVER_RE.test(obj.version)) {
    errors.push(`Invalid "version": expected semver string (e.g. "0.1.0")`);
  }

  if (!Array.isArray(obj.languages) || obj.languages.length === 0) {
    errors.push(`Invalid "languages": expected non-empty array of "typescript" | "angular-template"`);
  } else {
    for (const lang of obj.languages) {
      if (typeof lang !== "string" || !VALID_LANGUAGES.has(lang as RuleLanguage)) {
        errors.push(`Invalid language "${String(lang)}" in "languages"`);
      }
    }
  }

  if (typeof obj.description !== "string" || obj.description.trim().length < 10) {
    errors.push(`Invalid "description": expected descriptive string (>= 10 chars)`);
  }

  if (typeof obj.message !== "string" || obj.message.trim().length < 5) {
    errors.push(`Invalid "message": expected non-empty warning message`);
  }

  if (typeof obj.promptTemplate !== "string" || obj.promptTemplate.trim().length < 15) {
    errors.push(`Invalid "promptTemplate": expected 1-2 sentence prompt prefix`);
  }

  if (
    typeof obj.defaultThreshold !== "number" ||
    !Number.isFinite(obj.defaultThreshold) ||
    obj.defaultThreshold <= 0 ||
    obj.defaultThreshold >= 1
  ) {
    errors.push(`Invalid "defaultThreshold": expected number strictly between 0 and 1`);
  }

  if (
    typeof obj.temperature !== "number" ||
    !Number.isFinite(obj.temperature) ||
    obj.temperature <= 0
  ) {
    errors.push(`Invalid "temperature": expected positive finite number`);
  }

  const baseModel = obj.baseModel as Record<string, unknown> | undefined;
  if (!baseModel || typeof baseModel !== "object") {
    errors.push(`Missing "baseModel" object`);
  } else {
    if (baseModel.id !== BASE_MODEL_CONFIG.id) {
      errors.push(
        `Invalid "baseModel.id": expected "${BASE_MODEL_CONFIG.id}", got "${String(baseModel.id)}"`,
      );
    }
    if (baseModel.sha256 !== BASE_MODEL_CONFIG.sha256) {
      errors.push(`Invalid "baseModel.sha256": must match verified Q8_0 base model SHA256`);
    }
  }

  const adapter = obj.adapter as Record<string, unknown> | undefined;
  if (!adapter || typeof adapter !== "object") {
    errors.push(`Missing "adapter" object`);
  } else {
    const hasUrl = adapter.url !== null && adapter.url !== undefined;
    const hasSha = adapter.sha256 !== null && adapter.sha256 !== undefined;

    if (options.requireAdapter) {
      if (typeof adapter.url !== "string" || !adapter.url.startsWith("https://")) {
        errors.push(`"adapter.url" must be a valid https:// URL on main`);
      }
      if (typeof adapter.sha256 !== "string" || !SHA256_RE.test(adapter.sha256)) {
        errors.push(`"adapter.sha256" must be a 64-char lowercase hex SHA256 on main`);
      }
    } else {
      if (hasUrl && (typeof adapter.url !== "string" || !adapter.url.startsWith("https://"))) {
        errors.push(`"adapter.url" must be null or an https:// URL`);
      }
      if (hasSha && (typeof adapter.sha256 !== "string" || !SHA256_RE.test(adapter.sha256))) {
        errors.push(`"adapter.sha256" must be null or a 64-char lowercase hex SHA256`);
      }
      if (hasUrl !== hasSha) {
        errors.push(`"adapter.url" and "adapter.sha256" must either both be null or both be set`);
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: obj as unknown as RuleMetadata, errors: [] };
}

/**
 * Formats a Gemma 3 `-it` prompt WITHOUT the leading `<bos>` token so `llama-server`
 * inserts exactly one BOS token automatically when `prompt` is sent as a string.
 */
export function formatGemma3Prompt(promptTemplate: string, snippet: string): string {
  return `<start_of_turn>user\n${promptTemplate.trim()}\n\n${snippet}<end_of_turn>\n<start_of_turn>model\n`;
}

/**
 * Formats a Gemma 3 `-it` prompt WITH `<bos>` for PyTorch/Transformers tokenization
 * (use with `add_special_tokens=False`).
 */
export function formatGemma3PromptWithBos(promptTemplate: string, snippet: string): string {
  return `<bos>${formatGemma3Prompt(promptTemplate, snippet)}`;
}

export function sigmoid(x: number): number {
  const clamped = Math.max(-50, Math.min(50, x));
  return 1 / (1 + Math.exp(-clamped));
}

export function computeCalibratedFailProb(delta: number, temperature: number): number {
  if (!Number.isFinite(temperature) || temperature <= 0) {
    throw new Error(`Invalid calibration temperature: ${temperature}`);
  }
  return sigmoid(delta / temperature);
}
