import { describe, expect, it } from 'vitest';
import { LEVELS, SOLUTIONS } from '../src/levels';
import { replay } from '../src/sim/replay';
import type { Level } from '../src/sim/types';

function mechanics(L: Level): Set<string> {
  const m = new Set<string>();
  for (const t of L.rows.flat()) {
    if (t.t === 'pickup') m.add('pickup');
    if (t.t === 'laser') m.add('laser');
    if (t.t === 'bumper') m.add('bumper');
    if (t.t === 'portal') m.add('portal');
    if (t.t === 'block') {
      if (t.hidesSpinner) m.add('spinner');
      const k = { steel: 'steel', bomb: 'bomb', chain: 'chain', harden: 'harden', spread: 'spread', push: 'push', fire: 'colored', ice: 'colored', heavy: 'colored' }[t.kind as string];
      if (k) m.add(k);
    }
  }
  if (L.walls.some((w) => w.axis === 'h')) m.add('wall');
  if (L.walls.some((w) => w.axis === 'v')) m.add('vwall');
  if (L.spiders.length) m.add('spider');
  const mad = L.madness;
  if (Array.isArray(mad)) m.add('multi');
  else if (mad === 'rotating') m.add('rotating');
  else if (mad === 'mutual') m.add('mutual');
  return m;
}

const INTRO: Record<string, number> = {
  pickup: 2, steel: 3, bomb: 4, laser: 5, chain: 6, harden: 7, spread: 8,
  spinner: 10, bumper: 11, portal: 12, wall: 13, spider: 14, colored: 16,
  mutual: 21, push: 23, vwall: 25, rotating: 27, multi: 29,
};
const ADVANCED = ['mutual', 'push', 'vwall', 'rotating', 'multi'];

describe('campaign level placement rules (REQ-014, REQ-033, DEC-013)', () => {
  const at = (L: Level, r: number, c: number) => L.rows[r]?.[c];
  const breakable = (t: Level['rows'][number][number] | undefined) => !!t && t.t === 'block' && t.kind !== 'steel';
  it('every bomb has at least 3 HP', () => {
    for (const L of LEVELS) for (const t of L.rows.flat()) if (t.t === 'block' && t.kind === 'bomb') expect(t.hp, `level ${L.id}`).toBeGreaterThanOrEqual(3);
  });
  it('every laser crosses breakable blocks', () => {
    for (const L of LEVELS) L.rows.forEach((row, r) => row.forEach((t, c) => {
      if (t.t !== 'laser') return;
      const line = t.dir === 'h' ? row : L.rows.map((rr) => rr[c]);
      expect(line.some(breakable), `level ${L.id} laser at ${r},${c}`).toBe(true);
    }));
  });
  it('every cluster of spreading blocks touches a non-spreading breakable block', () => {
    for (const L of LEVELS) {
      const isSpread = (r: number, c: number) => { const t = at(L, r, c); return !!t && t.t === 'block' && t.kind === 'spread'; };
      const seen = new Set<string>();
      L.rows.forEach((row, r) => row.forEach((_, c) => {
        if (!isSpread(r, c) || seen.has(`${r},${c}`)) return;
        let touches = false;
        const stack = [[r, c]];
        seen.add(`${r},${c}`);
        while (stack.length) {
          const [cr, cc] = stack.pop()!;
          for (const [nr, nc] of [[cr - 1, cc], [cr + 1, cc], [cr, cc - 1], [cr, cc + 1]]) {
            if (isSpread(nr, nc)) { if (!seen.has(`${nr},${nc}`)) { seen.add(`${nr},${nc}`); stack.push([nr, nc]); } }
            else if (breakable(at(L, nr, nc))) touches = true;
          }
        }
        expect(touches, `level ${L.id} vine cluster at ${r},${c}`).toBe(true);
      }));
    }
  });
  it('level 14, the spiders level, has three spiders', () => expect(LEVELS[13].spiders).toHaveLength(3));
  it('levels 21–50 use small and large spiders, each in at least two levels (REQ-033)', () => {
    const late = LEVELS.slice(20);
    expect(late.filter((L) => L.spiders.some((s) => s.type === 'small')).length).toBeGreaterThanOrEqual(2);
    expect(late.filter((L) => L.spiders.some((s) => s.type === 'large')).length).toBeGreaterThanOrEqual(2);
    expect(LEVELS.slice(0, 20).every((L) => L.spiders.every((s) => s.type === 'standard'))).toBe(true);
  });
  it('madness types: split first, then each other type introduced in order', () => {
    const first = (k: string) => LEVELS.findIndex((L) => L.madness === k) + 1;
    expect(first('mitosis')).toBe(1);
    expect([first('mirror'), first('mega'), first('meteor'), first('magma')]).toEqual([10, 13, 15, 16]);
  });
});

describe('campaign levels (REQ-033)', () => {
  it('has exactly 50 levels with ids 1..50', () => {
    expect(LEVELS).toHaveLength(50);
    expect(LEVELS.map((l) => l.id)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  it('each advanced mechanic has a focus level with a hint and is combined in at least two later levels', () => {
    for (const mech of ADVANCED) {
      const n = INTRO[mech];
      expect(LEVELS[n - 1].hint, `${mech} focus level hint`).toBeTruthy();
      const later = LEVELS.slice(n).filter((L) => mechanics(L).has(mech) && mechanics(L).size > 1);
      expect(later.length, mech).toBeGreaterThanOrEqual(2);
    }
  });

  it('introduces each mechanic in its focus level before combining it', () => {
    for (const [mech, n] of Object.entries(INTRO)) {
      const first = LEVELS.findIndex((L) => mechanics(L).has(mech)) + 1;
      expect(first, mech).toBe(n);
    }
  });

  it.each(LEVELS.map((L, i) => [String(i + 1).padStart(2, '0'), L] as const))('level %s is clearable by its recorded solution', (id, L) => {
    const sol = SOLUTIONS[id];
    expect(sol, `missing ${id}.solution.json`).toBeDefined();
    const r = replay(L, sol);
    expect(r.outcome).toBe('cleared');
    expect(r.world.shotsUsed).toBeLessThanOrEqual(L.stars.three);
  });

  it('star limits are consistent', () => {
    for (const L of LEVELS) expect(L.stars.three).toBeLessThan(L.stars.two);
  });
});
