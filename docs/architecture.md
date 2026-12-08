# SemLint Architecture & Overall Approach

SemLint is a **local, CPU-first semantic linter** for TypeScript, Angular, and NgRx. It catches naming and architectural anti-patterns that traditional AST-only linters cannot reliably detect — without cloud APIs, API keys, GPUs, or LLM hallucinations.

---

## Why Neither AST-Only Linters Nor LLM Chat Wrappers Are Enough

| Approach | Strengths | Where It Breaks Down |
| --- | --- | --- |
| **AST-only linters (ESLint)** | Fast, deterministic, zero cost, great at syntax & type checks | Blind to **meaning**. Cannot tell `this.cache.set()` (a `Map`) from `this.total.set()` (a Signal), `trackClickConversion()` from `handleButtonClick()`, or a presentational `PriceBadgeComponent` from a smart `CheckoutPageComponent` without brittle regexes and endless false positives. |
| **Cloud LLM chat / review bots** | Understands semantics | Slow, expensive, requires API keys, sends proprietary source code to third-party servers, non-deterministic across runs, and can hallucinate fake findings or prose. |
| **SemLint (AST + Local Single-Pass LoRA)** | Fast on CPU, 100% offline, deterministic, calibrated confidence, zero hallucinations | Scoped to well-defined binary semantic rules with verified extractors and blind evaluation gates. |

---

## Core Architecture: Two-Stage Pipeline

SemLint splits every lint run into a **deterministic AST stage** and a **single-pass local scoring stage**:

```text
Source files (.ts, .tsx, .mts, .cts, .html)
  │
  ▼
1. File Discovery & Optional Git Diff Filtering (--diff [ref])
  │
  ▼
2. AST Parsing (@typescript-eslint/parser + @angular-eslint/template-parser)
   ├─ Parses .ts files AND inline @Component({ template }) with exact line/col mapping
   └─ Builds inline ignore map (semlint-disable-next-line / disable-line / disable / enable)
  │
  ▼
3. Pure Per-Rule AST Extractors (sandbox-checked)
   ├─ Deterministically fast-skips obviously safe code (zero inference cost)
   └─ Emits normalized, compact snippets + exact source locations
  │
  ▼
4. Content-Addressed Raw Logit Cache (~/.cache/semlint/snippets-v1.json)
   ├─ Key: SHA256(baseModelSha256 + loraSha256 + promptTemplateHash + snippet)
   └─ Cache hits skip llama-server completely (ms warm runs; threshold changes never bust cache)
  │
  ▼
5. Single-Pass CPU Scoring (llama-server + gemma-3-270m-it Q8_0 + 1.83 MB F16 LoRAs)
   ├─ Groups uncached snippets by rule → hot-swaps each LoRA once + reuses KV prompt prefix
   ├─ Constrains 1-token output to "0" (PASS) and "1" (FAIL) via logit_bias
   └─ Computes exact raw logit margin: delta = log P("1") - log P("0")
  │
  ▼
6. Post-Quantization Calibration & Output
   ├─ confidence = sigmoid(delta / T)  (per-rule calibrated temperature T)
   ├─ Emits warning if confidence >= threshold (default: 0.85)
   └─ Formats as stylish, json, or sarif
```

---

## Key Technical Design Decisions

### 1. Deterministic AST Extraction First

The model never reads whole raw source files. Each rule defines a pure, side-effect-free `extractor.ts` that:
- Isolates only the construct that matters (e.g., an `effect()` callback, a normalized `(<event>) -> <handler>` pair, or a structured `@Component` dependency summary).
- Deterministically skips code that cannot violate the rule (e.g., presentational components with zero non-platform DI and no data calls, or pure `ngOnDestroy` cleanup methods).
- Preserves exact 1-based line and 0-based column `loc` coordinates — including for inline `@Component({ template })` strings inside `.ts` files.

### 2. Shared Tiny Base Model + Per-Rule 1.83 MB LoRA Adapters

Instead of shipping a separate multi-hundred-MB model per rule, SemLint shares a single base model across all rules:
- **Base model:** `gemma-3-270m-it` (`Q8_0`, 279 MiB, downloaded once and SHA256-verified).
- **Per-rule adapter:** One rank-4 F16 `.gguf` LoRA (~1.83 MB) per rule, hosted on GitHub Releases and SHA256-verified.

At lint time, SemLint starts a single local `llama-server` process on an ephemeral `127.0.0.1` port, loads only the adapters needed for uncached snippets, and processes snippets **grouped by rule**:
- Each adapter activates via the request `lora` field without restarting the server.
- Because every snippet for a rule shares the exact same `promptTemplate` prefix, `cache_prompt: true` reuses the KV cache for the instructions across the entire batch.

### 3. Single-Pass Constrained Logit Scoring (Zero Hallucinations)

SemLint **never generates free-form text**. For each snippet, it formats the Gemma 3 instruction turn:

```text
<start_of_turn>user
{promptTemplate}

{normalizedSnippet}<end_of_turn>
<start_of_turn>model
```

Then it runs a **single forward pass** (`n_predict: 1`) with `logit_bias` forcing probability mass onto exactly two decision tokens:
- `"0"` (token ID `236771`) → **PASS**
- `"1"` (token ID `236770`) → **FAIL**

From the returned probabilities, SemLint computes the exact logit margin:

$$\Delta = \log P(\text{"1"}) - \log P(\text{"0"})$$

Warning messages are static, human-authored strings in `rule.json`. The model only decides *whether* and *how confidently* a snippet matches the rule — it can never invent a warning message or cite a non-existent line number.

### 4. Deterministic CPU Precision & Post-Quantization Temperature Scaling

Small quantized models can lose calibration accuracy if KV cache quantization or flash-attention approximations perturb logits. SemLint runs `llama-server` with strict deterministic CPU flags:

```text
-ngl 0 -c 2048 --parallel 1 --swa-full -ctk f32 -ctv f32 -fa off
```

During the release pipeline, each rule's exported F16 LoRA is evaluated on the **actual `Q8_0` CPU `llama-server`** against an internal 15% validation split to fit a scalar temperature $T > 0$ that minimizes Negative Log-Likelihood (NLL). At runtime:

$$P(\text{FAIL}) = \sigma\!\left(\frac{\Delta}{T}\right) = \frac{1}{1 + e^{-\Delta / T}}$$

Because `T` is calibrated post-quantization on the exact inference engine users run, a threshold like `0.85` corresponds to a genuinely high-precision confidence cutoff across rules.

### 5. Content-Addressed Caching & Git Diff Mode

- **Raw delta cache:** `~/.cache/semlint/snippets-v1.json` (up to 20,000 entries, LRU-evicted) stores the raw logit margin $\Delta$, keyed by `SHA256(baseModelSha256, loraSha256, promptTemplateHash, normalizedSnippet)`.
  - Editing unrelated lines or comments in a file does not invalidate unchanged snippets.
  - Adjusting `--threshold` applies instantly from cache without re-running inference.
  - Updating a rule's LoRA adapter or `promptTemplate` invalidates only that rule's cache entries.
- **Diff mode (`--diff [ref]`):** Extracts snippets only from changed files and filters to snippets whose `loc` overlaps git diff hunks — ideal for fast CI pull-request checks.

---

## Training, Verification & Quality Gate

Every rule shipped on `main` goes through a strict, reproducible pipeline before release:

1. **Seed Review & Guardrails:** Maintainers inspect the contributor's `extractor.ts`, `RUBRIC.md`, `train.jsonl` (30–60 seeds), and `eval.jsonl` (100–150 human cases) on `staging`.
2. **Contrastive Expansion:** Seeds are expanded across diverse domains with matched PASS/FAIL length distributions and hard negatives (30%+), then filtered through the rule's own `extractor.ts`. `eval.jsonl` stays strictly untouched and blind.
3. **Sandboxed Training (`--network none --read-only --cap-drop ALL`):**
   - Verifies zero snippet overlap with blind `eval.jsonl`.
   - Splits expanded data by parent `seed_id` (85% train / 15% calibration validation) to prevent seed leakage.
   - Fine-tunes rank-4 LoRA on `google/gemma-3-270m-it` with decision-token-only loss masking and exports an F16 `.gguf` adapter.
   - Calibrates scalar `temperature` on CPU `llama-server` (`Q8_0`).
4. **Three-Layer Verification Gate:**
   - **Blind `eval.jsonl` gate:** Must achieve **`>= 95%` precision** at `defaultThreshold` (`0.85`) and **`F0.5 >= 0.85`** on CPU `Q8_0`.
   - **Real-world OSS benchmark:** Audited on large open-source Angular/NgRx repositories (`angular/angular` `adev`, `ngrx/platform`, `spartan-ng/spartan`, `super-productivity`) to catch structural false positives.
   - **Independent blind holdout:** Evaluated on fresh, domain-disjoint code never seen during training or rule authoring.
5. **Verified Release & Lockstep Promotion:** The `.f16.gguf` adapter and full provenance `manifest.json` are attached to a GitHub Release, and `rule.json` is promoted to `main` with its SHA256 hash.

---

## Security, Privacy & Integrity

- **100% local execution:** Once the base model, `llama-server` binary, and rule `.gguf` adapters are cached locally, SemLint makes **zero network requests**. Source code never leaves your machine or CI runner.
- **Cryptographic verification:** Both `gemma-3-270m-it-Q8_0.gguf` and every per-rule `.gguf` adapter are verified against pinned SHA256 hashes before loading. Downloads fail fast on any mismatch.
- **Sandboxed extractors:** Every `extractor.ts` is statically verified to have no filesystem, network, process, or dynamic code execution access (`packages/core/src/guardrails.ts`).
- **Explicit Gemma Terms consent:** On first model download, SemLint prompts once to accept the [Gemma Terms of Use](../GEMMA_TERMS.md) (or accepts `--accept-gemma-terms` / `SEMLINT_ACCEPT_GEMMA_TERMS=1` in CI).

---

## Performance & Platform Support

- **Supported platforms (CPU-only, no GPU required):** macOS (`arm64`, `x64`), Linux (`x64`, `arm64`), and Windows (`x64`, `arm64`).
- **Per-snippet latency:** ~20–50 ms per uncached snippet on modern CPUs.
- **Cold vs. warm runs:** Multi-thousand-file Angular repos typically scan in ~15–75 seconds cold; warm runs and `--diff` PR checks finish in milliseconds to a few seconds.
- **Environment variables:**
  - `SEMLINT_CACHE_DIR` — override cache directory (default: `$XDG_CACHE_HOME/semlint` or `~/.cache/semlint`).
  - `SEMLINT_LLAMA_SERVER_PATH` — use a pre-installed `llama-server` binary.
  - `SEMLINT_ACCEPT_GEMMA_TERMS=1` — non-interactive Gemma Terms acceptance for CI.
