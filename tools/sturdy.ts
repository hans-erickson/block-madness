// Sturdy solver (REQ-040, DES-017, DEC-046): a beam search like tools/solve.ts, but every candidate aim is
// also played off by ±drift/2 and ±drift degrees and judged by its worst result, and a shot counts as
// clearing only if all five clear. Its clear is one a good player can repeat without pixel-perfect aim,
// so its length sets the 3-star limit (at least the base file's `minThree`), and the 2-star limit is
// 1.5 × that, rounded up, but no later than the shot after which the level's main barrier has scrolled off (REQ-140). It tries ±1°, then ±0.5° if no line of MAX shots holds at ±1°.
// Writes `sturdy: { drift, shots }` into NNN.solution.json and the stars into NNN.json, unless the level
// sets `handStars` (the reason its limits were set by hand).
// Usage: npx tsx tools/sturdy.ts <NNN…|all> [--dir campaign] [--drift 1]
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cloneWorld } from '../src/sim/clone';
import { hashWorld } from '../src/sim/hash';
import { loadLevel } from '../src/sim/level';
import { playShot, replay, type ShotInput } from '../src/sim/replay';
import type { Level, World } from '../src/sim/types';
import { createWorld } from '../src/sim/world';
import { barrierRow } from './barrier';
import { boardScore } from './board-score';

const dirOf = (deg: number): [number, number] => { const a = (deg * Math.PI) / 180; return [Math.cos(a), -Math.sin(a)]; };

/** The 2-star limit (DEC-042): 1.5 × the 3-star limit, rounded up; past `barrier` shots only one star is left (REQ-140). */
export const twoStars = (three: number, barrier = Infinity): number => Math.max(three, Math.min(barrier, Math.ceil(1.5 * three)));

export interface SturdyOpts { drift?: number; beam?: number; angles?: number; max?: number }

/** The fewest-shot clear whose every shot survives ±drift° of aim error, or null within `max` shots. */
export function sturdySolve(level: Level, o: SturdyOpts = {}): ShotInput[] | null {
  const { drift = 1, beam: width = 5, angles = 61, max = 30 } = o;
  const offs = [-drift, -drift / 2, 0, drift / 2, drift];
  const aims = Array.from({ length: angles }, (_, i) => 8 + (164 * i) / (angles - 1));
  interface Node { w: World; shots: ShotInput[]; s: number }
  let beam: Node[] = [{ w: createWorld(level), shots: [], s: 0 }];
  for (let depth = 0; depth < max; depth++) {
    const next: Node[] = [];
    const seen = new Set<string>();
    for (const n of beam) for (const deg of aims) {
      let worst = -Infinity, allClear = true;
      let center: { w: World; shot: ShotInput } | null = null;
      for (const off of offs) {
        const w = cloneWorld(n.w);
        const shot: ShotInput = { dir: dirOf(deg + off) };
        playShot(w, shot, 1, undefined, true); // Mutual reserves by the fixed policy, recorded in the shot (DEC-014)
        if (w.phase !== 'cleared') allClear = false;
        worst = Math.max(worst, boardScore(w));
        if (off === 0) center = { w, shot };
        if (worst === Infinity) break;
      }
      if (worst === Infinity || !center) continue;
      const shots = [...n.shots, center.shot];
      if (allClear) return shots;
      if (center.w.phase !== 'aiming') continue; // a drift cleared but not the aim itself: search on
      const h = hashWorld(center.w);
      if (seen.has(h)) continue;
      seen.add(h);
      next.push({ w: center.w, shots, s: worst });
    }
    if (!next.length) return null;
    next.sort((a, b) => a.s - b.s);
    beam = next.slice(0, width);
  }
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const set = args.includes('--dir') ? args[args.indexOf('--dir') + 1] : 'campaign';
  const forced = args.includes('--drift') ? [Number(args[args.indexOf('--drift') + 1])] : [1, 0.5];
  const dir = join(import.meta.dirname, '../src/levels', set);
  const baseDir = join(import.meta.dirname, `${set}-base`);
  const want = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
  const ids = readdirSync(dir).filter((f) => /^\d{2,3}\.json$/.test(f)).map((f) => f.replace('.json', ''))
    .filter((id) => !want.length || want.includes('all') || want.includes(id)).sort();
  let failed = 0;
  for (const id of ids) {
    const t0 = Date.now();
    const json = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'));
    const level = loadLevel(json);
    let found: { drift: number; shots: ShotInput[] } | null = null;
    for (const drift of forced) {
      const shots = sturdySolve(level, { drift });
      if (shots) { found = { drift, shots }; break; }
      console.log(`${id}: no sturdy clear at ±${drift}°`);
    }
    if (!found || replay(level, { shots: found.shots }).outcome !== 'cleared') { console.log(`${id}: NO STURDY SOLUTION`); failed++; continue; }
    const solPath = join(dir, `${id}.solution.json`);
    const sol = JSON.parse(readFileSync(solPath, 'utf8'));
    writeFileSync(solPath, JSON.stringify({ ...sol, sturdy: found }) + '\n');
    const basePath = join(baseDir, `${id}.json`);
    const minThree = existsSync(basePath) ? JSON.parse(readFileSync(basePath, 'utf8')).minThree ?? 0 : 0;
    const three = Math.max(found.shots.length, minThree);
    const barrier = barrierRow(level) ?? Infinity;
    if (three > barrier) { console.log(`${id}: TOO HARD THROUGH ITS BARRIER: the sturdy clear takes ${three} shots, and the barrier is gone after ${barrier} (REQ-140)`); failed++; }
    // Hand-set limits (`handStars` gives the reason) stay as they are.
    const stars = json.handStars ? json.stars : { three, two: twoStars(three, barrier) };
    writeFileSync(join(dir, `${id}.json`), JSON.stringify({ ...json, stars }, null, 2) + '\n');
    console.log(`${id}: sturdy clear in ${found.shots.length} shots at ±${found.drift}° (solver ${sol.shots.length}); stars three ${stars.three}, two ${stars.two}${json.handStars ? ' (set by hand)' : ''} (were ${json.stars.three}, ${json.stars.two}) ${Math.round((Date.now() - t0) / 1000)}s`);
  }
  process.exit(failed ? 1 : 0);
}
