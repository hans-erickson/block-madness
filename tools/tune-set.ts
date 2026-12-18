// Tune a level set's HP to the campaign's clear-rate trend (REQ-072, REQ-040, DES-035, DEC-038).
// For each level: scale its authored HP by a range of multipliers, measure the player model's clear rate
// (DEC-010), keep the hardest multiplier still at or above the target among those that meet the HP floors
// (DES-046), write the level, solve it, and set its stars with the sturdy solver (tools/sturdy.ts: three =
// the sturdy clear's shots, at least the base's `minThree`; two = 1.5 × three, DEC-042, DEC-046). If even the
// lowest multiplier that meets the floors is below the target, it says `floor-bound`: the level needs
// more headroom (a redesign), not a waiver.
// The authored HP is kept in tools/campaign-base/NNN.json the first time, so re-tuning never compounds.
// Usage: npx tsx tools/tune-set.ts [NNN…] [--dir campaign] [--trials 40] [--dry]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadLevel } from '../src/sim/level';
import { clearRate, scaleLevelJson } from './human';
import { floorProblems, raiseSpecials } from '../src/levels/floors';

/** The base scaled by m, with element and mega blocks raised to the chapter minimum. */
export function tunedJson(base: any, m: number, n: number): any {
  const t = scaleLevelJson(base, m);
  return { ...t, rows: raiseSpecials(t.rows, n), ...(t.back ? { back: raiseSpecials(t.back, n) } : {}) };
}

/**
 * The trend: about 90% at level 1 down to about 30% at level 100, then easing to 25% at level 120 (DEC-045);
 * +10 points for a level that introduces a mechanic.
 */
export function target(n: number, intro = false): number {
  const t = n <= 100 ? 0.9 - (0.6 * (n - 1)) / 99 : 0.3 - (0.05 * (n - 100)) / 20;
  return Math.min(0.92, t + (intro ? 0.1 : 0));
}

const MULTS = Array.from({ length: 19 }, (_, i) => Math.round((0.3 + 0.1 * i) * 100) / 100); // 0.3 … 2.1

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (n: string, d: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const set = opt('dir', 'campaign');
  const trials = Number(opt('trials', '40'));
  const dry = args.includes('--dry');
  const dir = join(import.meta.dirname, '../src/levels', set);
  const baseDir = join(import.meta.dirname, `${set}-base`);
  mkdirSync(baseDir, { recursive: true });
  const only = args.filter((a, i) => /^\d{2,3}$/.test(a) && !args[i - 1]?.startsWith('--'));
  for (const f of readdirSync(dir).filter((f) => /^\d{2,3}\.json$/.test(f) && (!only.length || only.includes(f.replace('.json', '')))).sort()) {
    const id = f.replace('.json', ''), n = Number(id);
    const basePath = join(baseDir, f);
    if (!existsSync(basePath)) writeFileSync(basePath, readFileSync(join(dir, f), 'utf8'));
    const base = JSON.parse(readFileSync(basePath, 'utf8'));
    const tgt = target(n, base.intro === true);
    const levels = MULTS.map((m) => tunedJson(base, m, n));
    const allowed = levels.map((j) => floorProblems(loadLevel(j), n).length === 0);
    // Multipliers well below the floors aren't measured (only the one just below, for smoothing).
    const lowest = allowed.indexOf(true);
    const raw = levels.map((j, i) => (lowest >= 0 && i < lowest - 1 ? { rate: 1, shots: 0, gap: Infinity, meter: 0, mads: 0 } : clearRate(loadLevel(j), { trials })));
    // Smooth over neighbors: the model's rate is noisy.
    const sm = raw.map((_, i) => (raw[Math.max(0, i - 1)].rate + raw[i].rate + raw[Math.min(raw.length - 1, i + 1)].rate) / 3);
    const first = allowed.indexOf(true);
    if (first < 0) { console.log(`${id} no multiplier meets the HP floors: ${floorProblems(loadLevel(levels.at(-1)), n).join('; ')}`); continue; }
    let k = first;
    for (let i = first; i < MULTS.length; i++) if (allowed[i] && sm[i] >= tgt) k = i;
    const bound = sm[first] < tgt;
    let m = MULTS[k];
    console.log(`${id} target ${Math.round(tgt * 100)}%  ×${m}${bound ? '  floor-bound' : ''}  floors from ×${MULTS[first]}  rates ${raw.map((r) => Math.round(r.rate * 100)).join(',')}  meter ${Math.round(raw[k].meter * 100)}%`);
    if (dry) continue;
    // If the solver finds no clear (or no gem clear) at this HP, step down until it does.
    let solved = false;
    for (; k >= first && !solved; k--) {
      writeFileSync(join(dir, f), JSON.stringify(levels[k], null, 2) + '\n');
      try { execFileSync('npx', ['tsx', join(import.meta.dirname, 'solve.ts'), id, '--dir', set], { stdio: 'inherit' }); solved = true; m = MULTS[k]; }
      catch { console.log(`${id} no solution at ×${MULTS[k]}; trying lower`); }
    }
    k++;
    if (!solved) { console.log(`${id} NO SOLUTION at any allowed multiplier`); continue; }
    // Stars from the sturdy solver (DEC-046): it writes them into the level file.
    execFileSync('npx', ['tsx', join(import.meta.dirname, 'sturdy.ts'), id, '--dir', set], { stdio: 'inherit' });
    const { three, two } = JSON.parse(readFileSync(join(dir, f), 'utf8')).stars as { three: number; two: number };
    console.log(`${id} stars three ${three}, two ${two}; model ${Math.round(raw[k].rate * 100)}% (mean ${raw[k].shots.toFixed(1)} shots) at ×${m}${bound ? ' floor-bound' : ''}, meter ${Math.round(raw[k].meter * 100)}%`);
  }
}
