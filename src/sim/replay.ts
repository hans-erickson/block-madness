// Solution replays (DES-017).
import { hashWorld } from './hash';
import { canFireMutual, fire, fireMutual, recall, step } from './sim';
import type { GameEvent, Level, World } from './types';
import { createWorld } from './world';

export interface ShotInput {
  dir: [number, number];
  /** Fire the mutual reserve `atStep` steps after the shot was fired (DES-010). */
  mutual?: { atStep: number; dir: [number, number] };
}
/**
 * A recorded solution. `shots` is the fewest-shot clear found (it sets the stars); on a level with a gem,
 * `gemShots` is a clear that also takes the gem (REQ-074, DES-036). `sturdy` is the sturdy solver's clear
 * (REQ-040, DES-017): every shot still makes the clear when its aim is off by up to ±`drift`°; its length
 * sets the 3-star limit.
 */
export interface Solution { shots: ShotInput[]; gemShots?: ShotInput[]; sturdy?: { drift: number; shots: ShotInput[] } }

export interface ReplayResult {
  world: World;
  hashes: string[];
  outcome: World['phase'];
}

/** The player model's patience (DES-017): it lets a shot play out, up to 90 s. */
export const PATIENT = 90 * 240;

/**
 * Play one shot to resolution. `batch` groups steps as the game loop would (fast-forward).
 * With `auto`, an mutual reserve is fired by the fixed policy (DEC-014): once the first ball has
 * returned (and the volley has left), along `autoDir` (default the shot's direction); the moment is
 * recorded in `s.mutual` so the solution replays exactly.
 * The balls are recalled `recallAfter` steps into the shot, or as soon as Recall is offered if that is later:
 * by default at once, as recorded solutions expect; `PATIENT` is a player who lets shots play out.
 */
export function playShot(w: World, s: ShotInput, batch = 1, maxSteps = 240 * 120, auto = false, autoDir?: [number, number], onEvents?: (ev: GameEvent[]) => void, recallAfter = 0): void {
  fire(w, { x: s.dir[0], y: s.dir[1] });
  let n = 0;
  while (w.phase === 'flying' && n < maxSteps) {
    for (let i = 0; i < batch && w.phase === 'flying'; i++, n++) {
      const at = w.time - w.shotStart;
      if (s.mutual && at === s.mutual.atStep && canFireMutual(w)) fireMutual(w, { x: s.mutual.dir[0], y: s.mutual.dir[1] });
      else if (auto && !s.mutual && canFireMutual(w) && w.firstReturnX !== null && !w.balls.some((b) => b.state === 'queued')) {
        const d = autoDir ?? s.dir;
        s.mutual = { atStep: at, dir: d };
        fireMutual(w, { x: d[0], y: d[1] });
      }
      const ev = step(w);
      if (onEvents && ev.length) onEvents(ev);
      if (w.canRecall && w.time - w.shotStart >= recallAfter) recall(w);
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
