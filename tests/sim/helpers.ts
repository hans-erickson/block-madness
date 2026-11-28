import { loadLevel } from '../../src/sim/level';
import type { Level } from '../../src/sim/types';

/** Build a level from rows (top→bottom) with sensible defaults. */
export function lvl(rows: string[], opts: Record<string, unknown> = {}): Level {
  return loadLevel({
    id: 'test', name: 'test', seed: 1, volley: 1, stars: { three: 5, two: 10 }, lowestRow: 4,
    rows, ...opts,
  });
}

export const UP = { x: 0, y: -1 };
/** Unit direction from angle in degrees above horizontal (test-only; uses Math.cos). */
export const dirDeg = (d: number) => ({ x: Math.cos((d * Math.PI) / 180), y: -Math.sin((d * Math.PI) / 180) });
