# SemLint

**A local, CPU-first semantic linter for TypeScript, Angular, and NgRx.**

SemLint catches architectural and naming anti-patterns that traditional AST-only ESLint rules cannot — **100% offline on CPU**, with **zero API keys**, **zero cloud calls**, and **~1.8 MB per-rule LoRA adapters** running on a shared 279 MiB base model (`gemma-3-270m-it` `Q8_0`).

---

## Why AST-Only Linting Isn't Enough

Some of the most important rules in modern Angular and NgRx depend on **meaning**, not syntax:

### 1. `angular/no-state-propagation-in-effect`
Angular recommends using `computed()`, `linkedSignal()`, or `resource()` instead of propagating reactive state inside `effect()`. An AST rule can't tell `.set()` on a Signal apart from `.set()` on a `Map`, `URLSearchParams`, `Headers`, or third-party widget:

```ts
// ❌ Flagged — derived state & linked resets belong in computed() / linkedSignal()
effect(() => {
  this.totalPrice.set(this.subtotal() + this.tax());
});

effect(() => {
  this.categoryId();
  this.selectedSubcategory.set('default');
});

// ✅ Passes — real non-reactive side effects belong in effect()
effect(() => {
  this.responseCache.set(this.requestKey(), this.payload());
});

effect(() => {
  this.chart.setOption({ series: [{ data: this.points() }] });
});
```

### 2. `angular/event-handler-names-action`
The Angular Style Guide recommends naming template event handlers after **what they do** (`saveProfile`), not **which DOM event fired** (`handleClick`). Regex/AST rules break on valid domain actions containing DOM words:

```html
<!-- ❌ Flagged — echoes the DOM/output event instead of describing the action -->
<button (click)="handleButtonClick()">Save</button>
<input (input)="onTitleInput($event)" />

<!-- ✅ Passes — describes the intent, even when domain terms overlap DOM words -->
<button (click)="trackClickConversion()">Save</button>
<button (click)="submitDispatchManifest()">Dispatch</button>
```

### 3. `ngrx/action-as-event`
NgRx Good Action Hygiene encourages modeling actions as **past-tense events** (`[Books Page] Book Selected`) rather than imperative commands (`[Books Page] Select Book`), while still allowing standard API outcome suffixes (`* Success` / `* Failure`):

```ts
// ❌ Flagged — imperative command
export const loadOrders = createAction('[Orders Page] Load Orders');

// ✅ Passes — event / API outcome
export const ordersPageOpened = createAction('[Orders Page] Opened');
export const loadOrdersSuccess = createAction('[Orders/API] Load Orders Success');
```

---

## Quick Start

Install the CLI along with whichever rule pack(s) you want:

```bash
npm install -D @semlintjs/cli @semlintjs/angular @semlintjs/ngrx
```

Run SemLint on your source directory:

```bash
npx semlint src/
```

On the **first run**, SemLint will:
1. Prompt you once to accept the [Gemma Terms of Use](./GEMMA_TERMS.md) (or pass `--accept-gemma-terms` in CI).
2. Download and SHA256-verify the CPU `llama-server` binary, the shared `gemma-3-270m-it-Q8_0.gguf` base model (279 MiB), and the 1.83 MB `.gguf` LoRA adapter for each active rule into your local cache (`~/.cache/semlint` / `%LOCALAPPDATA%\semlint`).
3. Parse your `.ts` (including inline `@Component({ template })` in any `.ts` file) and `.html` files, score extracted snippets on CPU, and cache results by content hash so subsequent runs are near-instant.

To pre-download dependencies ahead of time (e.g., in a Docker image or CI cache step):

```bash
npx semlint setup --accept-gemma-terms
```

---

## Shipped Rules

All rules default to **warnings** (exit code `0`) unless `--max-warnings` is exceeded.

| Rule | Package | Version | Blind 120-Case Gate (CPU `Q8_0`) | What It Catches |
| --- | --- | --- | --- | --- |
| `angular/no-state-propagation-in-effect` | `@semlintjs/angular` | `0.2.0` | **98.2%** P / **98.2%** R (`F1 0.982`) | `effect()` callbacks deriving state, resetting linked state, or fetching into signals/fields instead of `computed()`, `linkedSignal()`, or `resource()`. |
| `angular/event-handler-names-action` | `@semlintjs/angular` | `0.2.0` | **100.0%** P / **100.0%** R (`F1 1.000`) | Template event bindings (`(click)`, `(input)`, custom outputs) bound to event-echoing handlers (`onClick`, `handleChange`, `onTitleInput`) instead of action names. |
| `angular/no-data-fetching-in-presentational-component` | `@semlintjs/angular` | `0.2.1` | **100.0%** P / **100.0%** R (`F1 1.000`) | Presentational UI components (`*Card`, `*Row`, `*Badge`, `*Chip`, `*Tile`) injecting `HttpClient`, API services, or global `Store` instead of using inputs/outputs. |
| `angular/prefer-rxjs-for-async-coordination` | `@semlintjs/angular` | `0.1.0` | **100.0%** P / **92.7%** R (`F0.5 0.985`) | Hand-rolled async stream coordination (`debounce`, `throttle`, manual `switchMap` cancellation/race guards, polling, retry/backoff, batching, or promise queues) inside `effect()`, `resource()`, or class methods where RxJS or `rxResource` should be used. |
| `ngrx/action-as-event` | `@semlintjs/ngrx` | `0.3.0` | **98.2%** P / **100.0%** R (`F1 0.991`) | `createAction` and `createActionGroup` definitions written as imperative commands instead of past-tense events (Good Action Hygiene). |

> **In development on [`staging`](https://github.com/Armenvardanyan95/semlint/tree/staging):** `rxjs/no-business-logic-in-tap` (`@semlintjs/rxjs`) and `angular/no-defer-above-the-fold` (`@semlintjs/angular`).

---

## CLI Usage & Options

```bash
# Lint specific paths
npx semlint src/app

# Lint only specific rule(s)
npx semlint src/ --rule angular/no-state-propagation-in-effect

# Lint only code changed in git (hunk-overlapping snippets)
npx semlint --diff origin/main

# CI mode: non-interactive Gemma terms, SARIF output, fail if warnings > 0
npx semlint src/ --accept-gemma-terms --format sarif --max-warnings 0

# Adjust confidence threshold (default: 0.85)
npx semlint src/ --threshold 0.90
```

| Flag | Description |
| --- | --- |
| `--rule <id[,id...]>` | Run only the specified rule ID(s) (repeatable or comma-separated). |
| `--pack <pkg>` | Load an additional rule pack package or path explicitly. |
| `--diff [git-ref]` | Only evaluate snippets overlapping git diff hunks (defaults to `HEAD`). |
| `--format <fmt>` | Output format: `stylish` (default), `json`, or `sarif`. |
| `--threshold <0..1>` | Override the calibrated confidence threshold (default `0.85`). |
| `--max-warnings <n>` | Exit with code `1` if warnings exceed `n`. |
| `--no-cache` | Bypass the content-addressed snippet cache. |
| `--accept-gemma-terms` | Accept Gemma Terms non-interactively (for CI). |
| `--model-path <path>` | Use a local `gemma-3-270m-it-Q8_0.gguf` file instead of downloading. |
| `--llama-server-path <path>` | Use a local `llama-server` binary. |
| `--cache-dir <path>` | Override the default cache directory. |

### Inline Ignore Directives

Suppress specific findings directly in TypeScript or Angular HTML templates:

```ts
// semlint-disable-next-line angular/no-state-propagation-in-effect -- legacy bridge
effect(() => {
  this.legacyBridge.set(this.value());
});

/* semlint-disable angular/no-state-propagation-in-effect */
// ...
/* semlint-enable angular/no-state-propagation-in-effect */
```

```html
<!-- semlint-disable-next-line angular/event-handler-names-action -->
<button (click)="handleClick()">Legacy</button>
```

---

## How It Works Under the Hood

SemLint is **not** an LLM chat wrapper — it never generates free-form text and cannot hallucinate lint messages:

1. **Deterministic AST Pass:** Parses `.ts` files (including inline `@Component({ template })`) and `.html` templates with `@typescript-eslint/parser` and `@angular-eslint/template-parser`. Pure, sandbox-checked rule extractors isolate normalized snippets with exact source locations and honor ignore directives.
2. **Single-Pass Calibrated Logit Scoring (CPU):** Loads `gemma-3-270m-it` (`Q8_0`, 279 MiB) locally via `llama-server` with `f32` KV cache (`--swa-full -ctk f32 -ctv f32 -fa off`) for deterministic precision. Snippets are grouped by rule so each 1.83 MB F16 LoRA adapter hot-swaps once per rule with KV-cache prefix reuse. For each snippet, SemLint runs a **single forward pass** constrained to decision tokens `"0"` (PASS) and `"1"` (FAIL), computes the exact logit margin `delta = log P("1") - log P("0")`, and applies per-rule post-quantization temperature scaling `sigmoid(delta / T)`.

**Performance & Platform Support:**
- Runs on CPU across **macOS (Apple Silicon & Intel)**, **Linux (x64 & ARM64)**, and **Windows (x64 & ARM64)** — no GPU required.
- Typical speed: **~20–50 ms per uncached snippet** (~15–75 seconds cold on multi-thousand-file Angular repos; milliseconds on warm runs via content-addressed caching or `--diff`).

---

## Base Model Verification & Licensing

- **Codebase:** [MIT License](./LICENSE)
- **Base Model & LoRA Adapters:** Subject to the [Gemma Terms of Use](./GEMMA_TERMS.md) and [NOTICE](./NOTICE).
- **Upstream Base Model:** [`ggml-org/gemma-3-270m-it-GGUF` (`gemma-3-270m-it-Q8_0.gguf`)](https://huggingface.co/ggml-org/gemma-3-270m-it-GGUF/blob/main/gemma-3-270m-it-Q8_0.gguf)
- **Verified SHA256:** `0ef57d2c838458a1952664260dcba38e5bdda37494f3af732f06e4add24068e3`
- Every downloaded model and `.gguf` LoRA adapter is SHA256-verified before loading.

---

## Monorepo Layout (`@semlintjs/*`)

```text
packages/
  core/        @semlintjs/core    — Shared contracts, rule.json schema, Gemma prompt/calibration, AST guardrails
  cli/         @semlintjs/cli     — Standalone `semlint` CLI, AST parsers, llama-server bridge, cache, formatters
  angular/     @semlintjs/angular — Angular rule pack (published)
  ngrx/        @semlintjs/ngrx    — NgRx rule pack (published)
  rxjs/        @semlintjs/rxjs    — RxJS rule pack (in development on staging)
scripts/       CI guardrails & lockstep verification scripts
training/      Sandboxed (--network=none) LoRA training, calibration, and blind GGUF evaluation pipeline
```

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). All rule PRs target the **`staging`** branch — contributors write the AST extractor, rubric, and seed examples, and never need to train models or submit binary weights.
