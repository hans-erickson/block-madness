// How balls get trapped: for every tornado in the player model's games, the idlest ball's last bounces, as file row,column@angle
// (0 is right, 90 up). The same few points and angles over and over are a loop in the level's geometry.
import { isRescue } from '../../src/sim/flock';
import { Rng } from '../../src/sim/rng';
import { CELL, isBreakable, VISIBLE_ROWS } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { modelShot, options, readLevel } from './lib';

const { pos, opt } = options(['games', 'seed']);
const L = readLevel(pos[0], 'paths.ts <level> [--games 6] [--seed 7]');
const rng = new Rng(Number(opt.seed ?? 7));
for (let g = 0; g < Number(opt.games ?? 6); g++) {
  const w = createWorld(L);
  for (let shot = 1; w.phase === 'aiming' && shot <= 40; shot++) {
    const hist = new Map<number, string[]>(), last = new Map<number, number>();
    let seen = false;
    modelShot(w, rng, (ev) => {
      for (const b of w.balls) {
        if (b.state !== 'flying') continue;
        const deg = Math.round((Math.atan2(-b.vy, b.vx) * 180) / Math.PI);
        if (last.get(b.id) === deg) continue;
        last.set(b.id, deg);
        const row = L.rows.length - 1 - (VISIBLE_ROWS - 1 - Math.floor(b.y / CELL) + shot - 1 - L.lowestRow);
        const h = hist.get(b.id) ?? [];
        h.push(`${row},${Math.floor(b.x / CELL)}@${deg}`);
        hist.set(b.id, h.slice(-12));
      }
      if (seen || !ev.some(isRescue)) return;
      seen = true;
      const flying = w.balls.filter((b) => b.state === 'flying').sort((p, q) => (q.idle ?? 0) - (p.idle ?? 0));
      const blocks = w.grid.flat().filter((c) => isBreakable(c)).length;
      console.log(`game ${g + 1} shot ${shot}, ${blocks} blocks left, ${flying.length} flying: ${flying[0] ? (hist.get(flying[0].id) ?? []).join(' ') : ''}`);
    });
  }
}
