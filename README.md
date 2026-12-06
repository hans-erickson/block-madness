# Block Madness

An aim-and-shoot brick-breaker for the browser: pull back the launcher, fire a volley of balls, and
break every block before the rows reach the bottom — while spiders, spinners, portals and madness
get in the way.

## Build

Requires Podman. All tooling runs inside a container:

```bash
./build.sh             # builds the image (first run only), then the project
./build.sh --rebuild   # force-rebuild the image
./build.sh npm test    # run any command inside the build container
```

## Test

```bash
./build.sh npm test          # Vitest: simulation rules, determinism, level solutions
./build.sh npm run test:e2e  # Playwright smoke tests (desktop mouse + mobile touch)
./build.sh npm run solve -- 07   # re-solve a level (writes src/levels/07.solution.json)
./build.sh npm run size      # dist/ size budget
./build.sh npm run perf      # fps with 100 balls (?level=stress)
```

Levels are generated from `tools/levels-src.py`; `tools/tune-levels.py` re-tunes HP and stars with the solver.

## Run

```bash
./run.sh               # dev server on http://localhost:5173 (PORT=... to change)
./run.sh shell         # interactive shell in the container
```

Project docs (spec, design, plan, status) are tracked separately in `~/agentic/projects/block-madness`.

## License

Copyright (C) 2026 Hans Erickson

This program is free software: you can redistribute it and/or modify it under the terms of the GNU
General Public License as published by the Free Software Foundation, either version 3 of the License,
or (at your option) any later version. It is distributed in the hope that it will be useful, but
WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR
PURPOSE. See [LICENSE](LICENSE) for the full text.
