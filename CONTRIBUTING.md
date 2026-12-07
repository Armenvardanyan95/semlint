# Contributing to SemLint

Contributors **do not** train models or submit binary `.gguf` weights. Every rule lives in a self-contained folder and targets the **`staging`** branch.

## Branching & Promotion Model

- **`staging`**: Target branch for all contributor PRs. Rules may have `adapter.url: null` and `adapter.sha256: null` until trained.
- **`main`**: Protected release branch. Every rule on `main` must have a verified GitHub Releases `.gguf` URL, a 64-char SHA256 hash, and passing GGUF evaluation metrics (`>= 95%` precision at `0.85` threshold + F0.5 gate).

After a PR to `staging` is reviewed and merged, a maintainer runs the sandboxed training, post-GGUF temperature calibration, and blind `eval.jsonl` evaluation pipeline, uploads the `.gguf` adapter + training/eval manifest to GitHub Releases, and opens a promotion PR to `main`.

## Rule Folder Contract

Each rule lives inside its scoped rule pack package (`@semlintjs/<namespace>`):

```text
packages/<namespace>/src/rules/<rule-name>/
  rule.json          Metadata, promptTemplate, defaultThreshold, temperature, baseModel, adapter
  extractor.ts       Pure AST extractor (no Node built-ins, no external imports outside @semlintjs/core)
  extractor.spec.ts  Unit tests covering normalization, edge cases, and source locations
  train.jsonl        30-50 seed examples (capped at 60 per PR; excluded from published npm tarball)
  eval.jsonl         100-150 strictly human-written test cases (excluded from published npm tarball)
  RUBRIC.md          Optional detailed labeling rubric for reviewers and teachers
```

## Extractor Security Guardrails

`extractor.ts` must remain pure and side-effect free:
- Allowed imports: `@semlintjs/core` (types/helpers only).
- Disallowed: Node built-ins (`fs`, `child_process`, `http`, `net`, `process`, etc.), external packages, dynamic `import()`, `eval`, `new Function`, and `globalThis`.

Run checks locally before opening a PR:

```bash
npm run build
npm test
npm run check:rules
```
