# SemLint

An open-source, CPU-first semantic linter for **TypeScript, Angular, and NgRx** that catches abstract coding anti-patterns traditional AST-only ESLint rules cannot.

## How It Works

SemLint splits linting into two stages:

1. **Deterministic AST Pass:** Parses `.ts` files (including inline `@Component({ template })` templates in any `.ts` file) and `.html` templates with `@typescript-eslint/parser` and `@angular-eslint/template-parser`. Rule-specific extractors isolate and normalize candidate snippets with exact source locations and handle inline ignore directives.
2. **Probabilistic CPU Decision Pass:** Runs `gemma-3-270m-it` (`Q8_0`, 279 MiB) locally on CPU via `llama-server` with tiny per-rule F16 `.gguf` LoRA adapters (~2–5 MB each). Instead of free-form text generation, SemLint executes a single forward pass per snippet, extracts the exact logit margin `delta = log P("1") - log P("0")`, and applies per-rule temperature calibration `sigmoid(delta / T)`. Warnings fire only when confidence exceeds the rule's threshold (default `0.85`).

Snippets are grouped by rule so each LoRA loads once per run with KV-cache prefix reuse (`f32` KV cache + `--swa-full`), content-addressed snippet caching, hunk-overlapping `--diff` mode, and `stylish` / `json` / `sarif` output formats. All rules default to `warn` (exit `0`).

## MVP Rules

| Rule | What It Catches |
| --- | --- |
| `ngrx/action-as-event` | Normalizes `createAction` and `createActionGroup` definitions to `[Source] Event` and flags imperative commands instead of past-tense events (strict Good Action Hygiene). |
| `rxjs/no-business-logic-in-tap` | Extracts `tap()` callbacks and flags domain branching, payload/business-state mutation, or workflow orchestration while passing logging, UI flags, navigation, toasts, caching, and `store.dispatch`. |
| `angular/no-defer-above-the-fold` | Extracts `@defer` blocks from `.html` and inline `@Component` `.ts` templates and flags likely above-the-fold LCP elements (navbars, hero banners, primary headings) while passing secondary UI. |

## Base Model Verification & Licensing

- **Codebase:** [MIT License](./LICENSE)
- **Base Model & LoRA Adapters:** Subject to the [Gemma Terms of Use](./GEMMA_TERMS.md) and [NOTICE](./NOTICE).
- **Upstream Base Model:** [`ggml-org/gemma-3-270m-it-GGUF` (`gemma-3-270m-it-Q8_0.gguf`)](https://huggingface.co/ggml-org/gemma-3-270m-it-GGUF/blob/main/gemma-3-270m-it-Q8_0.gguf)
- **Verified SHA256:** `0ef57d2c838458a1952664260dcba38e5bdda37494f3af732f06e4add24068e3`
- Override the cached base model location at any time with `--model-path <path>`.

## Packages (`@semlintjs/*`)

```text
packages/
  core/        @semlintjs/core    — Shared contracts, rule.json schema validation, Gemma prompt/calibration, AST guardrails
  cli/         @semlintjs/cli     — Standalone `semlint` CLI, AST runners, llama-server bridge, caching, formatters
  ngrx/        @semlintjs/ngrx    — NgRx rule pack (`src/rules/<rule-name>/`)
  rxjs/        @semlintjs/rxjs    — RxJS rule pack (`src/rules/<rule-name>/`)
  angular/     @semlintjs/angular — Angular rule pack (`src/rules/<rule-name>/`)
scripts/       CI validation & lockstep verification scripts
training/      Sandboxed LoRA training, calibration, and GGUF evaluation pipeline
```

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). All rule PRs target the **`staging`** branch—contributors never train models or submit binary weights.
