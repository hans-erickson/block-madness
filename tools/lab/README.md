# Lab: helpers for drafting and tuning levels

Small tools for looking closely at one level. They change nothing: they only read levels and snapshots, and screenshots go to `.shots/`
(gitignored). Solving, stars, HP tuning, and the level report are in `tools/` itself.

Run them in the container from the repo root. `<level>` is a concept level (`23`), a campaign level (`091`), or a path to a level file.

| Command (`./build.sh npx tsx tools/lab/…`) | Shows |
|---|---|
| `events.ts <level> [--games 6] [--seed 7]` | The player model's games: clears, each game's longest shot, and events per game |
| `endboard.ts <level> [--seed 7] [--after 6]` | One model game's board after N shots and at the end |
| `sweep.ts <level>... [--before 90,110] [--show push]` | All aims from 10° to 170°: how many set off each event, and the breaks per aim |
| `loops.ts <level> [--before 100,80,110]` | How long shots last, and where balls were trapped when a tornado came |
| `traps.ts <level> [--games 8]` | Where balls were when tornadoes came in model games, by the level file's row and column |
| `paths.ts <level> [--games 6] [--seed 7]` | The trapped ball's last bounces at each tornado, to find the loop it was in |
| `rooms.ts <level>` | The board and its closed rooms, to check that walls have no gaps |
| `slots.ts <level> --cols 1,7,13 [--shots 10] [--beam 12]` | For a level with several ways in: plays the same target column every shot, then searches for the best order of targets |
| `barrier.ts <level>... \| all [--games 20] [--row 11]` | The shot after which the main barrier has scrolled off, against the star limits (REQ-140); with `--games`, how many model games clear before that; `--row` if the guessed board row is wrong |
| `grid.ts <snapshot or level>` | A saved snapshot's board, or a level's start |
| `tune.ts <level> [--m 0.6,0.8,1] [--trials 40] [--write M]` | The model's clear rate, and the share of shots that needed a tornado, at each HP multiplier on two seeds; `--write` scales the level's HP (then solve and sturdy) |

| Command (`./build.sh node tools/lab/…`) | Shows |
|---|---|
| `shots.mjs <NN or NNN> <name> [ms,ms] [--fire deg]` | Screenshots of a level over time |
| `fxshots.mjs <name> "<part of the label>;ms,ms" ...` | Screenshots of effects viewer entries |

- Long runs split well: give `tune.ts` one seed and 10 `--trials` per process, run several at once, and average them.
- `--before` plays those aims first, so you can look at a later shot.
- Clear counts over 12 to 20 games swing widely with the seed. Compare on two seeds, or use `sweep.ts`, which has no randomness of its own.
- The board is printed close to the level file's tokens (`src/sim/level.ts`), top row first.
- `lib.ts` and `server.mjs` are shared parts. Screenshots use port 4191, so they don't meet a dev server on 5173.

`.tune-base/` stays gitignored for one-off scripts and output. A script that is needed a second time belongs here.
