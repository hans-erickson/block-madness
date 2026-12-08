// Replay a saved game snapshot (REQ-078, DES-040) and run it forward to see whether the shot ends.
// Usage: npm run snapshot -- <file|name> [--seconds 60]      (a bare name is looked up in snapshots/)
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ReplayDiverged, isSnapshot, restoreSnapshot } from '../src/sim/snapshot';
import { step } from '../src/sim/sim';
import { DT, isBreakable, type GameEvent, type World } from '../src/sim/types';

const left = (w: World) => {
  let s = 0;
  for (const row of [...w.grid, ...(w.back?.grid ?? [])]) for (const c of row) if (isBreakable(c)) s += c.hp;
  return s;
};
const f = (n: number) => n.toFixed(1);

export function runForward(w: World, seconds: number): { ended: boolean; steps: number; lastProgress: number } {
  const t0 = w.time;
  let hp = left(w), lastProgress = w.time;
  while (w.phase === 'flying' && (w.time - t0) * DT < seconds) {
    step(w);
    const h = left(w);
    if (h !== hp) { hp = h; lastProgress = w.time; }
  }
  return { ended: w.phase !== 'flying', steps: w.time - t0, lastProgress };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const si = args.indexOf('--seconds');
  const seconds = si >= 0 ? Number(args[si + 1]) : 60;
  const name = args.find((a, i) => !a.startsWith('--') && !(si >= 0 && i === si + 1));
  if (!name) { console.error('usage: npm run snapshot -- <file|name> [--seconds 60]'); process.exit(2); }
  // A bare name is looked up in snapshots/, then snapshots/done/ (notes already dealt with).
  const file = name.endsWith('.json') ? name : `${name}.json`;
  const path = existsSync(name) ? name
    : [join(import.meta.dirname, '../snapshots', file), join(import.meta.dirname, '../snapshots/done', file)].find(existsSync) ?? join(import.meta.dirname, '../snapshots', file);
  const snap: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isSnapshot(snap)) { console.error(`${path}: not a snapshot`); process.exit(2); }
  console.log(`${snap.set} level ${snap.levelNo} (${snap.levelId ?? 'custom'}) "${snap.level.name}", taken ${snap.created}`);
  // Portal overloads on the way show what changed when a replay diverges.
  const notable = (ev: GameEvent[], w: World) => { for (const e of ev) if (e.type === 'overload') console.log(`  portal overload at step ${w.time}, shot ${w.shot}`); };
  let restored: { world: World; exact: boolean };
  try { restored = restoreSnapshot(snap, notable); }
  catch (e) {
    if (!(e instanceof ReplayDiverged)) throw e;
    const d = e.world;
    console.log(`the recorded run no longer happens: ${e.message.replace('snapshot replay: ', '')}`);
    console.log(`shot ${d.shot}, phase ${d.phase}, HP left ${left(d)} (the snapshot was taken at shot ${snap.shot}, step ${snap.time})`);
    process.exit(0);
  }
  const { world: w, exact } = restored;
  console.log(`shot ${w.shot}, step ${w.time}${w.phase === 'flying' ? ` (${f((w.time - w.shotStart) * DT)} s into the shot)` : ''}, phase ${w.phase}; ${snap.inputs.length} inputs; replay ${exact ? 'exact' : 'DIFFERS from the saved state'}`);
  const flying = w.balls.filter((b) => b.state === 'flying');
  console.log(`${w.balls.length} balls (${flying.length} flying), HP left ${left(w)}`);
  for (const b of flying.slice(0, 12)) console.log(`  ball ${b.id}: (${f(b.x)}, ${f(b.y)}) v (${f(b.vx)}, ${f(b.vy)})${b.mad.length ? ` mad ${b.mad.join('+')}` : ''}`);
  if (w.phase === 'flying') {
    const r = runForward(w, seconds);
    console.log(r.ended
      ? `the shot ends after ${f(r.steps * DT)} more seconds (${w.phase})`
      : `still flying after ${seconds} s; no block damaged since ${f((w.time - r.lastProgress) * DT)} s ago — looks trapped`);
    process.exit(r.ended ? 0 : 1);
  }
}
