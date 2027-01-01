#!/usr/bin/env bash
# Run the Block Madness container.
# Usage and options: ./run.sh --help
set -euo pipefail

usage() {
  cat <<'HELP'
Usage: ./run.sh [options] [mode | command...]

Runs Block Madness in its container, at http://localhost:5173 unless PORT is set.

Modes:
  (none)            the game, with the 50-level campaign
  campaign          the game, with the new chapters campaign (separate save, all levels unlocked)
  preview           the concept levels (separate save, all levels unlocked)
  hex               Hex Madness: levels of hexagonal blocks (separate save)
  fx                the effects viewer
  edit              the level editor: make or change any level, play it, save it as a draft in snapshots/levels/
  shell             an interactive shell in the container
  <command...>      any other command, run in the container

Options (before the mode, in any order):
  --no-reload       keep open pages as they are while files change; refresh by hand to see changes
  --dev-tools       turn on the development tools: snapshots (S), play-test notes (N), and performance reports
  --no-dev-tools    turn them off
  -h, --help        show this help

Performance (with the development tools on):
  Each shot's frame times are saved in snapshots/perf/. Add to the page's address:
    ?device=Tablet  name this browser in the reports; it remembers the name
    ?bench          run the benchmark, about a minute and a half
  Read them with: ./build.sh npx tsx tools/perf-report.ts [--bench] [--device NAME] [--level N]

Environment:
  PORT                  port to serve on (default 5173)
  DEV_TOOLS             1 or 0, as the options above (default 1)
  NO_RELOAD             1 or 0, as the option above (default 0)
  BLOCK_MADNESS_IMAGE   container image (default localhost/block-madness-build:latest)

Examples:
  ./run.sh preview
  ./run.sh --no-reload campaign
  PORT=5180 ./run.sh fx
HELP
}

IMAGE="${BLOCK_MADNESS_IMAGE:-localhost/block-madness-build:latest}"
PORT="${PORT:-5173}"
# Development tools are on by default for now; to make them opt-in, use 0 here and flip DEV_TOOLS in
# src/app/devtools.ts (REQ-078, REQ-080, REQ-081).
DEV_TOOLS="${DEV_TOOLS:-1}"
NO_RELOAD="${NO_RELOAD:-0}"
while [[ "${1:-}" == --* || "${1:-}" == -h ]]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --dev-tools) DEV_TOOLS=1 ;;
    --no-dev-tools) DEV_TOOLS=0 ;;
    --no-reload) NO_RELOAD=1 ;;
    *) echo "run.sh: unknown option $1 (see ./run.sh --help)" >&2; exit 2 ;;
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
elif [[ "${1:-}" == "edit" ]]; then
  [[ -d "$ROOT/node_modules" ]] || run npm install
  echo ">> Level editor on http://localhost:$PORT"
  run env VITE_EDIT=1 npm run dev -- --host 0.0.0.0 --port "$PORT"
elif [[ "${1:-}" == "preview" ]]; then
  [[ -d "$ROOT/node_modules" ]] || run npm install
  echo ">> Concept preview levels on http://localhost:$PORT"
  run env VITE_PREVIEW=1 npm run dev -- --host 0.0.0.0 --port "$PORT"
elif [[ "${1:-}" == "hex" ]]; then
  [[ -d "$ROOT/node_modules" ]] || run npm install
  echo ">> Hex Madness on http://localhost:$PORT"
  run env VITE_HEX=1 npm run dev -- --host 0.0.0.0 --port "$PORT"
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
