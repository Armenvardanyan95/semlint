# SemLint

**A local, CPU-first semantic linter for TypeScript, Angular, and NgRx.**

SemLint catches architectural and naming anti-patterns that AST-only ESLint rules cannot — **100% offline on CPU**, with **zero API keys**, **zero cloud calls**, and **zero hallucinations**. Each rule pairs a deterministic AST extractor with a **1.83 MB LoRA adapter** running single-pass calibrated logit scoring on a shared 279 MiB base model (`gemma-3-270m-it` `Q8_0`).

---

## Quick Start

Install the CLI and the rule pack(s) you want:

```bash
npm install -D @semlintjs/cli @semlintjs/angular @semlintjs/ngrx
```

Run SemLint on your source directory:

```bash
npx semlint src/
```

On the first run, SemLint prompts once to accept the [Gemma Terms of Use](./GEMMA_TERMS.md) (or pass `--accept-gemma-terms` in CI), downloads and SHA256-verifies `llama-server`, the shared base model, and active rule adapters into `~/.cache/semlint`, and caches snippet scores by content hash so repeat runs finish in milliseconds.

To pre-download dependencies in CI or Docker:

```bash
npx semlint setup --accept-gemma-terms
```

---

## Shipped Rules

All rules default to **warnings** (exit code `0`) unless `--max-warnings` is exceeded. See the [Rules Reference](./docs/rules/README.md) for benchmarks, edge cases, and extraction details.

| Rule | Package | What It Catches |
| --- | --- | --- |
| [`angular/no-state-propagation-in-effect`](./docs/rules/angular/no-state-propagation-in-effect.md) | `@semlintjs/angular` | `effect()` deriving or propagating state instead of `computed()`, `linkedSignal()`, or `resource()`. |
| [`angular/event-handler-names-action`](./docs/rules/angular/event-handler-names-action.md) | `@semlintjs/angular` | Template event handlers named after DOM/UI events (`handleClick`) instead of what they do (`saveProfile`). |
| [`angular/no-data-fetching-in-presentational-component`](./docs/rules/angular/no-data-fetching-in-presentational-component.md) | `@semlintjs/angular` | Reusable presentational UI components fetching backend data or coupling to global stores. |
| [`angular/prefer-rxjs-for-async-coordination`](./docs/rules/angular/prefer-rxjs-for-async-coordination.md) | `@semlintjs/angular` | Hand-rolled debounce, throttle, cancellation/race guards, polling, retry/backoff, batching, or queues where RxJS / `rxResource` belongs. |
| [`ngrx/action-as-event`](./docs/rules/ngrx/action-as-event.md) | `@semlintjs/ngrx` | `createAction` and `createActionGroup` definitions phrased as imperative commands instead of past-tense events. |

> **In development on [`staging`](https://github.com/Armenvardanyan95/semlint/tree/staging):** `rxjs/no-business-logic-in-tap` and `angular/no-defer-above-the-fold`.

---

## CLI Usage

```bash
npx semlint src/app                                                    # Lint a path
npx semlint src/ --rule angular/no-state-propagation-in-effect         # Run specific rule(s)
npx semlint --diff origin/main                                         # Lint only git-changed hunks
npx semlint src/ --accept-gemma-terms --format sarif --max-warnings 0  # CI mode (SARIF + fail on warnings)
npx semlint src/ --threshold 0.90                                      # Override confidence threshold (default: 0.85)
```

Run `npx semlint --help` for the full flag list (`--pack`, `--no-cache`, `--model-path`, `--llama-server-path`, `--cache-dir`).

### Inline Suppression

```ts
// semlint-disable-next-line angular/no-state-propagation-in-effect -- legacy bridge
effect(() => { this.legacyBridge.set(this.value()); });
```

```html
<!-- semlint-disable-next-line angular/event-handler-names-action -->
<button (click)="handleClick()">Legacy</button>
```

Block directives (`semlint-disable` / `semlint-enable`) and `semlint-disable-line` are also supported.

---

## Documentation

**Docs Website:** **[armenvardanyan95.github.io/semlint](https://armenvardanyan95.github.io/semlint/)**

- **[Getting Started & CLI Reference](./docs/getting-started.md)** — Installation, CLI flags, CI workflows, environment variables, and inline suppressions.
- **[Architecture & Overall Approach](./docs/architecture.md)** — How the AST + single-pass LoRA pipeline, temperature calibration, caching, training gate, and offline security model work.
- **[Rules Reference](./docs/rules/README.md)** — Full rule index with PASS/FAIL examples, extractor behavior, and blind eval metrics.
- **[Contributing Guide](./CONTRIBUTING.md)** — How to add a semantic rule (AST extractor, rubric, and seed/eval datasets targeting `staging` — no GPU or model training required).

---

## Monorepo Layout & Licensing

```text
packages/
  core/        @semlintjs/core    — Shared contracts, rule.json schema, Gemma prompt/calibration, AST guardrails
  cli/         @semlintjs/cli     — Standalone CLI, AST parsers, llama-server bridge, cache, formatters
  angular/     @semlintjs/angular — Angular rule pack
  ngrx/        @semlintjs/ngrx    — NgRx rule pack
  rxjs/        @semlintjs/rxjs    — RxJS rule pack (in development on staging)
docs/          Architecture and per-rule documentation
scripts/       CI guardrails & lockstep verification
training/      Sandboxed (--network=none) LoRA training, calibration, and blind GGUF evaluation pipeline
```

- **Codebase:** [MIT License](./LICENSE)
- **Base Model & LoRA Adapters:** Subject to the [Gemma Terms of Use](./GEMMA_TERMS.md) and [NOTICE](./NOTICE).
- **Base Model:** [`ggml-org/gemma-3-270m-it-GGUF`](https://huggingface.co/ggml-org/gemma-3-270m-it-GGUF/blob/main/gemma-3-270m-it-Q8_0.gguf) (`SHA256: 0ef57d2c838458a1952664260dcba38e5bdda37494f3af732f06e4add24068e3`).
