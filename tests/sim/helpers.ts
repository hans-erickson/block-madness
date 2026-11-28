import { loadLevel } from '../../src/sim/level';
import { CELL, COLS, type Level } from '../../src/sim/types';

/** Build a level from rows (top→bottom) with sensible defaults. */
/** Rows shorter than COLS are padded with empty cells on the right. */
export function lvl(rows: string[], opts: Record<string, unknown> = {}): Level {
  const pad = (r: string) => {
    const t = r.trim().split(/\s+/);
    while (t.length < COLS) t.push('.');
    return t.join(' ');
  };
  return loadLevel({
    id: 'test', name: 'test', seed: 1, volley: 1, stars: { three: 5, two: 10 }, lowestRow: 4,
    ...opts, rows: rows.map(pad),
  });
}

/** x of the centre of column c. */
export const X = (c: number) => c * CELL + CELL / 2;

export const UP = { x: 0, y: -1 };
/** Unit direction from angle in degrees above horizontal (test-only; uses Math.cos). */
export const dirDeg = (d: number) => ({ x: Math.cos((d * Math.PI) / 180), y: -Math.sin((d * Math.PI) / 180) });

import { Rules } from '../../src/sim/rules';
import type { GameEvent, World } from '../../src/sim/types';

/** Apply `amount` ball damage to (r, c) through the rules pipeline; returns emitted events. */
export function hit(w: World, r: number, c: number, amount = 1): GameEvent[] {
  const ev: GameEvent[] = [];
  const rules = new Rules(w, ev);
  rules.damage(r, c, amount, 'ball');
  rules.drain();
  return ev;
}
export const hpAt = (w: World, r: number, c: number): number | null => {
  const cell = w.grid[r]?.[c];
  return cell && cell.t === 'block' ? cell.hp : null;
};
