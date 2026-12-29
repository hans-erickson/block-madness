// A level's main barrier and the shot it leaves on (REQ-140): once it has scrolled off, a clear earns one star at most.
import { breakableHp, isBreakable, type Cell, type Level } from '../src/sim/types';
import { createWorld } from '../src/sim/world';

/** Stops a ball that comes from below: steel, doors, and gates that don't point up. */
const stops = (c: Cell | null): boolean =>
  !!c && (c.t === 'door' || (c.t === 'gate' && !['up', 'ne', 'nw'].includes(c.dir)) || (c.t === 'block' && c.kind !== 'gem' && !isBreakable(c)));

/**
 * The board row where the main barrier starts, or null if no row looks like one: the most closed row (the higher of two alike) in which
 * at least 10 of 15 cells stop a ball from below, with at least half of the breakable HP above it. Fixed pieces go when they reach row 0,
 * so a row that starts at R is there for shots 1 to R. It is a guess: moving walls, fuse lines, and the back board don't count.
 */
export function barrierRow(level: Level): number | null {
  const { grid } = createWorld(level);
  const hp = grid.map((row) => row.reduce((s, c) => s + breakableHp(c), 0));
  const total = hp.reduce((a, b) => a + b, 0);
  let best: number | null = null, most = 9, above = 0;
  for (let r = grid.length - 1; r > 0; r--) {
    const n = grid[r].filter(stops).length;
    if (n > most && above >= total / 2) { best = r; most = n; }
    above += hp[r];
  }
  return best;
}
