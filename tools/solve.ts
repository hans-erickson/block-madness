// Level solver (DES-017, DEC-007): beam search over launch angles; writes NN.solution.json.
// Usage: npm run solve -- <NN|all> [--beam 5] [--angles 41] [--max 40] [--dir preview]
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cloneWorld } from '../src/sim/clone';
import { hashWorld } from '../src/sim/hash';
import { loadLevel } from '../src/sim/level';
import { playShot, replay, type ShotInput } from '../src/sim/replay';
import { VISIBLE_ROWS, isBreakable, type World } from '../src/sim/types';
import { createWorld } from '../src/sim/world';

const args = process.argv.slice(2);
const opt = (name: string, def: number) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : def;
};
const BEAM = opt('beam', 5);
const ANGLES = opt('angles', 61);
const MAX = opt('max', 40);
// --dir preview solves the concept preview levels (src/levels/preview, REQ-064) instead of the campaign.
const dir = join(import.meta.dirname, '../src/levels', args.includes('--dir') ? args[args.indexOf('--dir') + 1] : '');

const aims = (n: number): [number, number][] => Array.from({ length: n }, (_, i) => {
  const deg = 8 + (164 * i) / (n - 1);
  const a = (deg * Math.PI) / 180;
  return [Number(Math.cos(a).toFixed(6)), Number((-Math.sin(a)).toFixed(6))];
});
let dirs = aims(ANGLES);
/** A gem puzzle may need one exact shot (a vault opened by a single charged ball), so the gem search retries at 0.5° steps. */
const FINE_ANGLES = 329;

/** Solving for the gem (REQ-074): a clear counts only with the gem taken, and a lost gem is a dead end. */
let wantGem = false;
const gemLeft = (w: World) => [w.grid, w.back?.grid ?? []].some((g) => g.some((row) => row.some((c) => c?.t === 'block' && c.kind === 'gem')));

function score(w: World): number {
  if (wantGem && !w.gemTaken && (w.phase === 'cleared' || !gemLeft(w))) return Infinity;
  if (w.phase === 'cleared') return -1e9;
  if (w.phase === 'failed') return Infinity;
  let hp = 0, lowest = VISIBLE_ROWS + 99, count = 0;
  w.grid.forEach((row, r) => row.forEach((c) => {
    if (isBreakable(c)) { hp += c.hp; count++; lowest = Math.min(lowest, r); }
  }));
  // The other plane's blocks still count (REQ-067); only the front plane can reach the red line.
  for (const row of w.back?.grid ?? []) for (const c of row) if (isBreakable(c)) { hp += c.hp; count++; }
  const danger = Math.max(0, 4 - lowest);
  return hp + count * 2 + danger * danger * 40 + w.webs.length * 15 - (w.volley - w.captured) * 4 + (wantGem && !w.gemTaken ? 300 : 0);
}

interface Node { w: World; shots: ShotInput[]; s: number }

function solve(file: string): ShotInput[] | null {
  const level = loadLevel(JSON.parse(readFileSync(join(dir, file), 'utf8')));
  let beam: Node[] = [{ w: createWorld(level), shots: [], s: 0 }];
  for (let depth = 0; depth < MAX; depth++) {
    const next: Node[] = [];
    const seen = new Set<string>();
    for (const n of beam) {
      for (const d of dirs) {
        const w = cloneWorld(n.w);
        const shot: ShotInput = { dir: d };
        playShot(w, shot, 1, undefined, true); // mutual reserves by the fixed policy (DEC-014)
        const s = score(w);
        if (s === Infinity) continue;
        const shots = [...n.shots, shot];
        if (w.phase === 'cleared') return shots;
        const h = hashWorld(w);
        if (seen.has(h)) continue;
        seen.add(h);
        next.push({ w, shots, s });
      }
    }
    if (!next.length) return null;
    next.sort((a, b) => a.s - b.s);
    beam = next.slice(0, BEAM);
    process.stdout.write(`  depth ${depth + 1}: best score ${beam[0].s.toFixed(0)}\r`);
  }
  return null;
}

const target = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? 'all';
const files = readdirSync(dir).filter((f) => /^\d{2,3}\.json$/.test(f)).filter((f) => target === 'all' || f === `${target}.json`).sort();
let failed = 0;
for (const f of files) {
  const t0 = Date.now();
  wantGem = false;
  const shots = solve(f);
  const id = f.replace(/\.json$/, '');
  if (!shots) {
    console.log(`${id}: NO SOLUTION within ${MAX} shots (beam ${BEAM}, angles ${ANGLES})`);
    failed++;
    continue;
  }
  const level = loadLevel(JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const check = replay(level, { shots });
  if (check.outcome !== 'cleared') throw new Error(`${id}: solution does not replay to cleared`);
  // A level with a gem also needs a clear that takes it (REQ-074); the stars stay with the plain clear.
  let gemShots: ShotInput[] | null = null;
  if (gemLeft(createWorld(level))) {
    wantGem = true;
    gemShots = solve(f);
    if (!gemShots && ANGLES < FINE_ANGLES) {
      dirs = aims(FINE_ANGLES);
      gemShots = solve(f);
      dirs = aims(ANGLES);
    }
    wantGem = false;
    const g = gemShots && replay(level, { shots: gemShots });
    if (!g || g.outcome !== 'cleared' || !g.world.gemTaken) {
      console.log(`${id}: NO SOLUTION that takes the gem within ${MAX} shots`);
      failed++;
      continue;
    }
    console.log(`${id}: gem taken in a ${gemShots!.length}-shot clear`);
  }
  writeFileSync(join(dir, `${id}.solution.json`), JSON.stringify(gemShots ? { shots, gemShots } : { shots }) + '\n');
  console.log(`${id}: cleared in ${shots.length} shots (${((Date.now() - t0) / 1000).toFixed(1)}s); level stars = three ${level.stars.three}, two ${level.stars.two}`);
}
process.exit(failed ? 1 : 0);
