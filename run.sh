#!/usr/bin/env bash
# Run the Block Madness container.
#   ./run.sh              start the dev server (npm run dev) on http://localhost:$PORT,
#                         or an interactive shell if there is no package.json yet
#   ./run.sh fx           start the dev server with the effects viewer (REQ-053) instead of the game
#   ./run.sh preview      start the dev server with the concept preview levels (REQ-064) instead of
#                         the campaign (src/levels/preview/; separate save, all levels unlocked)
#   ./run.sh campaign     start the dev server with the new chapters campaign (REQ-072) instead of the
#                         50-level campaign (src/levels/campaign/; separate save, all built levels unlocked)
#   ./run.sh shell        interactive shell in the container
#   ./run.sh <cmd...>     run an arbitrary command in the container (port still published)
# A leading --dev-tools or --no-dev-tools turns the development tools (snapshots with S, play-test
# notes with N; REQ-078, REQ-080, REQ-081) on or off in any dev-server mode, e.g.
# `./run.sh --no-dev-tools campaign`. They are on by default for now (DEV_TOOLS=1); to make them
# opt-in, set the default below to 0 and flip DEV_TOOLS in src/app/devtools.ts.
# A leading --no-reload keeps open pages as they are while files change (refresh by hand to see the
# changes), so a level can be played while others are edited, e.g. `./run.sh --no-reload campaign`.
# Both kinds of flag can be combined, in any order.
# Env: PORT (default 5173), BLOCK_MADNESS_IMAGE, DEV_TOOLS (1 or 0), NO_RELOAD (1 or 0).
set -euo pipefail

IMAGE="${BLOCK_MADNESS_IMAGE:-localhost/block-madness-build:latest}"
PORT="${PORT:-5173}"
DEV_TOOLS="${DEV_TOOLS:-1}"
NO_RELOAD="${NO_RELOAD:-0}"
while [[ "${1:-}" == --* ]]; do
  case "$1" in
    --dev-tools) DEV_TOOLS=1 ;;
    --no-dev-tools) DEV_TOOLS=0 ;;
    --no-reload) NO_RELOAD=1 ;;
    *) echo "run.sh: unknown option $1" >&2; exit 2 ;;
  esac
  shift
done
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! podman image exists "$IMAGE"; then
  echo ">> Image $IMAGE not found; building it..."
  podman build -t "$IMAGE" -f "$ROOT/Containerfile" "$ROOT"
fi

TTY=()
[[ -t 0 && -t 1 ]] && TTY=(-it)

run() {
  podman run --rm "${TTY[@]}" --userns=keep-id -v "$ROOT:/work:Z" -w /work \
    -p "$PORT:$PORT" -e PORT="$PORT" -e npm_config_cache=/work/.npm-cache -e VITE_DEV_TOOLS="$DEV_TOOLS" -e NO_RELOAD="$NO_RELOAD" \
    "$IMAGE" "$@"
}

if [[ "${1:-}" == "shell" ]]; then
  run bash
elif [[ "${1:-}" == "fx" ]]; then
  [[ -d "$ROOT/node_modules" ]] || run npm install
  echo ">> Effects viewer on http://localhost:$PORT"
  run env VITE_FX=1 npm run dev -- --host 0.0.0.0 --port "$PORT"
elif [[ "${1:-}" == "preview" ]]; then
  [[ -d "$ROOT/node_modules" ]] || run npm install
  echo ">> Concept preview levels on http://localhost:$PORT"
  run env VITE_PREVIEW=1 npm run dev -- --host 0.0.0.0 --port "$PORT"
elif [[ "${1:-}" == "campaign" ]]; then
  [[ -d "$ROOT/node_modules" ]] || run npm install
  echo ">> Chapters campaign on http://localhost:$PORT"
  run env VITE_CAMPAIGN=1 npm run dev -- --host 0.0.0.0 --port "$PORT"
elif [[ $# -gt 0 ]]; then
  run "$@"
elif [[ -f "$ROOT/package.json" ]]; then
  [[ -d "$ROOT/node_modules" ]] || run npm install
  echo ">> Serving on http://localhost:$PORT"
  run npm run dev -- --host 0.0.0.0 --port "$PORT"
else
  echo ">> No package.json yet; opening a shell instead."
  run bash
fi
