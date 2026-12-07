# SemLint Sandboxed Training & Calibration Pipeline

Maintainer-run pipeline executed on the DGX Spark inside an isolated `--network=none` container after reviewing a rule PR merged to `staging`:

1. Expand `train.jsonl` (30–50 human seeds) into contrastive pairs across diverse domains (plus optional permissive-OSS hard negatives from MIT/Apache-2.0 repos).
2. Filter every generated snippet through the rule's own `extractor.ts` and self-verify labels.
3. Split expanded data by parent seed ID (85% train / 15% internal validation & calibration) — `eval.jsonl` stays strictly blind.
4. Fine-tune rank-4/8 LoRA on `google/gemma-3-270m-it` (attention + MLP projections, prompt loss masking on the final `"0"`/`"1"` decision token).
5. Export F16 `.gguf` adapter via `convert_lora_to_gguf.py`.
6. Calibrate `temperature` on `llama-server` (`Q8_0` base + `-ctk f32 -ctv f32 -fa off --swa-full`) using the internal 15% validation split.
7. Run the final blind GGUF gate against `eval.jsonl` (`>= 95%` precision at `0.85` threshold + F0.5 score).
8. Publish the `.gguf` adapter + full training/eval provenance manifest JSON to GitHub Releases and open a promotion PR to `main` with the verified SHA256.
