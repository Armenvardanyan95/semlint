import { BASE_MODEL_CONFIG } from "@semlintjs/core";

export * from "./cache.js";
export * from "./files.js";
export * from "./formatters.js";
export * from "./git-diff.js";
export * from "./ignores.js";
export * from "./llama-server.js";
export * from "./packs.js";
export * from "./parser.js";
export * from "./runner.js";
export * from "./terms.js";

export const CLI_VERSION = "0.1.1";

export function formatHelp(): string {
  return [
    `semlint v${CLI_VERSION} — CPU-first semantic linter for TypeScript, Angular, and NgRx`,
    "",
    "Usage:",
    "  semlint [paths...] [options]",
    "  semlint setup [--accept-gemma-terms] [--model-path <p>] [--llama-server-path <p>]",
    "",
    "Options:",
    "  --diff [ref]              Lint only snippets overlapping git diff hunks (default ref: HEAD)",
    "  --format <fmt>            Output format: stylish | json | sarif (default: stylish)",
    "  --threshold <0..1>        Override confidence threshold (default: rule.json defaultThreshold)",
    "  --max-warnings <n>        Exit non-zero if warning count exceeds n",
    "  --rule <id>               Run only specified rule ID (repeatable or comma-separated)",
    "  --pack <pkg>              Load specific @semlintjs/* rule pack (repeatable)",
    "  --adapter <ruleId=path>   Override local .gguf LoRA adapter path for a rule (repeatable)",
    "  --model-path <path>       Override local path to gemma-3-270m-it-Q8_0.gguf",
    "  --llama-server-path <p>   Override local path to llama-server binary",
    "  --cache-dir <dir>         Override global cache directory (default: ~/.cache/semlint)",
    "  --accept-gemma-terms      Non-interactive Gemma Terms of Use acceptance (for CI)",
    "  --no-cache                Disable content-addressed snippet cache",
    "  -h, --help                Show this help",
    "  -v, --version             Show CLI version",
    "",
    `Base model: ${BASE_MODEL_CONFIG.id} (${BASE_MODEL_CONFIG.ggufFilename})`,
    `SHA256:     ${BASE_MODEL_CONFIG.sha256}`,
  ].join("\n");
}
