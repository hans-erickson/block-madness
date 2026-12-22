// Every aim from 10° to 170° by 2°: how many set off each event, the breaks per aim, and the shot's length.
// The direct way to compare two layouts, or a level with and without a piece: clear counts swing with the seed.
import { playShot } from '../../src/sim/replay';
import { DT } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { aim, options, readLevel } from './lib';

const { pos, opt } = options(['before', 'show']);
const usage = 'sweep.ts <level>... [--before 90,110] [--show push]';
const before = (opt.before ?? '').split(',').filter(Boolean).map(Number);
for (const arg of pos.length ? pos : [undefined]) {
  const L = readLevel(arg, usage), aims = new Map<string, number[]>();
  let n = 0, breaks = 0, secs = 0;
  for (let deg = 10; deg <= 170; deg += 2) {
    const w = createWorld(L);
    for (const b of before) if (w.phase === 'aiming') playShot(w, { dir: aim(b) }, 1, 240 * 60, true);
    if (w.phase !== 'aiming') { console.log(`${arg}: ${w.phase} before the shot`); break; }
    const seen = new Set<string>();
    playShot(w, { dir: aim(deg) }, 1, 240 * 60, true, undefined, (ev) => {
      for (const e of ev) { seen.add('crushed' in e && e.crushed ? `${e.type}+crushed` : e.type); if (e.type === 'break') breaks++; }
    });
    for (const s of seen) aims.set(s, [...(aims.get(s) ?? []), deg]);
    secs += (w.time - w.shotStart) * DT; n++;
  }
  if (!n) continue;
  console.log(`${arg}: ${n} aims, ${(breaks / n).toFixed(1)} breaks an aim, ${(secs / n).toFixed(1)} s a shot`);
  console.log('  aims with: ' + [...aims].sort((a, b) => b[1].length - a[1].length).map(([k, d]) => `${k} ${d.length}`).join(', '));
  if (opt.show) console.log(`  ${opt.show} at: ${(aims.get(opt.show) ?? []).join(' ') || 'none'}`);
}
