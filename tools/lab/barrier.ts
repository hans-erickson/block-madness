// Barrier: when a level's main barrier scrolls off, against its star limits (REQ-140), and how many model games clear before that.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Rng } from '../../src/sim/rng';
import { createWorld } from '../../src/sim/world';
import { barrierRow } from '../barrier';
import { modelShot, options, readLevel } from './lib';

const { pos, opt } = options(['games', 'seed', 'row']);
const DIR = join(import.meta.dirname, '../../src/levels');
const all = (set: string, n: number) => readdirSync(join(DIR, set)).map((f) => f.replace('.json', '')).filter((f) => new RegExp(`^\\d{${n}}$`).test(f)).sort();
const ids = pos[0] === 'all' ? [...all('campaign', 3), ...all('preview', 2)] : pos;
if (!ids.length) { console.error('usage: npx tsx tools/lab/barrier.ts <level>... | all [--games 20] [--seed 7] [--row 11]'); process.exit(2); }
let over = 0, has = 0;
for (const id of ids) {
  const L = readLevel(id, ''), row = opt.row ? Number(opt.row) : barrierRow(L);
  if (row === null) { if (pos[0] !== 'all') console.log(`${id} ${L.name}: no barrier row found`); continue; }
  has++;
  if (L.stars.two > row) over++;
  let games = '';
  if (opt.games) {
    const rng = new Rng(Number(opt.seed ?? 7)), n = Number(opt.games), at: number[] = [];
    for (let g = 0; g < n; g++) { const w = createWorld(L); while (w.phase === 'aiming') modelShot(w, rng); if (w.phase === 'cleared') at.push(w.shotsUsed); }
    games = `; model clears ${at.length}/${n}, ${at.filter((s) => s <= row).length} of them in time`;
  }
  console.log(`${id} ${L.name}: barrier gone after shot ${row}; stars ${L.stars.three}/${L.stars.two}${L.stars.three > row ? '  THREE STARS AFTER IT' : L.stars.two > row ? '  TWO STARS AFTER IT' : ''}${games}`);
}
console.log(`${ids.length} levels, ${has} with a barrier row, ${over} give more than one star after it`);
