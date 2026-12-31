// The chapters campaign (REQ-072, REQ-073, REQ-074, REQ-075, REQ-076; DES-035).
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { hasGem } from '../../src/app/game';
import { CAMPAIGN_LEVELS, CAMPAIGN_SET, CAMPAIGN_SOLUTIONS, CHAPTERS } from '../../src/levels/campaign';
import { replay } from '../../src/sim/replay';
import { barrierRow } from '../../tools/barrier';
import { mechanicsOf } from '../../tools/report';
import { twoStars } from '../../tools/sturdy';
import { chapterOf, floorProblems, meanFloor, specialMin } from '../../src/levels/floors';
import { lvl } from '../sim/helpers';

/** Chapters reworked to the HP floors (T-129..T-131). */
const REWORKED: number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

const L = CAMPAIGN_LEVELS;
const key = (i: number) => String(i + 1).padStart(3, '0');

describe('chapters campaign (REQ-072)', () => {
  it('has numbered files in order, fifteen chapters, and stable unique slug ids (REQ-073)', () => {
    const files = readdirSync(join(__dirname, '../../src/levels/campaign')).filter((f) => /^\d{3}\.json$/.test(f)).sort();
    expect(files.map((f) => f.slice(0, 3))).toEqual(L.map((_, i) => key(i)));
    expect(CHAPTERS).toHaveLength(15);
    expect(CHAPTERS.map((c) => c.name).slice(10)).toEqual(['Crossovers', 'Switchwork', 'Two Worlds', 'Wildlife', 'Total Madness']);
    expect(new Set(L.map((x) => x.id)).size).toBe(L.length);
    for (const x of L) expect(String(x.id)).toMatch(/^[a-z][a-z0-9-]+$/);
    expect(CAMPAIGN_SET.storeKey).toBe('block-madness.campaign.v1');
  });
  it('birds rescue balls on every one-board level with birds or spiders, and bats on every dark one (REQ-143)', () => {
    for (const x of L) {
      if (x.back) continue;
      const creatures = x.spiders.length + (x.birds?.length ?? 0) > 0;
      expect(x.rescue, x.name).toBe(x.midnight ? 'bats' : creatures ? 'birds' : undefined);
    }
  });
  it('every level states its idea in one sentence (REQ-076)', () => {
    for (const x of L) {
      expect(x.idea, x.name).toBeTruthy();
      expect(x.idea!.split(/[.!?](\s|$)/).filter((s) => s.trim()).length, x.name).toBe(1);
    }
  });
  // One test per level: replaying them all takes longer than one test may.
  it.each(L.map((x, i) => [key(i), x.name, i] as const))('%s %s: a solution clears it, and on a gem level one takes the gem (REQ-074)', (_, __, i) => {
    const x = L[i];
    const sol = CAMPAIGN_SOLUTIONS[key(i)];
    expect(sol, `${x.name} has a solution`).toBeDefined();
    expect(replay(x, sol).outcome, x.name).toBe('cleared');
    // Stars from the sturdy solver (REQ-040, DEC-046): its clear survives ±1° (or ±0.5°) of aim error in
    // every shot. Level 1's 3-star limit is at least 3 shots (REQ-072).
    expect(sol.sturdy, `${x.name} has a sturdy solution`).toBeDefined();
    expect([1, 0.5], `${x.name}: sturdy margin`).toContain(sol.sturdy!.drift);
    expect(replay(x, { shots: sol.sturdy!.shots }).outcome, `${x.name}: the sturdy solution clears it`).toBe('cleared');
    const n = sol.sturdy!.shots.length;
    if (x.handStars) expect(x.stars.three, `${x.name}: hand-set stars`).toBeLessThan(x.stars.two);
    else {
      expect(x.stars.three, `${x.name}: three stars = sturdy shots`).toBe(i === 0 ? Math.max(3, n) : n);
      expect(x.stars.two, `${x.name}: two stars = 1.5 × three, rounded up (DEC-042), while the barrier is there (REQ-140)`).toBe(twoStars(x.stars.three, barrierRow(x) ?? Infinity));
    }
    if (hasGem(x)) {
      expect(sol.gemShots, `${x.name} has a gem solution`).toBeDefined();
      const g = replay(x, { shots: sol.gemShots! });
      expect(g.outcome).toBe('cleared');
      expect(g.world.gemTaken, `${x.name}: the gem is taken`).toBe(true);
    }
  });
  it('each complete chapter has exactly one gem level (REQ-075), at position 9 or 10, but at 6 in chapter 12', () => {
    for (let k = 0; 10 * k + 10 <= L.length; k++) {
      const gems = L.slice(10 * k, 10 * k + 10).map((x, i) => (hasGem(x) ? i + 1 : 0)).filter(Boolean);
      expect(gems, `chapter ${k + 1}`).toHaveLength(1);
      expect(k === 11 ? [6] : [9, 10]).toContain(gems[0]);
    }
  });
  it('a mechanic comes back, combined with others, in two of the next 20 levels (REQ-072)', () => {
    const mech = L.map((x) => mechanicsOf(x).filter((m) => m !== 'gem' && !m.startsWith('madness:')));
    const first = new Map<string, number>();
    mech.forEach((ms, i) => ms.forEach((m) => { if (!first.has(m)) first.set(m, i); }));
    for (const [m, p] of first) {
      const later = mech.slice(p + 1, p + 21);
      const uses = later.filter((ms) => ms.includes(m) && ms.length > 1).length;
      // Levels not built yet can still bring it back, so a late mechanic is only checked once enough of the 20 exist.
      const unbuilt = Math.max(0, Math.min(150, p + 21) - L.length);
      expect(uses + unbuilt, `${m} (first in ${L[p].name})`).toBeGreaterThanOrEqual(Math.min(2, later.length + unbuilt));
    }
  });
  it('the last chapters, 10-15, bring back every mechanic, and Myriad, Magnet, and Moonlight twice (REQ-072)', () => {
    if (L.length < 150) return; // checked once the campaign is complete
    const early = new Set(L.slice(0, 90).flatMap((x) => mechanicsOf(x)));
    const late = L.slice(90, 150).map((x) => mechanicsOf(x));
    for (const m of early) expect(late.some((ms) => ms.includes(m)), m).toBe(true);
    for (const k of ['myriad', 'magnet', 'moonlight']) expect(late.filter((ms) => ms.includes(`madness:${k}`)).length, k).toBeGreaterThanOrEqual(2);
  });
  it('the floors stop rising at 9 (DEC-045)', () => {
    expect(meanFloor(90)).toBeCloseTo(1 + 89 / 12);
    expect(meanFloor(97)).toBe(9);
    expect(meanFloor(120)).toBe(9);
    expect(specialMin(10)).toBe(9);
    expect(specialMin(12)).toBe(9);
    expect(specialMin(9)).toBe(9);
  });
  it("a laser's line holds breakable blocks, and two lasers share a line only with high-HP blocks (DES-039)", () => {
    L.forEach((x, i) => {
      for (const plane of [x.rows, x.back ?? []]) {
        const shared = new Map<string, number>();
        plane.forEach((row, r) => row.forEach((t, c) => {
          if (t.t !== 'laser') return;
          const where = t.dir === 'h' ? `row ${r}` : `column ${c}`;
          shared.set(where, (shared.get(where) ?? 0) + 1);
          const line = t.dir === 'h' ? row : plane.map((rr) => rr[c]);
          const hps = line.flatMap((b) => (b.t === 'block' && b.kind !== 'steel' && !b.steel && b.kind !== 'gem' ? [b.hp] : []));
          expect(hps.length, `${key(i)} ${x.name}: laser in ${where} has blocks on its line`).toBeGreaterThan(0);
          if (shared.get(where)! > 1) expect(hps.reduce((a, h) => a + h, 0) / hps.length, `${key(i)} ${x.name}: two lasers in ${where}`).toBeGreaterThanOrEqual(1.5 * meanFloor(i + 1));
        }));
      }
    });
  });
  it('every level meets the HP floors, with no waivers (REQ-076, DES-046)', () => {
    // Chapters reworked to the floors so far (CHG-058); this grows to every chapter.
    const reworked = new Set<number>(REWORKED);
    L.forEach((x, i) => {
      if (!reworked.has(chapterOf(i + 1))) return;
      expect(floorProblems(x, i + 1), `${key(i)} ${x.name}`).toEqual([]);
    });
  });
  it('the floors: level 2 needs a mean above 1, chapter 3 at most a quarter 1-HP blocks, chapter 4 specials 4+', () => {
    const toks = (s: string) => lvl([s], { lowestRow: 8 });
    expect(floorProblems(toks('1 1 1 1'), 1)).toEqual([]); // level 1 is exempt
    expect(floorProblems(toks('1 1 1 1'), 2)).toHaveLength(1);
    expect(floorProblems(toks('4 4 4 1 i3'), 25)).toEqual([]);
    expect(floorProblems(toks('3 3 3 1 1'), 25).join()).toMatch(/1 HP/);
    expect(floorProblems(toks('5 5 m3'), 35).join()).toMatch(/element or mega/);
    expect(floorProblems(toks('5 5 b1 b1 b1'), 35)).toEqual([]); // bombs aren't counted
  });
  it('the 50-level campaign is unchanged (REQ-033)', async () => {
    const { LEVELS } = await import('../../src/levels');
    expect(LEVELS).toHaveLength(50);
  });
});
