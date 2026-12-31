// The solvers' board score (DES-017): lower is better. Shared by tools/solve.ts and tools/sturdy.ts.
import { VISIBLE_ROWS, breakableHp, breakablesIn, isBreakable, type World } from '../src/sim/types';

/** HP and blocks left, danger near the red line, webs, and balls lost; a clear is best, a loss impossible. */
export function boardScore(w: World): number {
  if (w.phase === 'cleared') return -1e9;
  if (w.phase === 'failed') return Infinity;
  let hp = 0, lowest = VISIBLE_ROWS + 99, count = 0;
  w.grid.forEach((row, r) => row.forEach((c) => {
    if (isBreakable(c)) { hp += breakableHp(c); count += breakablesIn(c); lowest = Math.min(lowest, r); }
  }));
  // The other plane's blocks still count (REQ-067); only the front plane can reach the red line.
  for (const row of w.back?.grid ?? []) for (const c of row) if (isBreakable(c)) { hp += breakableHp(c); count += breakablesIn(c); }
  const danger = Math.max(0, 4 - lowest);
  return hp + count * 2 + danger * danger * 40 + (w.webs.length + (w.back?.webs.length ?? 0)) * 15 - (w.volley - w.captured) * 4;
}
