// Solution replays (DES-017).
import { hashWorld } from './hash';
import { canFireInstant, fire, fireInstant, recall, step } from './sim';
import type { Level, World } from './types';
import { createWorld } from './world';

export interface ShotInput {
  dir: [number, number];
  /** Fire the instant reserve `atStep` steps after the shot was fired (DES-010). */
  instant?: { atStep: number; dir: [number, number] };
}
export interface Solution { shots: ShotInput[] }

export interface ReplayResult {
  world: World;
  hashes: string[];
  outcome: World['phase'];
}

/**
 * Play one shot to resolution. `batch` groups steps as the game loop would (fast-forward).
 * With `auto`, an instant reserve is fired by the fixed policy (DEC-014): once the first ball has
 * returned (and the volley has left), along `autoDir` (default the shot's direction); the moment is
 * recorded in `s.instant` so the solution replays exactly.
 */
export function playShot(w: World, s: ShotInput, batch = 1, maxSteps = 240 * 120, auto = false, autoDir?: [number, number]): void {
  fire(w, { x: s.dir[0], y: s.dir[1] });
  let n = 0;
  while (w.phase === 'flying' && n < maxSteps) {
    for (let i = 0; i < batch && w.phase === 'flying'; i++, n++) {
      const at = w.time - w.shotStart;
      if (s.instant && at === s.instant.atStep && canFireInstant(w)) fireInstant(w, { x: s.instant.dir[0], y: s.instant.dir[1] });
      else if (auto && !s.instant && canFireInstant(w) && w.firstReturnX !== null && !w.balls.some((b) => b.state === 'queued')) {
        const d = autoDir ?? s.dir;
        s.instant = { atStep: at, dir: d };
        fireInstant(w, { x: d[0], y: d[1] });
      }
      step(w);
      if (w.canRecall) recall(w);
    }
  }
}

export function replay(level: Level, sol: Solution, batch = 1): ReplayResult {
  const w = createWorld(level);
  const hashes: string[] = [];
  for (const s of sol.shots) {
    if (w.phase !== 'aiming') break;
    playShot(w, s, batch);
    hashes.push(hashWorld(w));
  }
  return { world: w, hashes, outcome: w.phase };
}
