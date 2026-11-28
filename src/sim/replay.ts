// Solution replays (DES-017).
import { hashWorld } from './hash';
import { canFireSecondary, fire, fireSecondary, recall, step } from './sim';
import type { Level, World } from './types';
import { createWorld } from './world';

export interface ShotInput {
  dir: [number, number];
  /** Fire the secondary volley `atStep` steps after the primary shot was fired. */
  secondary?: { atStep: number; dir: [number, number] };
}
export interface Solution { shots: ShotInput[] }

export interface ReplayResult {
  world: World;
  hashes: string[];
  outcome: World['phase'];
}

/** Play one shot to resolution. `batch` groups steps as the game loop would (fast-forward). */
export function playShot(w: World, s: ShotInput, batch = 1, maxSteps = 240 * 120): void {
  fire(w, { x: s.dir[0], y: s.dir[1] });
  let n = 0;
  while (w.phase === 'flying' && n < maxSteps) {
    for (let i = 0; i < batch && w.phase === 'flying'; i++, n++) {
      if (s.secondary && w.time - w.shotStart === s.secondary.atStep && canFireSecondary(w))
        fireSecondary(w, { x: s.secondary.dir[0], y: s.secondary.dir[1] });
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
