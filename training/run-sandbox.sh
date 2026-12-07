#!/usr/bin/env bash
set -euo pipefail

# Hardened sandboxed training & evaluation runner for SemLint on DGX Spark.
# Enforces: --network none, --read-only rootfs, --cap-drop ALL, --security-opt no-new-privileges,
# non-root UID/GID, strictly read-only repo & model mounts, and a single writable /out volume.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

IMAGE="${SEMLINT_SANDBOX_IMAGE:-semlint-sandbox:latest}"
HF_BASE_DEFAULT="$(ls -d "${HOME}/.cache/huggingface/hub/models--google--gemma-3-270m-it/snapshots/"* 2>/dev/null | head -n 1 || true)"
HF_BASE="${SEMLINT_HF_BASE:-$HF_BASE_DEFAULT}"
GGUF_BASE="${SEMLINT_GGUF_BASE:-${HOME}/.cache/semlint/models/gemma-3-270m-it-Q8_0.gguf}"
LLAMA_CPP_DIR="${SEMLINT_LLAMA_CPP_DIR:-${HOME}/Desktop/llama.cpp/llama.cpp-latest}"
LLAMA_SERVER_REL="${SEMLINT_LLAMA_SERVER_REL:-build/bin/llama-server}"
TEACHER_GGUF="${SEMLINT_TEACHER_GGUF:-}"

usage() {
  cat <<EOF
Usage: $0 --rule <namespace/rule-name> [--train-data <jsonl>] [--teacher-gguf <path>] [--out-dir <dir>] [extra train_and_eval.py args...]

Examples:
  # Train directly on train.jsonl seeds inside sandbox
  $0 --rule ngrx/action-as-event --epochs 12 --rank 4

  # Train on an expanded contrastive JSONL dataset inside sandbox (recommended)
  $0 --rule ngrx/action-as-event --train-data /path/to/expanded_train.jsonl --rank 4 --epochs 8
EOF
  exit 1
}

RULE_ID=""
TRAIN_DATA_HOST=""
OUT_DIR=""
EXTRA_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --rule)
      RULE_ID="$2"
      shift 2
      ;;
    --train-data)
      TRAIN_DATA_HOST="$2"
      shift 2
      ;;
    --teacher-gguf)
      TEACHER_GGUF="$2"
      shift 2
      ;;
    --out-dir)
      OUT_DIR="$2"
      shift 2
      ;;
    -h|--help)
      usage
      ;;
    *)
      EXTRA_ARGS+=("$1")
      shift
      ;;
  esac
done

[[ -n "$RULE_ID" ]] || usage
NAMESPACE="${RULE_ID%%/*}"
RULE_NAME="${RULE_ID#*/}"
RULE_REL="packages/${NAMESPACE}/src/rules/${RULE_NAME}"

if [[ ! -d "${REPO_ROOT}/${RULE_REL}" ]]; then
  echo "Error: Rule directory not found: ${REPO_ROOT}/${RULE_REL}" >&2
  exit 1
fi
if [[ -z "$HF_BASE" || ! -d "$HF_BASE" ]]; then
  echo "Error: HF base model snapshot not found. Set SEMLINT_HF_BASE." >&2
  exit 1
fi
if [[ ! -f "$GGUF_BASE" ]]; then
  echo "Error: Q8_0 GGUF base model not found at $GGUF_BASE. Set SEMLINT_GGUF_BASE." >&2
  exit 1
fi
if [[ ! -x "${LLAMA_CPP_DIR}/${LLAMA_SERVER_REL}" ]]; then
  echo "Error: llama-server not found at ${LLAMA_CPP_DIR}/${LLAMA_SERVER_REL}. Set SEMLINT_LLAMA_CPP_DIR." >&2
  exit 1
fi

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "[sandbox] Building Docker image $IMAGE..."
  docker build -t "$IMAGE" -f "${SCRIPT_DIR}/Dockerfile" "${SCRIPT_DIR}"
fi

TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"
SLUG="${RULE_ID//\//-}"
OUT_DIR="${OUT_DIR:-${SCRIPT_DIR}/runs/${SLUG}-${TIMESTAMP}}"
mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"

DOCKER_MOUNTS=(
  -v "${REPO_ROOT}:/workspace:ro"
  -v "${GGUF_BASE}:/models/base.gguf:ro"
  -v "${LLAMA_CPP_DIR}:/opt/llama.cpp:ro"
  -v "${OUT_DIR}:/out:rw"
)

# If HF_BASE is a Hugging Face hub snapshot (uses relative ../../blobs symlinks), mount the parent repo dir
if [[ "$(basename "$(dirname "$HF_BASE")")" == "snapshots" ]]; then
  HF_REPO_ROOT="$(dirname "$(dirname "$HF_BASE")")"
  HF_SNAP_NAME="$(basename "$HF_BASE")"
  DOCKER_MOUNTS+=(-v "${HF_REPO_ROOT}:/models/hf-repo:ro")
  CONTAINER_HF_BASE="/models/hf-repo/snapshots/${HF_SNAP_NAME}"
else
  DOCKER_MOUNTS+=(-v "${HF_BASE}:/models/hf-base:ro")
  CONTAINER_HF_BASE="/models/hf-base"
fi

TRAIN_DATA_ARG=()
if [[ -n "$TRAIN_DATA_HOST" ]]; then
  if [[ ! -f "$TRAIN_DATA_HOST" ]]; then
    echo "Error: --train-data file not found: $TRAIN_DATA_HOST" >&2
    exit 1
  fi
  TRAIN_DATA_ABS="$(cd "$(dirname "$TRAIN_DATA_HOST")" && pwd)/$(basename "$TRAIN_DATA_HOST")"
  DOCKER_MOUNTS+=(-v "${TRAIN_DATA_ABS}:/models/train_data.jsonl:ro")
  TRAIN_DATA_ARG=(--train-data /models/train_data.jsonl)
elif [[ -n "$TEACHER_GGUF" ]]; then
  if [[ ! -f "$TEACHER_GGUF" ]]; then
    echo "Error: Teacher GGUF not found: $TEACHER_GGUF" >&2
    exit 1
  fi
  DOCKER_MOUNTS+=(-v "${TEACHER_GGUF}:/models/teacher.gguf:ro")

  echo "[sandbox] Phase 1/2: Running local teacher synthetic expansion inside --network=none container..."
  docker run --rm \
    --gpus all \
    --network none \
    --read-only \
    --cap-drop ALL \
    --security-opt no-new-privileges \
    --user "$(id -u):$(id -g)" \
    --tmpfs /tmp:rw,size=2g \
    -e HOME=/tmp \
    -e HF_HUB_OFFLINE=1 \
    -e TRANSFORMERS_OFFLINE=1 \
    "${DOCKER_MOUNTS[@]}" \
    "$IMAGE" \
    python3 /workspace/training/expand_data.py \
      --rule-dir "/workspace/${RULE_REL}" \
      --teacher-gguf /models/teacher.gguf \
      --llama-server "/opt/llama.cpp/${LLAMA_SERVER_REL}" \
      --out /out/expanded_train.jsonl

  TRAIN_DATA_ARG=(--train-data /out/expanded_train.jsonl)
fi

echo "[sandbox] Running LoRA training, F16 GGUF export, Q8_0 calibration & blind eval gate inside --network=none container..."
docker run --rm \
  --gpus all \
  --network none \
  --read-only \
  --cap-drop ALL \
  --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" \
  --tmpfs /tmp:rw,size=2g \
  -e HOME=/tmp \
  -e PYTHONUNBUFFERED=1 \
  -e HF_HUB_OFFLINE=1 \
  -e TRANSFORMERS_OFFLINE=1 \
  "${DOCKER_MOUNTS[@]}" \
  "$IMAGE" \
  python3 /workspace/training/train_and_eval.py \
    --rule-dir "/workspace/${RULE_REL}" \
    "${TRAIN_DATA_ARG[@]}" \
    --hf-base-model "${CONTAINER_HF_BASE}" \
    --gguf-base-model /models/base.gguf \
    --llama-cpp-dir /opt/llama.cpp \
    --llama-server "/opt/llama.cpp/${LLAMA_SERVER_REL}" \
    --out-dir /out \
    "${EXTRA_ARGS[@]}"

echo "[sandbox] Done! Artifacts written to: $OUT_DIR"
