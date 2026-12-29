// Where balls are when tornadoes come, in level-file coordinates (row index of the file, column), over model games.
import { isRescue } from '../../src/sim/flock';
import { Rng } from '../../src/sim/rng';
import { CELL } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { modelShot, options, readLevel } from './lib';

const { pos, opt } = options(['games']);
const L = readLevel(pos[0], 'traps.ts <level> [--games 8]');
const H = new Map<string, number>();
for (let g = 0; g < Number(opt.games ?? 8); g++) {
  const w = createWorld(L), rng = new Rng(7 + g);
  for (let s = 0; s < 14 && w.phase === 'aiming'; s++) {
    const shift = s; // rows advanced so far: one per shot (levels whose rows refill or stop are approximate)
    modelShot(w, rng, (ev) => { for (const e of ev) if (isRescue(e)) for (const b of w.balls) if (b.state === 'flying') {
      const gr = 19 - Math.floor(b.y / CELL), idx = L.rows.length - 1 - (gr + shift - L.lowestRow);
      const k = `${idx},${Math.floor(b.x / CELL)}`; H.set(k, (H.get(k) ?? 0) + 1); } });
  }
}
console.log('file row,column: balls there when a tornado came');
console.log([...H].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `${k}:${v}`).join('  '));
