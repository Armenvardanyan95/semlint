# SemLint Agent Guidelines

## Repository Overview

- Monorepo of `@semlintjs/*` packages (`core`, `cli`, `angular`, `ngrx`, `rxjs`) plus canonical Markdown documentation (`docs/`, `CONTRIBUTING.md`, `README.md`) and the static docs website (`website/`, deployed to GitHub Pages at `https://armenvardanyan.dev/semlint/` via `.github/workflows/deploy-docs.yml`).
- **`main`** contains only trained, verified rules (`npm run check:rules -- --strict-main --check-lockstep origin/main`).
- **`staging`** contains `main` plus untrained draft rules (`adapter.url: null`, `adapter.sha256: null`). Never leak untrained `staging` rules onto `main`.

## Mandatory Docs & Website Update When Adding or Promoting a Rule

Whenever a new rule is added, renamed, re-benchmarked, or promoted to `main`, **always update both the Markdown docs and the docs website in the same PR/commit**:

1. **Per-rule doc:** Create or update `docs/rules/<namespace>/<rule-name>.md` (metadata/benchmarks table, why AST-only isn't enough, PASS/FAIL examples, extractor scope, CLI usage, and inline suppression).
2. **Rules index:** Add or update the rule row in `docs/rules/README.md` (and in `README.md` when promoted to `main`).
3. **Docs website (`website/build.mjs`):**
   - Register the rule page in `GUIDE_SECTIONS` under the matching `<Namespace> rules` section (creating a new section if it is the first rule in a new namespace such as `RxJS rules`).
   - Add or update the rule entry in `rulesTable` inside `renderHomePage()`.
   - Add or update its interactive example in `buildWorkbenchRules()` when promoting a new shipped rule (using real calibrated `temperature`, message, and AST snippet format).
   - Verify the static site builds cleanly with zero broken links:
     ```bash
     cd website && npm ci && npm run build
     ```
4. **Copy & UI hygiene for `website/` and `docs/`:**
   - Keep copy direct, factual, and plain English (no em-dashes, no hype filler).
   - Keep static assets content-hashed (handled automatically by `website/build.mjs`).

## Verification Before Finishing

Run all relevant checks before committing or opening a PR:

```bash
npm run build
npm test
npm run check:rules
# For main branch / promotions:
npm run check:rules -- --strict-main --check-lockstep origin/main
# When docs/ or website/ changed:
(cd website && npm run build)
```
