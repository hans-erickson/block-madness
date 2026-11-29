import { describe, expect, it } from 'vitest';
import { fire, step } from '../../src/sim/sim';
import { createWorld } from '../../src/sim/world';
import { hit, hpAt, lvl, X } from './helpers';

describe('hardening (REQ-025)', () => {
  it('gains 1 HP when an orthogonal neighbour breaks', () => {
    const w = createWorld(lvl(['. h4 . . . . .', 'h4 1 h4 . . . .', '. h4 . . . . 9'], { lowestRow: 3 }));
    hit(w, 4, 1);
    expect([hpAt(w, 5, 1), hpAt(w, 4, 0), hpAt(w, 4, 2), hpAt(w, 3, 1)]).toEqual([5, 5, 5, 5]);
  });
  it('does not react to diagonal breaks', () => {
    const w = createWorld(lvl(['h4 . . . . . .', '. 1 . . . . .'], { lowestRow: 3 }));
    hit(w, 3, 1);
    expect(hpAt(w, 4, 0)).toBe(4);
  });
});

describe('spreading (REQ-026)', () => {
  it('immediately grows a HP-1 spread block into an empty neighbour cell', () => {
    // Spread at (4,1); breaking (4,0) → spread grows up first: (5,1).
    const w = createWorld(lvl(['. . . . . . .', '1 s3 . . . . .'], { lowestRow: 4 }));
    hit(w, 4, 0);
    expect(w.grid[5][1]).toMatchObject({ kind: 'spread', hp: 1 });
  });
  it('falls back to the next direction when blocked', () => {
    const w = createWorld(lvl(['. 9 . . . . .', '1 s3 9 . . . .', '. . . . . . .'], { lowestRow: 3 }));
    hit(w, 4, 0);
    // up (5,1) and right (4,2) blocked → down (3,1).
    expect(w.grid[3][1]).toMatchObject({ kind: 'spread', hp: 1 });
  });
  it('new block is solid for balls already in flight', () => {
    const w = createWorld(lvl(['. . . . . . .', '. . 1 s3 . . .'], { lowestRow: 4 }));
    // Breaking (4,2) grows (5,3) — directly above the launcher column 3.
    hit(w, 4, 2);
    w.grid[4][3] = null; // clear the path below
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    const hits: number[] = [];
    while (w.phase === 'flying') for (const e of step(w)) if (e.type === 'break') hits.push(e.id);
    expect(hits.length).toBe(1);
  });
});

describe('spread clusters (REQ-026)', () => {
  it('breaking a spread block does not make its spread neighbours grow', () => {
    const w = createWorld(lvl(['. . . . . . .', '. s1 s3 . . . .', '. s3 s3 . . . .', '. . . . . . 9'], { lowestRow: 3 }));
    const ev = hit(w, 5, 1);
    expect(ev.filter((e) => e.type === 'break')).toHaveLength(1);
    expect(w.grid[5][1]).toBeNull();
    let spreads = 0;
    w.grid.forEach((row) => row.forEach((c) => { if (c && c.t === 'block' && c.kind === 'spread') spreads++; }));
    expect(spreads).toBe(3);
  });
});

describe('chain (REQ-027)', () => {
  it('breaking one costs every other block in the chain the chain damage', () => {
    const w = createWorld(lvl(['c5 c5 c5 c5 . . 1'], { lowestRow: 3 }));
    const ev = hit(w, 3, 0, 5);
    expect(w.grid[3][0]).toBeNull();
    expect([1, 2, 3].map((c) => hpAt(w, 3, c))).toEqual([2, 2, 2]);
    expect(ev.filter((e) => e.type === 'dmg')).toHaveLength(3);
    expect(hpAt(w, 3, 6)).toBe(1);
  });
  it('blocks broken by chain damage do not pass it on', () => {
    const w = createWorld(lvl(['c2 c2 c2 . c9 . .'], { lowestRow: 3 }));
    const ev = hit(w, 3, 0, 2);
    expect(ev.filter((e) => e.type === 'break')).toHaveLength(3);
    expect(ev.filter((e) => e.type === 'dmg')).toHaveLength(2);
    expect(hpAt(w, 3, 4)).toBe(9); // not connected
  });
  it('uses the per-level chain damage', () => {
    const w = createWorld(lvl(['c1 c9 . . . . .'], { lowestRow: 3, chainDamage: 5 }));
    hit(w, 3, 0);
    expect(hpAt(w, 3, 1)).toBe(4);
  });
});
