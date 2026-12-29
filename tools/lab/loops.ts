// Trapped balls: for shots at ten angles, how long the shot lasts and where balls were each time a tornado came.
import { isRescue } from '../../src/sim/flock';
import { fire, step } from '../../src/sim/sim';
import { CELL, DT, type World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { aim, options, readLevel } from './lib';

const { pos, opt } = options(['before']);
const L = readLevel(pos[0], 'loops.ts <level> [--before 100,80,110]');
const before = (opt.before ?? '').split(',').filter(Boolean).map(Number);
const MAX = 240 * 120;

function shoot(w: World, deg: number, where?: string[]): void {
  const [x, y] = aim(deg);
  fire(w, { x, y });
  for (let n = 0; w.phase === 'flying' && n < MAX; n++) for (const e of step(w)) if (isRescue(e) && where && where.length < 4) {
    const fly = w.balls.filter((b) => b.state === 'flying');
    where.push(`${fly.length} flying: ` + fly.slice(0, 3).map((b) => `(row ${(19 - b.y / CELL).toFixed(1)}, col ${(b.x / CELL).toFixed(1)})`).join(' '));
  }
}
for (const deg of [20, 40, 60, 75, 85, 95, 105, 120, 140, 160]) {
  const w = createWorld(L), where: string[] = [];
  for (const b of before) shoot(w, b);
  if (w.phase !== 'aiming') { console.log(`${deg}°: ${w.phase} before this shot`); continue; }
  shoot(w, deg, where);
  console.log(`${deg}°: ${((w.time - w.shotStart) * DT).toFixed(0)} s${where.length ? '; tornado with ' + where.join(' | ') : ''}`);
}
