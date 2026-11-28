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
      const k = { steel: 'steel', bomb: 'bomb', chain: 'chain', harden: 'harden', spread: 'spread', trigger: 'trigger', fire: 'colored', ice: 'colored', heavy: 'colored' }[t.kind as string];
      if (k) m.add(k);
    }
  }
  if (L.walls.length) m.add('wall');
  if (L.spiders.length) m.add('spider');
  return m;
}

const INTRO: Record<string, number> = {
  pickup: 2, steel: 3, bomb: 4, laser: 5, chain: 6, harden: 7, spread: 8, trigger: 9,
  spinner: 10, bumper: 11, portal: 12, wall: 13, spider: 14, colored: 16,
};

describe('campaign levels (REQ-033)', () => {
  it('has exactly 20 levels with ids 1..20', () => {
    expect(LEVELS).toHaveLength(20);
    expect(LEVELS.map((l) => l.id)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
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
