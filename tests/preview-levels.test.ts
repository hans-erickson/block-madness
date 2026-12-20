// Concept preview levels (REQ-064, DEC-031): a separate set, each level clearable, none in the campaign.
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../src/levels';
import { PREVIEW_LEVELS, PREVIEW_NUMBERS, PREVIEW_SET, PREVIEW_SOLUTIONS } from '../src/levels/preview';
import { PATIENT, playShot, replay } from '../src/sim/replay';
import { CELL, VISIBLE_ROWS } from '../src/sim/types';
import { createWorld } from '../src/sim/world';

describe('concept preview levels (REQ-064)', () => {
  it('has a few levels, each with a solution that clears it', () => {
    expect(PREVIEW_LEVELS.length).toBeGreaterThanOrEqual(3);
    expect(PREVIEW_LEVELS.length).toBeLessThanOrEqual(17);
    PREVIEW_LEVELS.forEach((L, i) => {
      const sol = PREVIEW_SOLUTIONS[String(PREVIEW_NUMBERS[i]).padStart(2, '0')];
      expect(sol, `preview ${L.name} has a solution`).toBeDefined();
      expect(replay(L, sol).outcome, `preview ${L.name}`).toBe('cleared');
    });
  }, 20_000); // replays every level: about 1.5 s alone, but over 5 s while the full suite loads the machine
  it('keeps each level\'s number when others are deleted', () => {
    expect(PREVIEW_NUMBERS).toHaveLength(PREVIEW_LEVELS.length);
    PREVIEW_LEVELS.forEach((L, i) => expect(L.id).toBe(`p${PREVIEW_NUMBERS[i]}`));
    expect(PREVIEW_LEVELS[PREVIEW_NUMBERS.indexOf(17)].name).toBe('Jailbreak');
  });
  it('uses the experimental mechanics, and stays out of the campaign', () => {
    const toks = PREVIEW_LEVELS.flatMap((L) => L.rows.flat());
    for (const t of ['accel', 'well', 'gate']) expect(toks.some((x) => x.t === t), t).toBe(true);
    for (const k of ['mega', 'rotor']) expect(toks.some((x) => x.t === 'block' && x.kind === k), k).toBe(true);
    // Switches, doors, and two planes with a plane switch (REQ-065..REQ-067).
    for (const t of ['switch', 'door', 'tunnel']) expect(toks.some((x) => x.t === t), t).toBe(true);
    expect(toks.some((x) => x.t === 'portal' && x.ch), 'portal trio').toBe(true);
    expect(PREVIEW_LEVELS.some((L) => L.back && L.rows.flat().some((t) => t.t === 'switch' && t.ch === 'F')), 'plane switch').toBe(true);
    const names = new Set(LEVELS.map((L) => L.name));
    for (const L of PREVIEW_LEVELS) expect(names.has(L.name)).toBe(false);
    expect(LEVELS.length).toBe(50);
    expect(readdirSync(join(__dirname, '../src/levels')).filter((f) => /^\d\d\.json$/.test(f))).toHaveLength(50);
  });
  it('Between the Lines: only its weak ends let a first shot into a corridor, and there it hits far more (REQ-118)', () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Between the Lines')!;
    const shots = (level: typeof L) => {
      const inside: number[] = [], outside: number[] = [];
      for (let deg = 12; deg <= 168; deg += 4) {
        const a = (deg * Math.PI) / 180, w = createWorld(level);
        let hits = 0, got = false;
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, undefined, true, undefined, (ev) => {
          hits += ev.filter((e) => e.type === 'hit').length;
          got ||= w.balls.some((b) => b.state === 'flying' && b.y < (VISIBLE_ROWS - L.lowestRow - 2) * CELL);
        });
        (got ? inside : outside).push(hits);
      }
      return { inside, outside };
    };
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const { inside, outside } = shots(L);
    expect(inside.length).toBeGreaterThanOrEqual(4);
    expect(outside.length).toBeGreaterThan(inside.length); // it takes aim
    expect(mean(inside)).toBeGreaterThan(3 * mean(outside));
    const strong = { ...L, rows: L.rows.map((r) => r.map((t) => (t.t === 'block' && t.hp < 12 ? { ...t, kind: 'std' as const, hp: 12 } : t))) };
    expect(shots(strong).inside).toHaveLength(0);
  }, 20_000);
  it('Smugglers: only the birds get balls into the vault (REQ-107)', () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Smugglers')!;
    const into = (birds: typeof L.birds) => {
      let n = 0;
      for (let deg = 12; deg <= 168; deg += 6) {
        const a = (deg * Math.PI) / 180;
        playShot(createWorld({ ...L, birds }), { dir: [Math.cos(a), -Math.sin(a)] }, 1, undefined, true, undefined, (ev) => { n += ev.filter((e) => e.type === 'tunnel' && e.to === 1).length; });
      }
      return n;
    };
    expect(into(undefined)).toBe(0); // not even off the ceiling: the gate on the cup lets balls out, not in
    expect(into(L.birds)).toBeGreaterThan(20);
  }, 20_000);
  it('the player model can let a shot play out instead of recalling it (DES-017)', () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Smugglers')!;
    const longest = (recallAfter?: number) => {
      let most = 0;
      for (let deg = 12; deg <= 168; deg += 6) {
        const a = (deg * Math.PI) / 180, w = createWorld(L);
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, undefined, true, undefined, undefined, recallAfter);
        most = Math.max(most, w.time / 240);
      }
      return most;
    };
    expect(longest()).toBeLessThan(18); // recalled as soon as it is offered, at 15 s
    expect(longest(PATIENT)).toBeGreaterThan(20);
  }, 20_000);
  it('keeps its own save key', () => {
    expect(PREVIEW_SET.storeKey).not.toBe('block-madness.v1');
  });
});
