// Concept preview levels (REQ-064, DEC-031): a separate set, each level clearable, none in the campaign.
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../src/levels';
import { PREVIEW_LEVELS, PREVIEW_SET, PREVIEW_SOLUTIONS } from '../src/levels/preview';
import { replay } from '../src/sim/replay';

describe('concept preview levels (REQ-064)', () => {
  it('has a few levels, each with a solution that clears it', () => {
    expect(PREVIEW_LEVELS.length).toBeGreaterThanOrEqual(3);
    expect(PREVIEW_LEVELS.length).toBeLessThanOrEqual(12);
    PREVIEW_LEVELS.forEach((L, i) => {
      const sol = PREVIEW_SOLUTIONS[String(i + 1).padStart(2, '0')];
      expect(sol, `preview ${L.name} has a solution`).toBeDefined();
      expect(replay(L, sol).outcome, `preview ${L.name}`).toBe('cleared');
    });
  }, 20_000); // replays every level: about 1.5 s alone, but over 5 s while the full suite loads the machine
  it('uses the experimental mechanics, and stays out of the campaign', () => {
    const toks = PREVIEW_LEVELS.flatMap((L) => L.rows.flat());
    for (const t of ['accel', 'well', 'gate']) expect(toks.some((x) => x.t === t), t).toBe(true);
    for (const k of ['mega', 'rotor']) expect(toks.some((x) => x.t === 'block' && x.kind === k), k).toBe(true);
    expect(PREVIEW_LEVELS.some((L) => L.walls.some((w) => w.axis === 'creep'))).toBe(true);
    // Switches, doors, sideways creeping walls, and two planes with a plane switch (REQ-065..REQ-067).
    for (const t of ['switch', 'door', 'tunnel']) expect(toks.some((x) => x.t === t), t).toBe(true);
    expect(toks.some((x) => x.t === 'portal' && x.ch), 'portal trio').toBe(true);
    expect(PREVIEW_LEVELS.some((L) => L.walls.some((w) => w.axis === 'creepX')), 'sideways creeping wall').toBe(true);
    expect(PREVIEW_LEVELS.some((L) => L.back && L.rows.flat().some((t) => t.t === 'switch' && t.ch === 'F')), 'plane switch').toBe(true);
    const names = new Set(LEVELS.map((L) => L.name));
    for (const L of PREVIEW_LEVELS) expect(names.has(L.name)).toBe(false);
    expect(LEVELS.length).toBe(50);
    expect(readdirSync(join(__dirname, '../src/levels')).filter((f) => /^\d\d\.json$/.test(f))).toHaveLength(50);
  });
  it('keeps its own save key', () => {
    expect(PREVIEW_SET.storeKey).not.toBe('block-madness.v1');
  });
});
