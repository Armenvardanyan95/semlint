# Getting Started & CLI Reference

Install SemLint and run semantic checks on your TypeScript, Angular, and NgRx code in under a minute — 100% locally on CPU.

---

## Requirements

- **Node.js `>= 20.0.0`**
- **CPU only (no GPU required):** macOS (`arm64` / `x64`), Linux (`x64` / `arm64`), or Windows (`x64` / `arm64`).

---

## Installation

Install the CLI along with the rule pack(s) you want:

```bash
npm install -D @semlintjs/cli @semlintjs/angular @semlintjs/ngrx
```

`@semlintjs/cli` automatically discovers any installed `@semlintjs/*` rule packs listed in your `package.json`.

---

## First Run

Run SemLint against your source directory:

```bash
npx semlint src/
```

On the first run, SemLint will:
1. Prompt you once to accept the [Gemma Terms of Use](../GEMMA_TERMS.md) (or pass `--accept-gemma-terms` / set `SEMLINT_ACCEPT_GEMMA_TERMS=1` in CI).
2. Download and SHA256-verify:
   - The pinned CPU `llama-server` binary (`b13044`)
   - The shared base model `gemma-3-270m-it-Q8_0.gguf` (279 MiB)
   - One ~1.83 MB F16 `.gguf` LoRA adapter per active rule
3. Parse your `.ts`, `.tsx`, `.mts`, `.cts`, and `.html` files (including inline `@Component({ template })` strings), score extracted snippets on CPU, and cache raw logit scores in `~/.cache/semlint/snippets-v1.json`.

All subsequent runs reuse the cache and finish in milliseconds for unchanged code.

---

## Pre-Downloading Dependencies (CI & Docker)

To fetch and verify `llama-server` and the base model ahead of time in a CI cache step or Docker layer:

```bash
npx semlint setup --accept-gemma-terms
```

---

## Common Workflows

```bash
# Lint specific directories or files
npx semlint src/app libs/shared

# Run only specific rule(s)
npx semlint src/ --rule angular/no-state-propagation-in-effect
npx semlint src/ --rule angular/event-handler-names-action,ngrx/action-as-event

# Lint only snippets overlapping git diff hunks (fast PR checks)
npx semlint --diff origin/main

# CI mode: non-interactive terms, SARIF report, fail on any warning
npx semlint src/ --accept-gemma-terms --format sarif --max-warnings 0

# Tighten or relax confidence threshold (default: 0.85)
npx semlint src/ --threshold 0.90
```

---

## CLI Options Reference

| Flag | Description |
| --- | --- |
| `--rule <id[,id...]>` | Run only the specified rule ID(s) (repeatable or comma-separated). |
| `--pack <pkg>` | Load an additional `@semlintjs/*` rule pack explicitly (repeatable). |
| `--diff [git-ref]` | Only evaluate snippets overlapping git diff hunks (defaults to `HEAD`). |
| `--format <fmt>` | Output format: `stylish` (default), `json`, or `sarif`. |
| `--threshold <0..1>` | Override the calibrated confidence threshold (default: `0.85`). |
| `--max-warnings <n>` | Exit with code `1` if warnings exceed `n` (default: always exit `0`). |
| `--no-cache` | Bypass the content-addressed snippet score cache. |
| `--accept-gemma-terms` | Accept Gemma Terms non-interactively (for CI). |
| `--adapter <ruleId=path>` | Override a local `.gguf` LoRA adapter path for a rule (repeatable). |
| `--model-path <path>` | Use a local `gemma-3-270m-it-Q8_0.gguf` file instead of downloading. |
| `--llama-server-path <path>` | Use a pre-installed `llama-server` binary. |
| `--cache-dir <path>` | Override the cache directory (default: `$XDG_CACHE_HOME/semlint` or `~/.cache/semlint`). |
| `-h`, `--help` | Show CLI help. |
| `-v`, `--version` | Show CLI version. |

### Environment Variables

| Variable | Description |
| --- | --- |
| `SEMLINT_CACHE_DIR` | Override the default cache directory. |
| `SEMLINT_LLAMA_SERVER_PATH` | Path to a local `llama-server` binary. |
| `SEMLINT_ACCEPT_GEMMA_TERMS` | Set to `1` or `true` to accept Gemma Terms non-interactively. |

---

## Inline Suppression Directives

Suppress specific findings directly in TypeScript or Angular HTML templates (optional `-- reason` comments are supported):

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

You can also use `semlint-disable-line` or omit rule IDs to suppress all SemLint rules for that line or block.

---

## GitHub Actions CI Example

```yaml
name: SemLint
on: [pull_request]

jobs:
  semlint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - uses: actions/cache@v4
        with:
          path: ~/.cache/semlint
          key: semlint-${{ runner.os }}-v1
      - run: npx semlint --diff origin/${{ github.base_ref }} --accept-gemma-terms --max-warnings 0
```
