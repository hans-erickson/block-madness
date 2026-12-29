// Does a level with several ways in need more than one of them? Plays the same target every shot, then searches for the best
// order of targets. A target is a point: a column (the middle of its cell) on the level's lowest row, aimed at from wherever the launcher is.
import { cloneWorld } from '../../src/sim/clone';
import { PATIENT, playShot } from '../../src/sim/replay';
import { CELL, cellY, DT, breakableHp, breakablesIn, LAUNCH_Y, type GameEvent, type World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { options, readLevel } from './lib';

const { pos, opt } = options(['cols', 'shots', 'beam']);
const L = readLevel(pos[0], 'slots.ts <level> --cols 1,7,13,4,10 [--shots 10] [--beam 12]');
const cols = (opt.cols ?? '1,7,13').split(',').map(Number), max = Number(opt.shots ?? 10), beam = Number(opt.beam ?? 12);
const left = (w: World) => { let hp = 0, n = 0; for (const row of w.grid) for (const c of row) { hp += breakableHp(c); n += breakablesIn(c); } return { hp, n }; };
const shoot = (w: World, col: number, row: number, onEv?: (e: GameEvent[]) => void) => {
  const dx = (col + 0.5) * CELL - w.launcherX, dy = cellY(row) + CELL / 2 - LAUNCH_Y, n = Math.hypot(dx, dy);
  playShot(w, { dir: [dx / n, dy / n] }, 1, undefined, true, undefined, onEv, PATIENT);
};
const rowAt = (w: World) => Math.max(1, L.lowestRow - w.shotsUsed);
for (const c of cols) {
  const w = createWorld(L), log: string[] = [];
  while (w.phase === 'aiming' && w.shotsUsed < max) {
    const wall = w.walls[0], at = wall ? (wall.x / CELL).toFixed(1) : '-';
    const seen: Record<string, number> = {};
    shoot(w, c, rowAt(w), (ev) => { for (const e of ev) seen[e.type] = (seen[e.type] ?? 0) + 1; });
    const l = left(w);
    log.push(`${l.n}/${l.hp}hp ${((w.time - w.shotStart) * DT).toFixed(0)}s${seen.tornado ? ' TORNADO' : ''} wall@${at}`);
  }
  console.log(`always ${c}: ${w.phase} after ${w.shotsUsed} | ${log.join(' | ')}`);
}
let front: { w: World; path: number[] }[] = [{ w: createWorld(L), path: [] }];
for (let i = 0; i < max && front.length; i++) {
  const next: typeof front = [];
  for (const f of front) for (const c of cols) { const w = cloneWorld(f.w); shoot(w, c, rowAt(w)); next.push({ w, path: [...f.path, c] }); }
  const won = next.filter((f) => f.w.phase === 'cleared');
  if (won.length) { console.log(`best order: ${won.map((f) => f.path.join('-')).join('  ')} (${i + 1} shots)`); process.exit(); }
  front = next.filter((f) => f.w.phase === 'aiming').sort((a, b) => left(a.w).hp - left(b.w).hp).slice(0, beam);
}
console.log('best order: none found');
