// The model player's clear rate over HP multipliers, on two seeds, for tuning a concept level to the ~60% target (REQ-064)
// or a level file to any target. With --write M, the level's HP is scaled by M and written back (then solve and sturdy).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadLevel } from '../../src/sim/level';
import { clearRate, scaleLevelJson } from '../human';
import { options } from './lib';

const usage = 'tune.ts <level> [--m 0.6,0.8,1] [--trials 40] [--seeds 12345,777] [--write M]';
const { pos, opt } = options(['m', 'trials', 'seeds', 'write']);
const arg = pos[0];
if (!arg) { console.error(`usage: npx tsx tools/lab/${usage}`); process.exit(2); }
const LEVELS = join(import.meta.dirname, '../../src/levels');
const path = /^\d{2}$/.test(arg) ? join(LEVELS, 'preview', `${arg}.json`) : /^\d{3}$/.test(arg) ? join(LEVELS, 'campaign', `${arg}.json`) : arg;
const json = JSON.parse(readFileSync(path, 'utf8'));

if (opt.write) {
  writeFileSync(path, JSON.stringify(scaleLevelJson(json, Number(opt.write)), null, 2) + '\n');
  console.log(`${path}: HP scaled by ${opt.write}`);
} else {
  const trials = Number(opt.trials ?? 40), seeds = (opt.seeds ?? '12345,777').split(',').map(Number);
  for (const m of (opt.m ?? '1').split(',').map(Number)) {
    const rates = seeds.map((seed) => clearRate(loadLevel(scaleLevelJson(json, m)), { trials, seed }));
    const mean = rates.reduce((s, r) => s + r.rate, 0) / rates.length;
    const torn = rates.reduce((s, r) => s + r.tornado, 0) / rates.length;
    console.log(`×${m}: ${rates.map((r) => `${Math.round(r.rate * 100)}%`).join(' ')} (mean ${Math.round(mean * 100)}%), ${rates.map((r) => r.shots.toFixed(1)).join(' ')} shots, tornado in ${Math.round(torn * 100)}% of shots`);
  }
}
