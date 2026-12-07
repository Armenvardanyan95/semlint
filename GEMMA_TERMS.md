# Gemma Terms of Use & Derivative LoRA Compliance

The SemLint source code (CLI, AST parsers, extractors, evaluation harness, and training scripts) is licensed under the **MIT License** ([LICENSE](./LICENSE)).

However, SemLint runs local inference using **Google's `gemma-3-270m-it`** base model and distributes **rule-specific F16 `.gguf` LoRA adapters** trained on top of `gemma-3-270m-it`.

## Terms Governing Model & LoRA Weights

1. **Gemma Terms of Use:**  
   <https://ai.google.dev/gemma/terms>
2. **Gemma Prohibited Use Policy:**  
   <https://ai.google.dev/gemma/prohibited_use_policy>

Under the Gemma Terms of Use:
- **Gemma is provided under and subject to the Gemma Terms of Use.**
- Rule-specific LoRA adapters trained on `gemma-3-270m-it` are **Model Derivatives** and remain subject to the Gemma Terms of Use (including the Use Restrictions / Prohibited Use Policy).
- Any redistribution of SemLint's LoRA adapters or derivative models must include the [NOTICE](./NOTICE) file and pass through the Gemma Terms of Use and Use Restrictions to downstream recipients.

## Upstream Base Model Verification

SemLint does not host, mirror, or modify the base model weights. On first run (after explicit `y/N` confirmation locally, or `--accept-gemma-terms` / `SEMLINT_ACCEPT_GEMMA_TERMS=1` in CI), the CLI downloads the unmodified `Q8_0` GGUF directly from `ggml-org`:

- **Upstream file:** <https://huggingface.co/ggml-org/gemma-3-270m-it-GGUF/blob/main/gemma-3-270m-it-Q8_0.gguf>
- **Direct download:** <https://huggingface.co/ggml-org/gemma-3-270m-it-GGUF/resolve/main/gemma-3-270m-it-Q8_0.gguf>
- **Verified SHA256:** `0ef57d2c838458a1952664260dcba38e5bdda37494f3af732f06e4add24068e3`
- **Local override:** Pass `--model-path /path/to/gemma-3-270m-it-Q8_0.gguf` to use a pre-provisioned local file.
