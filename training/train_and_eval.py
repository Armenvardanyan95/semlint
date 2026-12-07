#!/usr/bin/env python3
"""
Sandboxed end-to-end LoRA training, F16 GGUF export, Q8_0 temperature calibration,
and blind eval.jsonl GGUF release gate for a SemLint rule.

Runs inside `--network none --read-only` container; writes all outputs to `--out-dir`.
"""
import argparse
import hashlib
import json
import math
import os
import random
import socket
import subprocess
import sys
import time
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from peft import LoraConfig, get_peft_model
from scipy.optimize import minimize_scalar
from transformers import AutoModelForCausalLM, AutoTokenizer

TOKEN_PASS_STR = "0"
TOKEN_FAIL_STR = "1"
TOKEN_PASS_ID = 236771
TOKEN_FAIL_ID = 236770


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def load_jsonl(path: Path):
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        rows.append(json.loads(line))
    return rows


def format_gemma3_prompt(prompt_template: str, snippet: str, with_bos: bool = True) -> str:
    body = f"<start_of_turn>user\n{prompt_template.strip()}\n\n{snippet}<end_of_turn>\n<start_of_turn>model\n"
    return f"<bos>{body}" if with_bos else body


def split_by_seed_group(rows, val_ratio: float = 0.15, seed: int = 42):
    """
    Stratified group split by `seed_id` so synthetic expansions of a seed never leak
    between training and internal validation/calibration.
    """
    rng = random.Random(seed)
    groups = defaultdict(list)
    for idx, r in enumerate(rows):
        gid = r.get("seed_id")
        if gid is None:
            gid = f"row-{idx}"
        groups[gid].append(r)

    # Stratify groups by majority label
    by_label = {0: [], 1: []}
    for gid, items in groups.items():
        avg = sum(int(x["label"]) for x in items) / len(items)
        by_label[1 if avg >= 0.5 else 0].append(gid)

    val_gids = set()
    for lbl in (0, 1):
        gids = by_label[lbl]
        rng.shuffle(gids)
        n_val = max(1, int(round(len(gids) * val_ratio))) if len(gids) >= 2 else 0
        val_gids.update(gids[:n_val])

    train_rows, val_rows = [], []
    for gid, items in groups.items():
        if gid in val_gids:
            val_rows.extend(items)
        else:
            train_rows.extend(items)

    rng.shuffle(train_rows)
    rng.shuffle(val_rows)
    return train_rows, val_rows


def sigmoid(x: float) -> float:
    x = max(-50.0, min(50.0, x))
    return 1.0 / (1.0 + math.exp(-x))


def fit_temperature(deltas, labels) -> float:
    """
    Fits scalar temperature T in [0.5, 10.0] minimizing binary cross-entropy NLL on Q8_0 logits
    with gentle log-temperature regularization toward T=1.0 so separable val splits don't collapse T -> 0.
    """
    d_arr = np.asarray(deltas, dtype=np.float64)
    y_arr = np.asarray(labels, dtype=np.float64)

    def objective(temp: float) -> float:
        scaled = np.clip(d_arr / temp, -50.0, 50.0)
        nll = float(np.mean(np.logaddexp(0.0, scaled) - y_arr * scaled))
        reg = 0.02 * (math.log(temp) ** 2)
        return nll + reg

    res = minimize_scalar(objective, bounds=(0.5, 10.0), method="bounded")
    return float(res.x)


def compute_metrics(rows, deltas, temperature: float, threshold: float):
    tp = fp = tn = fn = 0
    false_positives = []
    false_negatives = []
    probs = []

    for row, delta in zip(rows, deltas):
        p_fail = sigmoid(delta / temperature)
        probs.append(p_fail)
        pred = 1 if p_fail >= threshold else 0
        y = int(row["label"])
        if pred == 1 and y == 1:
            tp += 1
        elif pred == 1 and y == 0:
            fp += 1
            false_positives.append({
                "snippet": row["snippet"],
                "delta": round(delta, 4),
                "p_fail": round(p_fail, 4),
                "note": row.get("note", ""),
            })
        elif pred == 0 and y == 0:
            tn += 1
        else:
            fn += 1
            false_negatives.append({
                "snippet": row["snippet"],
                "delta": round(delta, 4),
                "p_fail": round(p_fail, 4),
                "note": row.get("note", ""),
            })

    precision = tp / (tp + fp) if (tp + fp) > 0 else 1.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0
    beta2 = 0.5 * 0.5
    f05 = ((1 + beta2) * precision * recall / (beta2 * precision + recall)) if (beta2 * precision + recall) > 0 else 0.0
    accuracy = (tp + tn) / max(1, len(rows))

    # 10-bin Expected Calibration Error (ECE)
    ece = 0.0
    n = len(rows)
    if n > 0:
        for b in range(10):
            lo, hi = b / 10.0, (b + 1) / 10.0
            idxs = [i for i, p in enumerate(probs) if (lo <= p < hi) or (b == 9 and p == 1.0)]
            if not idxs:
                continue
            avg_conf = sum(probs[i] for i in idxs) / len(idxs)
            avg_acc = sum(int(rows[i]["label"]) for i in idxs) / len(idxs)
            ece += (len(idxs) / n) * abs(avg_conf - avg_acc)

    return {
        "n": n,
        "threshold": threshold,
        "temperature": round(temperature, 4),
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "f05": round(f05, 4),
        "accuracy": round(accuracy, 4),
        "ece": round(ece, 4),
        "false_positives": false_positives,
        "false_negatives": false_negatives,
    }


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def score_with_llama_server(
    llama_server_bin: str,
    base_gguf: str,
    lora_gguf: str,
    prompt_template: str,
    datasets: dict,
):
    """
    Scores one or more datasets strictly on CPU (`-ngl 0`) in `llama-server` with exact
    runtime parity (`--swa-full -ctk f32 -ctv f32 -fa off`, equal +100 logit_bias).
    """
    port = find_free_port()
    base_url = f"http://127.0.0.1:{port}"
    env = os.environ.copy()
    lib_dir = str(Path(llama_server_bin).parent)
    env["LD_LIBRARY_PATH"] = f"{lib_dir}:{env.get('LD_LIBRARY_PATH', '')}"

    cmd = [
        llama_server_bin,
        "-m", base_gguf,
        "--host", "127.0.0.1",
        "--port", str(port),
        "-ngl", "0",
        "-c", "2048",
        "--parallel", "1",
        "--swa-full",
        "-ctk", "f32",
        "-ctv", "f32",
        "-fa", "off",
        "--lora", lora_gguf,
        "--lora-init-without-apply",
    ]

    log_path = Path("/tmp/llama_server_eval.log")
    log_file = open(log_path, "wb")
    proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=log_file, env=env)
    try:
        deadline = time.time() + 30.0
        healthy = False
        while time.time() < deadline:
            if proc.poll() is not None:
                log_file.flush()
                err = log_path.read_text(encoding="utf-8", errors="replace")
                raise RuntimeError(f"llama-server failed to start (code {proc.returncode}):\n{err[-1500:]}")
            try:
                with urllib.request.urlopen(f"{base_url}/health", timeout=2.0) as r:
                    if json.loads(r.read().decode())["status"] == "ok":
                        healthy = True
                        break
            except Exception:
                pass
            time.sleep(0.05)
        if not healthy:
            raise RuntimeError("Timed out waiting for llama-server /health")

        results = {}
        for split_name, rows in datasets.items():
            deltas = []
            t0 = time.time()
            for row in rows:
                prompt = format_gemma3_prompt(prompt_template, row["snippet"], with_bos=False)
                payload = json.dumps({
                    "prompt": prompt,
                    "n_predict": 1,
                    "cache_prompt": True,
                    "logit_bias": [[TOKEN_PASS_ID, 100.0], [TOKEN_FAIL_ID, 100.0]],
                    "samplers": ["temperature"],
                    "temperature": 1.0,
                    "n_probs": 2,
                    "post_sampling_probs": True,
                    "lora": [{"id": 0, "scale": 1.0}],
                }).encode("utf-8")
                req = urllib.request.Request(
                    f"{base_url}/completion",
                    data=payload,
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=60.0) as r:
                    resp = json.loads(r.read().decode("utf-8"))
                probs = {x["token"]: x["prob"] for x in resp["completion_probabilities"][0]["top_probs"]}
                p0 = max(probs[TOKEN_PASS_STR], 1e-38)
                p1 = max(probs[TOKEN_FAIL_STR], 1e-38)
                deltas.append(math.log(p1) - math.log(p0))
            dt = time.time() - t0
            print(f"[gguf-eval] Scored split '{split_name}' ({len(rows)} items) on CPU in {dt:.2f}s ({dt*1000/max(1,len(rows)):.1f} ms/item)")
            results[split_name] = deltas
        return results
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        log_file.close()


def collate_right_padded(batch, pad_token_id: int, device: str):
    """
    Right-pads variable-length prompt token IDs and returns (input_ids, attention_mask, last_indices, labels).
    Because causal self-attention at `last_idx` only attends to positions <= `last_idx`,
    right-padding is mathematically identical to batch_size=1 while running ~6-8x faster on GPU.
    """
    max_len = max(len(ids) for ids, _ in batch)
    bsz = len(batch)
    input_ids = torch.full((bsz, max_len), pad_token_id, dtype=torch.long, device=device)
    attn_mask = torch.zeros((bsz, max_len), dtype=torch.long, device=device)
    last_indices = torch.empty(bsz, dtype=torch.long, device=device)
    labels = torch.empty(bsz, dtype=torch.long, device=device)

    for i, (ids, y) in enumerate(batch):
        seq_len = len(ids)
        input_ids[i, :seq_len] = torch.tensor(ids, dtype=torch.long, device=device)
        attn_mask[i, :seq_len] = 1
        last_indices[i] = seq_len - 1
        labels[i] = y

    return input_ids, attn_mask, last_indices, labels


@torch.no_grad()
def eval_pytorch_val_loss(model, val_encoded, pad_token_id: int, device: str, batch_size: int = 16) -> float:
    model.eval()
    total_loss = 0.0
    total_n = 0
    for start in range(0, len(val_encoded), batch_size):
        chunk = val_encoded[start : start + batch_size]
        input_ids, attn_mask, last_indices, labels = collate_right_padded(chunk, pad_token_id, device)
        out = model(input_ids=input_ids, attention_mask=attn_mask)
        batch_idx = torch.arange(len(chunk), device=device)
        last_logits = out.logits[batch_idx, last_indices, :].float()
        deltas = last_logits[:, TOKEN_FAIL_ID] - last_logits[:, TOKEN_PASS_ID]
        loss = F.binary_cross_entropy_with_logits(deltas, labels.float(), reduction="sum")
        total_loss += loss.item()
        total_n += len(chunk)
    return total_loss / max(1, total_n)


def main():
    parser = argparse.ArgumentParser(description="SemLint sandboxed LoRA trainer + GGUF calibration & gate.")
    parser.add_argument("--rule-dir", required=True, help="Rule directory (read-only)")
    parser.add_argument("--train-data", default=None, help="Optional expanded JSONL path (defaults to <rule-dir>/train.jsonl)")
    parser.add_argument("--hf-base-model", required=True, help="Local HF google/gemma-3-270m-it directory")
    parser.add_argument("--gguf-base-model", required=True, help="Local gemma-3-270m-it-Q8_0.gguf path")
    parser.add_argument("--llama-cpp-dir", required=True, help="Path to llama.cpp repo containing convert_lora_to_gguf.py & gguf-py")
    parser.add_argument("--llama-server", required=True, help="Path to llama-server binary")
    parser.add_argument("--out-dir", required=True, help="Writable output directory for .gguf + manifest.json")
    parser.add_argument("--rank", type=int, default=4, choices=[4, 8, 16])
    parser.add_argument("--alpha", type=int, default=8)
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--label-smoothing", type=float, default=0.05)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--grad-accum", type=int, default=1)
    parser.add_argument("--val-ratio", type=float, default=0.15)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--min-precision", type=float, default=0.95)
    parser.add_argument("--min-f05", type=float, default=0.85)
    parser.add_argument("--eval-only-gguf", default=None, help="Skip training and calibrate/gate an existing .gguf adapter")
    args = parser.parse_args()

    t_start = time.time()
    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)

    rule_dir = Path(args.rule_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    rule_meta = json.loads((rule_dir / "rule.json").read_text(encoding="utf-8"))
    rule_id = rule_meta["id"]
    prompt_template = rule_meta["promptTemplate"]
    threshold = float(rule_meta["defaultThreshold"])

    train_path = Path(args.train_data) if args.train_data else (rule_dir / "train.jsonl")
    eval_path = rule_dir / "eval.jsonl"

    all_train_rows = load_jsonl(train_path)
    eval_rows = load_jsonl(eval_path)

    # Zero-leakage assertion between train/val and blind eval.jsonl
    eval_set = {r["snippet"].strip() for r in eval_rows}
    leaks = [r["snippet"] for r in all_train_rows if r["snippet"].strip() in eval_set]
    if leaks:
        raise RuntimeError(f"DATA LEAKAGE DETECTED: {len(leaks)} training snippet(s) appear in eval.jsonl! First: {leaks[0]!r}")

    train_rows, val_rows = split_by_seed_group(all_train_rows, val_ratio=args.val_ratio, seed=args.seed)
    print(f"[train] Rule={rule_id} | train={len(train_rows)}, internal_val={len(val_rows)}, blind_eval={len(eval_rows)}")

    slug = rule_id.replace("/", "-")
    gguf_path = Path(args.eval_only_gguf) if args.eval_only_gguf else (out_dir / f"{slug}.f16.gguf")
    best_epoch = 0
    best_val_loss = 0.0

    if not args.eval_only_gguf:
        # Load tokenizer & verify decision tokens
        tokenizer = AutoTokenizer.from_pretrained(args.hf_base_model, local_files_only=True)
        tok_0 = tokenizer.encode(TOKEN_PASS_STR, add_special_tokens=False)
        tok_1 = tokenizer.encode(TOKEN_FAIL_STR, add_special_tokens=False)
        assert tok_0 == [TOKEN_PASS_ID] and tok_1 == [TOKEN_FAIL_ID], f"Unexpected decision token IDs: {tok_0}, {tok_1}"

        device = "cuda" if torch.cuda.is_available() else "cpu"
        dtype = torch.bfloat16 if device == "cuda" else torch.float32
        print(f"[train] Loading base model on {device} ({dtype})...")

        base_model = AutoModelForCausalLM.from_pretrained(
            args.hf_base_model,
            dtype=dtype,
            device_map=device,
            local_files_only=True,
        )
        lora_cfg = LoraConfig(
            r=args.rank,
            lora_alpha=args.alpha,
            lora_dropout=0.05,
            bias="none",
            task_type="CAUSAL_LM",
            target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        )
        model = get_peft_model(base_model, lora_cfg)
        model.print_trainable_parameters()

        pad_id = tokenizer.pad_token_id if tokenizer.pad_token_id is not None else 0

        # Pre-tokenize train and val with prompt loss masking strictly on the binary decision token
        train_encoded = []
        for r in train_rows:
            prompt_str = format_gemma3_prompt(prompt_template, r["snippet"], with_bos=True)
            prompt_ids = tokenizer.encode(prompt_str, add_special_tokens=False)
            train_encoded.append((prompt_ids, int(r["label"])))

        val_encoded = []
        for r in val_rows:
            prompt_str = format_gemma3_prompt(prompt_template, r["snippet"], with_bos=True)
            prompt_ids = tokenizer.encode(prompt_str, add_special_tokens=False)
            val_encoded.append((prompt_ids, int(r["label"])))

        optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
        steps_per_epoch = max(1, math.ceil(math.ceil(len(train_encoded) / args.batch_size) / args.grad_accum))
        scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(
            optimizer, T_max=steps_per_epoch * args.epochs, eta_min=args.lr * 0.1
        )

        best_val_loss = float("inf")
        best_adapter_dir = out_dir / "peft_best"
        eps = args.label_smoothing

        for epoch in range(1, args.epochs + 1):
            model.train()
            random.shuffle(train_encoded)
            optimizer.zero_grad()
            epoch_loss = 0.0
            total_seen = 0
            batches = [train_encoded[i : i + args.batch_size] for i in range(0, len(train_encoded), args.batch_size)]

            for step_idx, chunk in enumerate(batches, start=1):
                input_ids, attn_mask, last_indices, labels = collate_right_padded(chunk, pad_id, device)
                out = model(input_ids=input_ids, attention_mask=attn_mask)
                batch_idx = torch.arange(len(chunk), device=device)
                last_logits = out.logits[batch_idx, last_indices, :].float()

                deltas = last_logits[:, TOKEN_FAIL_ID] - last_logits[:, TOKEN_PASS_ID]
                smooth_y = labels.float() * (1.0 - eps) + 0.5 * eps
                loss_bin = F.binary_cross_entropy_with_logits(deltas, smooth_y)

                target_toks = torch.where(
                    labels == 1,
                    torch.full_like(labels, TOKEN_FAIL_ID),
                    torch.full_like(labels, TOKEN_PASS_ID),
                )
                loss_ce = F.cross_entropy(last_logits, target_toks)
                combined = 0.85 * loss_bin + 0.15 * loss_ce
                (combined / args.grad_accum).backward()

                epoch_loss += combined.item() * len(chunk)
                total_seen += len(chunk)

                if step_idx % args.grad_accum == 0 or step_idx == len(batches):
                    torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                    optimizer.step()
                    scheduler.step()
                    optimizer.zero_grad()

            avg_train_loss = epoch_loss / max(1, total_seen)
            val_loss = (
                eval_pytorch_val_loss(model, val_encoded, pad_id, device, batch_size=max(8, args.batch_size))
                if val_encoded
                else avg_train_loss
            )
            marker = ""
            if val_loss < best_val_loss:
                best_val_loss = val_loss
                best_epoch = epoch
                model.save_pretrained(best_adapter_dir)
                marker = " *best*"
            print(f"  epoch {epoch:02d}/{args.epochs} | train_loss={avg_train_loss:.4f} | val_bce={val_loss:.4f}{marker}", flush=True)

        del model
        del base_model
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

        # Export best PEFT adapter to F16 GGUF via convert_lora_to_gguf.py
        llama_cpp_dir = Path(args.llama_cpp_dir)
        convert_env = os.environ.copy()
        convert_env["PYTHONPATH"] = f"{llama_cpp_dir / 'gguf-py'}:{convert_env.get('PYTHONPATH', '')}"
        print(f"[export] Converting best checkpoint (epoch {best_epoch}) to F16 GGUF -> {gguf_path}...")
        subprocess.run(
            [
                sys.executable,
                str(llama_cpp_dir / "convert_lora_to_gguf.py"),
                "--base", args.hf_base_model,
                "--outtype", "f16",
                "--outfile", str(gguf_path),
                str(best_adapter_dir),
            ],
            check=True,
            env=convert_env,
            stdout=subprocess.DEVNULL,
        )

    adapter_sha256 = sha256_file(gguf_path)
    adapter_size = gguf_path.stat().st_size
    base_gguf_sha256 = sha256_file(Path(args.gguf_base_model))
    print(f"[export] Using {gguf_path.name} ({adapter_size / (1024*1024):.2f} MB, SHA256={adapter_sha256})")

    # Score internal val + blind eval strictly on CPU llama-server Q8_0
    gguf_scores = score_with_llama_server(
        llama_server_bin=args.llama_server,
        base_gguf=args.gguf_base_model,
        lora_gguf=str(gguf_path),
        prompt_template=prompt_template,
        datasets={"val": val_rows, "eval": eval_rows},
    )

    # Fit temperature T on internal val split only (NEVER on eval.jsonl!)
    if val_rows:
        fitted_temp = fit_temperature(gguf_scores["val"], [int(r["label"]) for r in val_rows])
    else:
        fitted_temp = 1.0
    print(f"[calibrate] Fitted post-Q8_0 temperature T = {fitted_temp:.4f} (on internal val split, n={len(val_rows)})")

    val_metrics = compute_metrics(val_rows, gguf_scores["val"], fitted_temp, threshold) if val_rows else None
    eval_raw_metrics = compute_metrics(eval_rows, gguf_scores["eval"], 1.0, threshold)
    eval_cal_metrics = compute_metrics(eval_rows, gguf_scores["eval"], fitted_temp, threshold)

    gate_passed = (
        eval_cal_metrics["precision"] >= args.min_precision
        and eval_cal_metrics["f05"] >= args.min_f05
    )

    manifest = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "ruleId": rule_id,
        "ruleVersion": rule_meta["version"],
        "baseModel": {
            "id": rule_meta["baseModel"]["id"],
            "ggufSha256": base_gguf_sha256,
        },
        "adapter": {
            "filename": gguf_path.name,
            "sizeBytes": adapter_size,
            "sha256": adapter_sha256,
            "format": "F16",
        },
        "training": {
            "rank": args.rank,
            "alpha": args.alpha,
            "epochs": args.epochs,
            "bestEpoch": best_epoch,
            "bestValBce": round(best_val_loss, 4),
            "lr": args.lr,
            "labelSmoothing": args.label_smoothing,
            "gradAccum": args.grad_accum,
            "seed": args.seed,
            "trainCount": len(train_rows),
            "valCount": len(val_rows),
            "evalCount": len(eval_rows),
            "elapsedSeconds": round(time.time() - t_start, 2),
        },
        "calibration": {
            "temperature": round(fitted_temp, 4),
            "valMetrics": val_metrics,
        },
        "evalGate": {
            "passed": gate_passed,
            "minPrecision": args.min_precision,
            "minF05": args.min_f05,
            "calibratedMetrics": eval_cal_metrics,
            "uncalibratedMetrics": {
                k: v for k, v in eval_raw_metrics.items() if k not in ("false_positives", "false_negatives")
            },
        },
    }

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print("\n================ BLIND EVAL GATE SUMMARY ================")
    print(f"Rule:       {rule_id} (adapter {gguf_path.name}, {adapter_size/(1024*1024):.2f} MB)")
    print(f"Temp (T):   {fitted_temp:.4f} (threshold={threshold})")
    print(f"Uncalib:    precision={eval_raw_metrics['precision']:.4f} recall={eval_raw_metrics['recall']:.4f} f05={eval_raw_metrics['f05']:.4f} ece={eval_raw_metrics['ece']:.4f}")
    print(f"Calibrated: precision={eval_cal_metrics['precision']:.4f} recall={eval_cal_metrics['recall']:.4f} f05={eval_cal_metrics['f05']:.4f} ece={eval_cal_metrics['ece']:.4f}")
    print(f"Confusion:  TP={eval_cal_metrics['tp']} FP={eval_cal_metrics['fp']} TN={eval_cal_metrics['tn']} FN={eval_cal_metrics['fn']}")
    print(f"Gate:       {'PASS' if gate_passed else 'FAIL'} (requires precision >= {args.min_precision}, F0.5 >= {args.min_f05})")
    print(f"Manifest:   {manifest_path}")
    print("=========================================================")


if __name__ == "__main__":
    main()
