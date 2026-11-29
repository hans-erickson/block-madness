// Difficulty tuner (DEC-010, DEC-016, REQ-040): scan each level's HP multiplier so the player model
// (tools/human.ts) clears it at the level's target rate. Reads base (×1) levels from a directory
// written by `LEVELS_OUT=<dir> LEVELS_MULT=1 python3 tools/levels-src.py`; prints "NN multiplier rate".
// Usage: tsx tools/tune.ts <baseDir> NN [NN …]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadLevel } from '../src/sim/level';
import { clearRate, scaleLevelJson } from './human';

/** Clear-rate targets (DEC-016): 90% → 40% over levels 1–20, 40% → 30% over 21–50, +10 points on focus levels. */
export const FOCUS = [21, 23, 25, 27, 29];
export const target = (n: number) =>
  (n <= 20 ? 0.9 - (0.5 * (n - 1)) / 19 : 0.4 - (0.1 * (n - 20)) / 30) + (FOCUS.includes(n) ? 0.1 : 0);

const [base, ...ids] = process.argv.slice(2);
for (const id of ids) {
  const json = JSON.parse(readFileSync(join(base, `${id}.json`), 'utf8'));
  const t = target(Number(id));
  const rate = (m: number, seed = 12345) => clearRate(loadLevel(scaleLevelJson(json, m)), { trials: 40, seed }).rate;
  // Clear rate is noisy and not strictly monotonic in HP, so scan the range, smooth, and take the
  // last multiplier before the smoothed rate first drops below the target.
  const ms = Array.from({ length: 40 }, (_, i) => Math.round((0.2 + i * 0.07) * 1000) / 1000);
  const raw = ms.map((m) => rate(m));
  const smooth = raw.map((_, i) => (raw[Math.max(0, i - 1)] + raw[i] + raw[Math.min(raw.length - 1, i + 1)]) / 3);
  const below = smooth.findIndex((r) => r < t);
  const pick = below < 0 ? ms.length - 1 : Math.max(0, below - 1);
  const m = ms[pick];
  const check = rate(m, 999); // independent seed
  console.log(`${id} ${m} smoothed ${smooth[pick].toFixed(2)} check ${check.toFixed(2)} target ${t.toFixed(2)}`);
}
