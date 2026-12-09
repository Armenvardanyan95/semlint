---
name: train-rule
description: Maintainer workflow for reviewing a SemLint rule PR on staging, running sandboxed LoRA training, post-GGUF temperature calibration, blind eval.jsonl GGUF gating on DGX Spark, and preparing the GitHub Release + promotion PR to main.
---

# SemLint Maintainer Skill: Train & Promote a Rule LoRA

Use this skill when the maintainer has reviewed a rule PR targeting `staging` and wants to train, calibrate, evaluate, and promote its F16 `.gguf` LoRA adapter to `main`.

## Step 1: Review & Verify PR Guardrails
1. Confirm the rule lives under `packages/<namespace>/src/rules/<rule-name>/` with `rule.json`, `extractor.ts`, `extractor.spec.ts`, `train.jsonl`, `eval.jsonl`, and (ideally) `RUBRIC.md`.
2. Inspect `extractor.ts` manually for safety and accuracy.
3. Run workspace checks on the host:
   ```bash
   npm run build
   npm test
   npm run check:rules
   ```
4. Never proceed to training until `npm run check:rules` passes and the maintainer confirms `extractor.ts` + `eval.jsonl` look clean.

## Step 2: Expand Training Data & Run Sandboxed Training, Calibration & Blind GGUF Gate
1. Read `train.jsonl` and `RUBRIC.md` (do **NOT** read `eval.jsonl` to design training examples—keep `eval.jsonl` strictly blind!).
2. Synthesize a balanced, domain-diverse contrastive training dataset (`expanded_train.jsonl`, ~400–600 examples for lexical/tense rules, ~800–1,200 examples for code-semantics or UI-semantics rules, including 30%+ hard negatives and ambiguous pass cases), grouped by `seed_id`. For code-based rules, filter generated snippets through `training/filter_with_extractor.mjs` so formatting matches the rule's own AST extractor.
3. Always execute training, GGUF export, temperature calibration, and blind evaluation inside the hardened `--network none --read-only --cap-drop ALL` container via `training/run-sandbox.sh`:

```bash
bash training/run-sandbox.sh \
  --rule <namespace>/<rule-name> \
  --train-data <path-to-expanded_train.jsonl> \
  --rank 4 --alpha 8 --epochs 8
```

The container automatically:
- Verifies zero snippet overlap between training data and blind `eval.jsonl`.
- Splits training data by parent `seed_id` (85% train / 15% internal validation & calibration).
- Trains a rank-4/8 LoRA on `google/gemma-3-270m-it` with binary decision token supervision (`0` = ID `236771`, `1` = ID `236770`).
- Exports F16 `.gguf` via `convert_lora_to_gguf.py` and computes its SHA256.
- Runs CPU `llama-server` (`-ngl 0 --swa-full -ctk f32 -ctv f32 -fa off`) to calibrate scalar `temperature` on the 15% internal validation split.
- Evaluates the blind `eval.jsonl` gate (`precision >= 0.95` at `defaultThreshold` + `F0.5 >= 0.85`) and writes `manifest.json`.

## Step 3: Inspect Results & False Positives
Read `<out-dir>/manifest.json` and review with the maintainer:
- Check `evalGate.passed`, `precision`, `recall`, `f05`, `ece`, and `calibration.temperature`.
- Review every item in `evalGate.calibratedMetrics.false_positives` and `false_negatives`.
- If the gate fails or false positives reveal missing domain coverage:
  - Improve `train.jsonl` seeds or `RUBRIC.md` (NEVER tune on or leak `eval.jsonl`!), adjust `--rank`/`--epochs`, or mine permissive MIT/Apache-2.0 OSS hard negatives, then re-run Step 2.

## Step 4: Real-World Holdout Audit
Before promoting a new rule to `main`, run the CLI against holdout MIT Angular/NgRx repos using `--adapter <ruleId>=<out-dir>/<slug>.f16.gguf` and manually inspect warnings for real-world precision.

## Step 5: Publish Release, Update Docs/Website & Promote to `main`
1. Upload `<slug>.f16.gguf` and `manifest.json` to a GitHub Release (tagged e.g. `<slug>-v<version>`).
2. Update `packages/<namespace>/src/rules/<rule-name>/rule.json`:
   - `temperature`: `<calibration.temperature>`
   - `adapter.url`: GitHub Release asset download URL
   - `adapter.sha256`: `<adapter.sha256>` from `manifest.json`
3. Update documentation and the static docs website:
   - Create/update `docs/rules/<namespace>/<rule-name>.md`, `docs/rules/README.md`, and `README.md` with final verified eval/holdout numbers.
   - Update `website/build.mjs` (`GUIDE_SECTIONS`, `rulesTable`, and `buildWorkbenchRules()`) and verify `(cd website && npm run build)` succeeds cleanly.
4. Run strict main-branch verification:
   ```bash
   npm run build
   npm test
   npm run check:rules -- --strict-main --check-lockstep origin/main
   ```
5. Commit to `staging` and open the promotion PR to `main` including the `manifest.json` eval summary table.
