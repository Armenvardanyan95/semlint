# Contributing to SemLint

Contributors do not need a GPU, do not train models, and never submit binary `.gguf` weights. You write a pure TypeScript AST extractor, a rubric, and human-written seed/eval examples targeting the `staging` branch. Maintainers run sandboxed LoRA training, calibration, evaluation, and promotion to `main`.

---

## Branching & Promotion Lifecycle

SemLint uses a two-branch promotion model so `main` always stays verified and installable:

| Branch | Purpose | CI Gate |
| --- | --- | --- |
| **`staging`** | Target branch for **all contributor PRs** (new rules, extractor updates, rubrics, docs). New rules keep `adapter.url: null` and `adapter.sha256: null`. | `npm run build`, `npm test`, `npm run check:rules` |
| **`main`** | Protected release branch. Every rule has a published GitHub Releases `.gguf` URL, 64-char SHA256 hash, calibrated `temperature`, and passing blind eval metrics (`>= 95%` precision at `0.85` + `F0.5 >= 0.85`). | `npm run build`, `npm test`, `npm run check:rules -- --strict-main --check-lockstep origin/main` |

**What happens after your PR merges to `staging`:**
1. A maintainer runs the isolated `--network none` training container to expand your seed examples, train a ~1.8 MB F16 LoRA on `gemma-3-270m-it`, and calibrate its post-quantization `temperature` on CPU `llama-server` (`Q8_0`).
2. The adapter is gated against your blind `eval.jsonl`, benchmarked on real open-source Angular/NgRx repos, and verified on an independent blind holdout.
3. The `.gguf` adapter and provenance `manifest.json` are published to GitHub Releases, and a promotion PR updates `rule.json` and merges to `main`.

> **Lockstep guarantee:** On `main`, modifying a rule's `extractor.ts` or `promptTemplate` without retraining and updating `adapter.sha256` fails CI automatically (`--check-lockstep origin/main`).

---

## Local Setup

Requires **Node.js `>= 20`**.

```bash
git clone https://github.com/Armenvardanyan95/semlint.git
cd semlint
git checkout staging
npm ci
npm run build
npm test
npm run check:rules
```

---

## Adding a New Semantic Rule

### Before You Start: Is It a Good Fit for SemLint?

SemLint is for rules that depend on intent, naming, or architectural role: cases where a plain AST check either misses the bug or produces too many false positives:
- Good fit: *"Is this `effect()` deriving state or performing a real side effect?"*, *"Is this component a reusable presentational widget fetching data?"*, *"Is this NgRx action phrased as an event or a command?"*
- Better suited for plain ESLint: pure syntax/formatting checks, unused imports, or patterns that a 10-line deterministic AST check already solves with 100% accuracy.

### 1. Create the Rule Folder

Each rule lives in its scoped rule pack under `packages/<namespace>/src/rules/<rule-name>/` (for example, `packages/angular/src/rules/my-rule/`):

```text
packages/<namespace>/src/rules/<rule-name>/
  rule.json          Metadata, promptTemplate, thresholds, baseModel & adapter refs
  extractor.ts       Pure AST extractor (sandbox-checked)
  extractor.spec.ts  Unit tests for extraction, normalization, edge cases & locations
  RUBRIC.md          Detailed PASS/FAIL decision boundary for reviewers & training
  train.jsonl        30-60 balanced seed examples (excluded from published npm package)
  eval.jsonl         100-150 strictly human-written blind test cases (excluded from npm)
```

### 2. Write `rule.json`

On `staging`, leave `adapter.url` and `adapter.sha256` as `null` and `temperature` as `1.0`. The `id` must match `<namespace>/<rule-name>` and `baseModel` must reference the pinned base model:

```json
{
  "id": "angular/my-semantic-rule",
  "version": "0.1.0",
  "languages": ["typescript"],
  "description": "One-sentence summary of what the rule flags.",
  "message": "Actionable warning message shown to developers when the rule fires.",
  "promptTemplate": "1-2 clear sentences describing what passes (0) vs fails (1). Reply 0 for PASS or 1 for FAIL.",
  "defaultThreshold": 0.85,
  "temperature": 1.0,
  "baseModel": {
    "id": "google/gemma-3-270m-it",
    "sha256": "0ef57d2c838458a1952664260dcba38e5bdda37494f3af732f06e4add24068e3"
  },
  "adapter": {
    "url": null,
    "sha256": null
  }
}
```

Supported `languages` values:
- `"typescript"`: receives the `@typescript-eslint/parser` AST for `.ts`, `.tsx`, `.mts`, and `.cts` files.
- `"angular-template"`: receives the `@angular-eslint/template-parser` AST for both `.html` files and inline `@Component({ template })` strings inside any `.ts` file (source locations are automatically mapped back to the host `.ts` file).

### 3. Write `extractor.ts`

The extractor turns raw ASTs into focused, normalized `ExtractedSnippet` objects that the classifier can judge reliably.

**Design best practices:**
- **Fast-skip obvious safe code deterministically.** If a component has no DI and no data calls, or an `effect()` has an empty body, skip it in `extractor.ts` so inference never wastes CPU on it.
- **Normalize formatting & cap length.** Dedent multi-line snippets, normalize line endings, and cap very long code blocks (e.g., 800–1000 chars) so snippets fit comfortably inside the 2048-token context window and cache cleanly.
- **Extract only the semantic signal.** For component architecture rules, a compact structured summary (`Folder`, `Class`, `Selector`, `Inputs`, `Outputs`, `Injected`, `DataCalls`) works far better than dumping a 300-line file.
- **Return accurate `loc` ranges.** Inline `semlint-disable-next-line` directives and `--diff` hunk filtering rely on exact 1-based line / 0-based column `loc` coordinates.

**Security & Purity Guardrails (enforced by `npm run check:rules`):**
`packages/core/src/guardrails.ts` statically inspects every `extractor.ts` file:
- **Allowed imports:** `@semlintjs/core` and same-folder `./` helper modules (no `..` traversal).
- **Forbidden:** Node built-ins (`fs`, `path`, `child_process`, `http`, etc.), third-party packages, dynamic `import()`, `eval`, `Function`, `require`, `process`, `globalThis`, `global`, `__dirname`, `__filename`, `fetch`, `Deno`, and `Bun`.

### 4. Write `extractor.spec.ts`

Cover:
- Positive extraction and exact normalized snippet format.
- Deterministic fast-skips (cases that must return `[]`).
- Edge cases (aliased imports, inline templates, nested functions, malformed/dynamic constructs).
- Accurate `loc` line/column numbers.

### 5. Write `RUBRIC.md`

Document the exact semantic boundary so reviewers and maintainers agree on every edge case:
- Clear definition of **Label `0` (PASS)** with concrete examples and borderline defaults (when genuinely ambiguous, default to `0` PASS to avoid false positives).
- Clear definition of **Label `1` (FAIL)** grouped by anti-pattern category with concrete examples.
- Expected snippet format produced by `extractor.ts`.

### 6. Write `train.jsonl` and `eval.jsonl`

Both files use JSON Lines format with one JSON object per line:

```json
{"snippet": "...", "label": 0, "category": "ui-timer", "note": "One-shot tooltip delay"}
{"snippet": "...", "label": 1, "category": "manual-debounce", "note": "clearTimeout + setTimeout API debounce"}
```

- `snippet`: non-empty string formatted **identically** to what `extractor.ts` produces.
- `label`: `0` (PASS) or `1` (FAIL).
- `category` / `note` (optional but strongly encouraged): makes review and error analysis much easier.

**Dataset requirements & quality guidelines:**
- **`train.jsonl`:** **30–60** balanced seed examples (CI fails below 30 or above 60).
- **`eval.jsonl`:** **100–150** strictly human-written test cases (CI fails below 100).
- **Zero overlap:** No snippet in `train.jsonl` may appear in `eval.jsonl`. Use different domain vocabulary in `eval.jsonl` so it genuinely tests generalization.
- **Match PASS and FAIL snippet lengths:** Avoid making all PASS examples short (3–6 lines) and all FAIL examples long (15–20 lines). Length skew causes the model to flag long benign code in real repositories.
- **Include contrastive pairs & hard negatives (30%+):** For every FAIL pattern, include PASS examples that share the same surface syntax or keywords but have valid intent (e.g., `this.cache.set(...)` vs. `this.total.set(...)`, or `trackClickConversion()` vs. `handleButtonClick()`).

### 7. Register the Rule, Add Rule Docs & Update the Docs Website

Every new rule PR must also register its user-facing documentation and wire it into the static docs website (`website/`, deployed to `https://armenvardanyan.dev/semlint/`):

1. Export and register your rule in `packages/<namespace>/src/index.ts`.
2. Add user-facing documentation at `docs/rules/<namespace>/<rule-name>.md` (see existing rule docs for the template) and add a row to [docs/rules/README.md](./docs/rules/README.md).
3. Register the rule in [website/build.mjs](./website/build.mjs):
   - Add the page entry to `GUIDE_SECTIONS` under the appropriate namespace section (or add a new section if it is the first rule in a pack).
   - Update `rulesTable` (and `buildWorkbenchRules()` for shipped rules) in `renderHomePage()`.
4. Verify the docs website builds cleanly:
   ```bash
   cd website && npm ci && npm run build
   ```

---

## Contributing to Core, CLI, or Docs

Bug fixes, parser improvements, formatter enhancements, and documentation PRs are welcome!
- Target **`staging`** for rule-related changes or **`main`** for standalone docs / CLI / core bug fixes that do not touch rule extractors or prompts.
- Include unit tests in `packages/core/src/*.spec.ts` or `packages/cli/src/*.spec.ts`.

---

## Pre-PR Checklist

Run all checks locally before opening your pull request:

```bash
npm run build
npm test
npm run check:rules
(cd website && npm ci && npm run build)
```

- [ ] PR targets `staging` (for new or modified rules)
- [ ] `rule.json` has `adapter.url: null` and `adapter.sha256: null` (for untrained rules)
- [ ] `extractor.ts` passes purity guardrails and has comprehensive unit tests in `extractor.spec.ts`
- [ ] `train.jsonl` (30–60 seeds) and `eval.jsonl` (100–150 cases) have zero overlap, balanced lengths, and contrastive hard negatives
- [ ] `RUBRIC.md`, `docs/rules/<namespace>/<rule-name>.md`, and `docs/rules/README.md` clearly document PASS and FAIL cases
- [ ] `website/build.mjs` is updated (`GUIDE_SECTIONS` + `rulesTable`) and `cd website && npm run build` passes
- [ ] `npm run build`, `npm test`, and `npm run check:rules` all pass
