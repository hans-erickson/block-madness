# Block Madness

A web-based game in the Breakout genre with its own unique mechanics.

## Build

Requires Podman. All tooling runs inside a container:

```bash
./build.sh             # builds the image (first run only), then the project
./build.sh --rebuild   # force-rebuild the image
./build.sh npm test    # run any command inside the build container
```

## Run

```bash
./run.sh               # dev server on http://localhost:5173 (PORT=... to change)
./run.sh shell         # interactive shell in the container
```

Project docs (spec, design, plan, status) are tracked separately in `~/agentic/projects/block-madness`.
