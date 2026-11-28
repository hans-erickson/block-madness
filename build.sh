#!/usr/bin/env bash
# Build Block Madness inside a Podman container.
#   ./build.sh            build the image if missing, then build the project
#   ./build.sh --rebuild  force a rebuild of the image first
#   ./build.sh <cmd...>   run an arbitrary command in the container (e.g. ./build.sh npm test)
set -euo pipefail

IMAGE="${BLOCK_MADNESS_IMAGE:-localhost/block-madness-build:latest}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "${1:-}" == "--rebuild" ]]; then
  shift
  podman build -t "$IMAGE" -f "$ROOT/Containerfile" "$ROOT"
elif ! podman image exists "$IMAGE"; then
  echo ">> Image $IMAGE not found; building it..."
  podman build -t "$IMAGE" -f "$ROOT/Containerfile" "$ROOT"
fi

run() {
  # --userns=keep-id: files created in the mount are owned by the invoking user.
  podman run --rm --userns=keep-id -v "$ROOT:/work:Z" -w /work \
    -e npm_config_cache=/work/.npm-cache "$IMAGE" "$@"
}

if [[ $# -gt 0 ]]; then
  run "$@"
  exit
fi

if [[ ! -f "$ROOT/package.json" ]]; then
  echo ">> No package.json yet; nothing to build. (Image $IMAGE is ready.)"
  exit 0
fi

if [[ -f "$ROOT/package-lock.json" ]]; then
  run npm ci
else
  run npm install
fi
run npm run build
