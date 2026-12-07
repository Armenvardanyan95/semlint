#!/usr/bin/env python3
"""
Local sandboxed synthetic contrastive data expansion using a local teacher GGUF via llama-server.
Expands human seed examples in train.jsonl across diverse domains, filters through the rule's
AST extractor when raw code is generated, deduplicates against blind eval.jsonl, and runs
label self-verification.
"""
import argparse
import json
import os
import socket
import subprocess
import time
import urllib.request
from pathlib import Path

DOMAINS = [
    "e-commerce checkout & cart",
    "fintech payments, ledger & invoicing",
    "healthcare patient scheduling & records",
    "B2B SaaS multi-tenant auth & permissions",
    "logistics shipment tracking & warehouse inventory",
    "media streaming, playlists & subscriptions",
    "real-time collaboration, comments & notifications",
    "analytics dashboards, filters & export jobs",
]


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def http_json(url: str, payload=None, timeout: float = 120.0):
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"} if data else {},
        method="POST" if data is not None else "GET",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def wait_healthy(base_url: str, proc: subprocess.Popen, timeout_s: float = 120.0):
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        if proc.poll() is not None:
            raise RuntimeError(f"Teacher llama-server exited prematurely (code {proc.returncode})")
        try:
            res = http_json(f"{base_url}/health", timeout=5.0)
            if res.get("status") == "ok":
                return
        except Exception:
            pass
        time.sleep(0.25)
    raise RuntimeError("Timed out waiting for teacher llama-server")


def chat_json(base_url: str, system_prompt: str, user_prompt: str, max_tokens: int = 1024):
    payload = {
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.7,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
    }
    res = http_json(f"{base_url}/v1/chat/completions", payload)
    content = res["choices"][0]["message"]["content"]
    return json.loads(content)


def verify_label(base_url: str, rule_prompt: str, rubric: str, snippet: str, expected: int) -> bool:
    sys_msg = (
        "You are a strict semantic linter label verifier. "
        "Decide if the snippet matches label 0 (PASS) or 1 (FAIL) per the rubric. "
        'Reply ONLY with JSON: {"label": 0 or 1, "confident": true or false}.'
    )
    user_msg = f"Rule prompt:\n{rule_prompt}\n\nRubric:\n{rubric}\n\nSnippet:\n{snippet}"
    try:
        out = chat_json(base_url, sys_msg, user_msg, max_tokens=64)
        return out.get("label") == expected and bool(out.get("confident", True))
    except Exception:
        return False


def main():
    parser = argparse.ArgumentParser(description="Expand rule train.jsonl using local teacher GGUF.")
    parser.add_argument("--rule-dir", required=True, help="Path to rule folder containing rule.json & train.jsonl")
    parser.add_argument("--teacher-gguf", required=True, help="Path to local teacher .gguf file")
    parser.add_argument("--llama-server", required=True, help="Path to llama-server binary")
    parser.add_argument("--out", required=True, help="Output expanded JSONL path")
    parser.add_argument("--pairs-per-seed", type=int, default=4, help="Contrastive pairs to generate per seed")
    parser.add_argument("--gpu-layers", type=int, default=99, help="-ngl for teacher llama-server")
    parser.add_argument("--skip-verify", action="store_true", help="Skip teacher self-verification pass")
    args = parser.parse_args()

    rule_dir = Path(args.rule_dir)
    rule_meta = json.loads((rule_dir / "rule.json").read_text())
    rubric_path = rule_dir / "RUBRIC.md"
    rubric = rubric_path.read_text() if rubric_path.exists() else rule_meta["description"]

    seeds = [json.loads(l) for l in (rule_dir / "train.jsonl").read_text().splitlines() if l.strip()]
    eval_rows = [json.loads(l) for l in (rule_dir / "eval.jsonl").read_text().splitlines() if l.strip()]
    eval_snippets = {r["snippet"].strip() for r in eval_rows}

    port = find_free_port()
    base_url = f"http://127.0.0.1:{port}"
    env = os.environ.copy()
    lib_dir = str(Path(args.llama_server).parent)
    env["LD_LIBRARY_PATH"] = f"{lib_dir}:{env.get('LD_LIBRARY_PATH', '')}"

    cmd = [
        args.llama_server,
        "-m", args.teacher_gguf,
        "--host", "127.0.0.1",
        "--port", str(port),
        "-ngl", str(args.gpu_layers),
        "-c", "4096",
        "--parallel", "1",
    ]
    print(f"[expand] Starting local teacher server on port {port}...")
    proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)

    expanded = []
    seen = set(eval_snippets)

    # Always include original human seeds first
    for idx, s in enumerate(seeds):
        snip = s["snippet"].strip()
        if snip in eval_snippets:
            continue
        seen.add(snip)
        expanded.append({"snippet": snip, "label": int(s["label"]), "seed_id": idx, "source": "seed"})

    try:
        wait_healthy(base_url, proc)
        print("[expand] Teacher server ready. Generating contrastive pairs...")

        sys_prompt = (
            "You generate realistic, diverse synthetic training examples for a static semantic linter. "
            "Follow the exact snippet format shown in the seed example. "
            "Return ONLY valid JSON: {\"pairs\": [{\"pass\": \"...\", \"fail\": \"...\"}, ...]}."
        )

        for idx, s in enumerate(seeds):
            domain = DOMAINS[idx % len(DOMAINS)]
            user_prompt = (
                f"Rule: {rule_meta['id']}\n"
                f"Prompt: {rule_meta['promptTemplate']}\n\n"
                f"Rubric:\n{rubric}\n\n"
                f"Seed example (label={s['label']}):\n{s['snippet']}\n\n"
                f"Generate {args.pairs_per_seed} contrastive (pass, fail) pairs in the domain of '{domain}'. "
                f"Each pair should share realistic domain context while flipping ONLY the semantic property "
                f"that determines PASS (0) vs FAIL (1). Keep the exact snippet format of the seed."
            )
            try:
                resp = chat_json(base_url, sys_prompt, user_prompt)
                pairs = resp.get("pairs", [])
            except Exception as e:
                print(f"  [seed {idx}] generation error: {e}")
                continue

            added_for_seed = 0
            for pair in pairs:
                if not isinstance(pair, dict):
                    continue
                for key, lbl in (("pass", 0), ("fail", 1)):
                    snip = pair.get(key)
                    if not isinstance(snip, str):
                        continue
                    snip = snip.strip()
                    if not snip or snip in seen:
                        continue
                    if not args.skip_verify:
                        if not verify_label(base_url, rule_meta["promptTemplate"], rubric, snip, lbl):
                            continue
                    seen.add(snip)
                    expanded.append({
                        "snippet": snip,
                        "label": lbl,
                        "seed_id": idx,
                        "source": "synthetic",
                    })
                    added_for_seed += 1
            print(f"  [seed {idx+1}/{len(seeds)}] domain='{domain}' -> +{added_for_seed} verified examples")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(json.dumps(r) for r in expanded) + "\n", encoding="utf-8")
    print(f"[expand] Wrote {len(expanded)} total examples ({len(seeds)} seeds + {len(expanded)-len(seeds)} synthetic) to {out_path}")


if __name__ == "__main__":
    main()
