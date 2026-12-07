# Thin sandbox image layered on top of local PyTorch/CUDA base image.
# Runs with `--network none --read-only --cap-drop ALL --security-opt no-new-privileges`.
ARG BASE_IMAGE=vllm/vllm-openai:latest
FROM ${BASE_IMAGE}

ENV DEBIAN_FRONTEND=noninteractive

# Install peft + scipy (small pure-Python/wheel packages) and Node.js 22 for running extractor.ts inside the sandbox
RUN uv pip install --system --no-cache peft scipy \
 && apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates xz-utils \
 && ARCH="$(dpkg --print-architecture)" \
 && NODE_ARCH="$( [ "$ARCH" = "arm64" ] && echo "arm64" || echo "x64" )" \
 && curl -fsSL "https://nodejs.org/dist/v22.14.0/node-v22.14.0-linux-${NODE_ARCH}.tar.xz" \
    | tar -xJ -C /usr/local --strip-components=1 \
 && apt-get purge -y curl xz-utils \
 && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/*

# Tokenizer & GGUF export deps (SentencePiece for Gemma 3, PyYAML for gguf-py)
RUN uv pip install --system --no-cache sentencepiece protobuf pyyaml

# Non-root sandbox user (matches typical UID 1000 on Linux hosts)
RUN useradd -m -u 1001 -s /bin/bash sandbox || true

WORKDIR /workspace
ENTRYPOINT []
CMD ["python3", "/workspace/training/train_and_eval.py", "--help"]
