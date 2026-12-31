// Player model for difficulty tuning (DES-017, DEC-010, REQ-040).
// Each shot: simulate K random aims (10°–170°), keep the one leaving the least HP, then play it with
// up to ±NOISE° aim error. It lets every shot play out instead of recalling the balls. Reports the clear rate over seeded attempts.
// Usage: tsx tools/human.ts [NN] [--trials 30] [--k 4] [--noise 3] [--seed 12345] [--recall] [--dir preview]
import { isRescue } from '../src/sim/flock';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cloneWorld } from '../src/sim/clone';
import { loadLevel } from '../src/sim/level';
import { PATIENT, playShot, type ShotInput } from '../src/sim/replay';
import { Rng } from '../src/sim/rng';
import { breakableHp, breakablesIn, type Level, type World } from '../src/sim/types';
import { createWorld } from '../src/sim/world';

export interface ModelOpts { trials?: number; k?: number; noise?: number; seed?: number; recall?: boolean }

const left = (w: World) => { let s = 0; for (const row of [...w.grid, ...(w.back?.grid ?? [])]) for (const c of row) s += breakableHp(c) + 2 * breakablesIn(c); return s; };
const aim = (deg: number): [number, number] => { const a = (deg * Math.PI) / 180; return [Math.cos(a), -Math.sin(a)]; };

/**
 * Fraction of attempts the model clears, the mean shots of the cleared ones, and the mean number of
 * normal shots per madness volley or mutual volley (REQ-046; Infinity if none happened), and the meter
 * rate: the share of games with at least one madness volley or Mutual reserve (DES-035, DES-039); `mads` is their mean number a game;
 * `tornado` is the share of played shots that needed a rescue, a tornado or a flock, to free trapped balls (REQ-079); `rescues` is the
 * number of rescues per shot, every one counted, and `repeats` the share of shots that needed more than one (REQ-138).
 */
export function clearRate(level: Level, o: ModelOpts = {}): { rate: number; shots: number; gap: number; meter: number; mads: number; tornado: number; rescues: number; repeats: number } {
  const { trials = 30, k = 4, noise = 3, seed = 12345, recall = false } = o;
  const until = recall ? 0 : PATIENT;
  const rng = new Rng(seed);
  let wins = 0, shotsSum = 0, allShots = 0, madVolleys = 0, meterGames = 0, tornadoShots = 0, rescues = 0, repeatShots = 0;
  for (let t = 0; t < trials; t++) {
    const w = createWorld(level);
    const madBefore = madVolleys;
    let n = 0;
    while (w.phase !== 'cleared' && w.phase !== 'failed' && n < 60) {
      let best = 90, bestS = Infinity;
      for (let i = 0; i < k; i++) {
        const deg = 10 + rng.next() * 160;
        const c = cloneWorld(w);
        playShot(c, { dir: aim(deg) }, 1, undefined, true, undefined, undefined, until);
        const s = c.phase === 'cleared' ? -1 : c.phase === 'failed' ? 1e9 : left(c);
        if (s < bestS) { bestS = s; best = deg; }
      }
      const shot: ShotInput = { dir: aim(Math.min(170, Math.max(10, best + (rng.next() * 2 - 1) * noise))) };
      const before = w.madnessVolleys;
      let came = 0;
      playShot(w, shot, 1, undefined, true, undefined, (ev) => { came += ev.filter(isRescue).length; }, until); // mutual reserves: fixed policy along the same (noisy) aim (DEC-014)
      n++;
      allShots++;
      rescues += came;
      if (came) tornadoShots++;
      if (came > 1) repeatShots++;
      madVolleys += (w.madnessVolleys - before) + (shot.mutual ? 1 : 0);
    }
    if (w.phase === 'cleared') { wins++; shotsSum += n; }
    if (madVolleys > madBefore) meterGames++;
  }
  return {
    rate: wins / trials, shots: wins ? shotsSum / wins : 0,
    gap: madVolleys ? (allShots - madVolleys) / madVolleys : Infinity, meter: meterGames / trials, mads: madVolleys / trials,
    tornado: allShots ? tornadoShots / allShots : 0, rescues: allShots ? rescues / allShots : 0, repeats: allShots ? repeatShots / allShots : 0,
  };
}

/** Scale every block HP token like tools/levels-src.py does (never below 1), on both planes. */
export function scaleLevelJson(json: any, m: number): any {
  const scale = (tok: string) => {
    if (/^b\d+(![1-9])?$/.test(tok)) return tok; // bombs keep their HP (DEC-013)
    const mm = /^([a-z+-]?)(\d+)(![1-9])?$/.exec(tok);
    if (mm) return `${mm[1]}${Math.max(1, Math.round(Number(mm[2]) * m))}${mm[3] ?? ''}`;
    // Half blocks (REQ-141): `6◢`, or two in a cell, `f5◣i3◥`; bare slopes and steel ones have no HP.
    return tok.replace(/(^|[◢◣◤◥])([a-z]?)(\d+)(?=[◢◣◤◥])/g, (_, a: string, k: string, hp: string) => `${a}${k}${Math.max(1, Math.round(Number(hp) * m))}`);
  };
  const rows = (rs: string[]) => rs.map((r: string) => r.split(/\s+/).map(scale).join(' '));
  return { ...json, rows: rows(json.rows), ...(json.back ? { back: rows(json.back) } : {}) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (n: string, d: number) => { const i = args.indexOf(`--${n}`); return i >= 0 ? Number(args[i + 1]) : d; };
  const only = args.find((a, i) => /^\d{2,3}$/.test(a) && !args[i - 1]?.startsWith('--'));
  const dir = join(import.meta.dirname, '../src/levels', args.includes('--dir') ? args[args.indexOf('--dir') + 1] : '');
  for (const f of readdirSync(dir).filter((f) => /^\d{2,3}\.json$/.test(f) && (!only || f === `${only}.json`)).sort()) {
    const level = loadLevel(JSON.parse(readFileSync(join(dir, f), 'utf8')));
    const r = clearRate(level, { trials: opt('trials', 30), k: opt('k', 4), noise: opt('noise', 3), seed: opt('seed', 12345), recall: args.includes('--recall') });
    const mad = Array.isArray(level.madness) ? level.madness.join('+') : level.madness;
    console.log(`${f.replace('.json', '')}: clear rate ${Math.round(100 * r.rate)}%` + (r.rate ? `, avg ${r.shots.toFixed(1)} shots` : '') +
      `  (three-star ${level.stars.three}; ${mad} madness every ${Number.isFinite(r.gap) ? (r.gap + 1).toFixed(1) : '–'} shots, gap ${Number.isFinite(r.gap) ? r.gap.toFixed(1) : '–'}; rescues ${(100 * r.rescues).toFixed(1)} per 100 shots, several on ${(100 * r.repeats).toFixed(1)}% of shots)`);
  }
}
