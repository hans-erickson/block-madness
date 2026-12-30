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

The 50-level campaign is generated from `tools/levels-src.py`; `tools/tune-levels.py` re-tunes HP and stars with the solver. It is frozen: no more tuning, and broken solutions are re-recorded, not redesigned.

The new chapters campaign (15 chapters of 10, built chapter by chapter; chapters 1–14, levels 001–140, are built so far, and 15 *Total Madness* is next) lives in `src/levels/campaign/NNN.json`:

```bash
./build.sh npm run report -- campaign            # level report: aim spread, watch time, design flags
./build.sh npm run report -- --preview-only     # pieces that only concept levels have: check before deleting one
./build.sh npx tsx tools/tune-set.ts 001 002     # tune HP to the clear-rate trend within the HP floors, solve, set stars; prints the meter rate
./build.sh npm run solve -- 010 --dir campaign   # re-solve one level (and its gem, if it has one)
```

Helpers for looking closely at one level (events, trapped balls, closed rooms, screenshots) are in [`tools/lab/`](tools/lab/README.md).

Every level meets the HP floors in `src/levels/floors.ts` (mean HP, share of 1-HP blocks, and element and mega
blocks of at least max(3, chapter) HP; both floors stop rising at 9). A `floor-bound` level from `tune-set` needs more headroom (`lowestRow`,
`volley`). Gems must pass `easy-gem` (random play takes them in at most 10% of games) and `gem-sight` (no straight
line from the launch line). Angled steel is written `◣ ◢ ◤ ◥` (the solid corner).
With HP in front it is a breakable half block (`5◣`), and two that fit together share a cell (`5◣3◥`); a letter in front gives it an effect, as for whole blocks (`f5◣`). Steel halves have effects too (`#f◣`, `#i◣`, `#w◣`, `#l◣`, `U◣`),
and steel can share a cell with a half that breaks (`5◣◥`).
Angled one-way gates are `↗ ↖ ↘ ↙`, the way they let balls go.

## Run

```bash
./run.sh               # dev server on http://localhost:5173 (PORT=... to change)
./run.sh campaign      # the new chapters campaign instead (separate save, all built levels open)
./run.sh preview       # the concept preview levels instead
./run.sh hex           # Hex Madness: levels of hexagonal blocks
./run.sh fx            # the effects viewer instead (←/→ step, Space replays, L lists every effect (filter by "planned", "idea", or "chapter 7"), P ball paths)
./run.sh edit          # the level editor (see below)
./run.sh shell         # interactive shell in the container
./run.sh --no-reload campaign      # any mode without live reload: play while files change, and refresh by hand
./run.sh --no-dev-tools campaign   # any mode without snapshots and notes (they are on by default)
```

### Dev boards

Open these on the dev server: `?level=showcase` and `?level=showcase2` (every mechanic),
`?level=tornado` (shoot up the gates into the empty room: balls trapped there for 8 s call the
tornado). Add `&midnight=1` to any of them for Midnight.

### Level editor

```sh
./run.sh edit          # the level editor on http://localhost:5173
```

Choose a piece on the left and paint it on the board; click anything on the board to edit it on the right. With nothing selected, the right side has
the level's own settings. Only what matters for the piece at hand is shown, and switches and portals are picked from lists that say what is on them.
Problems are listed at the bottom right; click one to go to it. **Play** tries the level, and **Save** writes a draft to `snapshots/levels/` (never to
`src/levels/`). **Open** has the concept levels, the campaign, and saved drafts. Press `?` for the keys. It isn't part of the production build.

### Snapshots and play-test notes

These are development tools: on by default, off with `./run.sh --no-dev-tools …` (or
`VITE_DEV_TOOLS=0` for a build).

Press **S** at any time while playing, also after the level is cleared or failed (or **Save snapshot**
on the pause or results screen), to save the exact game state. With the dev server it lands in `snapshots/<time>-<level>.json` (gitignored); a built game
downloads the file instead. A snapshot holds the level as played and every input since it started,
each stamped with its simulation step, so replaying it rebuilds the state exactly.

Press **N** (or **Note** on the pause or results screen) to write a note about the level. The game
pauses and takes a snapshot of that moment; **Done** (Ctrl+Enter) saves the note with it, **Cancel**
(Esc) discards it. The dev server writes `snapshots/<time>-<level>.json` with the note inside, plus
`snapshots/<time>-<level>.txt`: the level, shot, and phase, then the note. Notes that have been dealt
with move to `snapshots/done/`; `?snapshot=` and `npm run snapshot` look there too.

```bash
# open it in the game, paused, even when the level had ended (dev server)
#   http://localhost:5173/?snapshot=<name>.json
./build.sh npm run snapshot -- <name> [--seconds 60]   # replay it, then run on: does the shot ever end?
```

Project docs (spec, design, plan, status) are tracked separately in `~/agentic/projects/block-madness`.

## License

Copyright (C) 2026 Hans Erickson

This program is free software: you can redistribute it and/or modify it under the terms of the GNU
General Public License as published by the Free Software Foundation, either version 3 of the License,
or (at your option) any later version. It is distributed in the hope that it will be useful, but
WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR
PURPOSE. See [LICENSE](LICENSE) for the full text.
