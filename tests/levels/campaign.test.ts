// The chapters campaign (REQ-072, REQ-073, REQ-074, REQ-075, REQ-076; DES-035).
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { hasGem } from '../../src/app/game';
import { CAMPAIGN_LEVELS, CAMPAIGN_SET, CAMPAIGN_SOLUTIONS, CHAPTERS } from '../../src/levels/campaign';
import { replay } from '../../src/sim/replay';
import { mechanicsOf } from '../../tools/report';

const L = CAMPAIGN_LEVELS;
const key = (i: number) => String(i + 1).padStart(3, '0');

describe('chapters campaign (REQ-072)', () => {
  it('has numbered files in order, ten chapters, and stable unique slug ids (REQ-073)', () => {
    const files = readdirSync(join(__dirname, '../../src/levels/campaign')).filter((f) => /^\d{3}\.json$/.test(f)).sort();
    expect(files.map((f) => f.slice(0, 3))).toEqual(L.map((_, i) => key(i)));
    expect(CHAPTERS).toHaveLength(10);
    expect(new Set(L.map((x) => x.id)).size).toBe(L.length);
    for (const x of L) expect(String(x.id)).toMatch(/^[a-z][a-z0-9-]+$/);
    expect(CAMPAIGN_SET.storeKey).toBe('block-madness.campaign.v1');
  });
  it('every level states its idea in one sentence (REQ-076)', () => {
    for (const x of L) {
      expect(x.idea, x.name).toBeTruthy();
      expect(x.idea!.split(/[.!?](\s|$)/).filter((s) => s.trim()).length, x.name).toBe(1);
    }
  });
  it('every level has a solution that clears it, and gem levels one that takes the gem (REQ-074)', () => {
    L.forEach((x, i) => {
      const sol = CAMPAIGN_SOLUTIONS[key(i)];
      expect(sol, `${x.name} has a solution`).toBeDefined();
      expect(replay(x, sol).outcome, x.name).toBe('cleared');
      expect(x.stars.three, `${x.name}: three stars = solver shots`).toBe(sol.shots.length);
      if (hasGem(x)) {
        expect(sol.gemShots, `${x.name} has a gem solution`).toBeDefined();
        const g = replay(x, { shots: sol.gemShots! });
        expect(g.outcome).toBe('cleared');
        expect(g.world.gemTaken, `${x.name}: the gem is taken`).toBe(true);
      }
    });
  });
  it('each complete chapter has exactly one gem level, at position 9 or 10 (REQ-075)', () => {
    for (let k = 0; 10 * k + 10 <= L.length; k++) {
      const gems = L.slice(10 * k, 10 * k + 10).map((x, i) => (hasGem(x) ? i + 1 : 0)).filter(Boolean);
      expect(gems, `chapter ${k + 1}`).toHaveLength(1);
      expect([9, 10]).toContain(gems[0]);
    }
  });
  it('a mechanic comes back, combined with others, in two of the next 20 levels (REQ-072)', () => {
    const mech = L.map((x) => mechanicsOf(x).filter((m) => m !== 'gem' && !m.startsWith('madness:')));
    const first = new Map<string, number>();
    mech.forEach((ms, i) => ms.forEach((m) => { if (!first.has(m)) first.set(m, i); }));
    for (const [m, p] of first) {
      const later = mech.slice(p + 1, p + 21);
      const uses = later.filter((ms) => ms.includes(m) && ms.length > 1).length;
      expect(uses, `${m} (first in ${L[p].name})`).toBeGreaterThanOrEqual(Math.min(2, later.length));
    }
  });
  it('the 50-level campaign is unchanged (REQ-033)', async () => {
    const { LEVELS } = await import('../../src/levels');
    expect(LEVELS).toHaveLength(50);
  });
});
