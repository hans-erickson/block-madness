// Rooms: flood-fills the open space of a level's start, with angled steel as triangles, and lists each closed room.
// Steel, doors, filters, and gates count as walls; breakable blocks and everything a ball flies through as open.
import { isBreakable, type Block } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { options, readLevel, showBoard } from './lib';

const w = createWorld(readLevel(options([]).pos[0], 'rooms.ts <level>'));
const N = 12; // samples across a cell
const PASS = new Set(['pickup', 'channel', 'portal', 'well', 'tunnel', 'laser']);
showBoard(w);
for (const [board, grid] of [['front', w.grid], ['back', w.back?.grid]] as const) {
  if (!grid) continue;
  const rows = grid.length, H = rows * N, W = grid[0].length * N;
  const solid = (i: number, j: number): boolean => { // i counts down from the top
    const c = grid[rows - 1 - Math.floor(i / N)][Math.floor(j / N)], x = ((j % N) + 0.5) / N, y = ((i % N) + 0.5) / N;
    if (!c || PASS.has(c.t)) return false;
    if (c.t !== 'block') return true;
    if (c.slope !== undefined) return ([c, c.other] as (Block | undefined)[]).some((h) => h && [y >= x, y >= 1 - x, y <= 1 - x, y <= x][h.slope!] && !isBreakable(h));
    return !isBreakable(c);
  };
  const seen = new Uint8Array(H * W);
  for (let s = 0; s < H * W; s++) {
    if (seen[s] || solid(Math.floor(s / W), s % W)) continue;
    const queue = [s]; seen[s] = 1;
    let bottom = 0;
    for (let q = 0; q < queue.length; q++) {
      const i = Math.floor(queue[q] / W), j = queue[q] % W;
      bottom = Math.max(bottom, i);
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]])
        if (a >= 0 && a < H && b >= 0 && b < W && !seen[a * W + b] && !solid(a, b)) { seen[a * W + b] = 1; queue.push(a * W + b); }
    }
    const row = rows - 1 - Math.floor(s / W / N), col = Math.floor((s % W) / N);
    console.log(`${board}: ${(queue.length / N / N).toFixed(1)} cells from row ${row}, column ${col}${bottom === H - 1 ? ' (open to the launcher)' : ' (closed)'}`);
  }
}
