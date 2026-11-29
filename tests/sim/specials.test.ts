import { describe, expect, it } from 'vitest';
import { fire, runShot } from '../../src/sim/sim';
import { createWorld } from '../../src/sim/world';
import { Rules } from '../../src/sim/rules';
import { hit, hpAt, lvl, X } from './helpers';

describe('bomb (REQ-014)', () => {
  it('deals its blast at distance 1 and half (rounded up) at distance 2', () => {
    const w = createWorld(lvl(['9 9 9 9 9 9 .', '9 9 9 9 9 9 .', '9 9 b1 9 9 9 .', '9 9 9 9 9 9 .', '9 9 9 9 9 9 .'], { lowestRow: 3 }));
    const ev = hit(w, 5, 2);
    expect(w.grid[5][2]).toBeNull();
    for (const [r, c] of [[6, 1], [6, 2], [6, 3], [5, 1], [5, 3], [4, 1], [4, 2], [4, 3]]) expect(hpAt(w, r, c)).toBe(4);
    for (const [r, c] of [[7, 0], [7, 4], [3, 2], [5, 0], [5, 4], [3, 4]]) expect(hpAt(w, r, c)).toBe(6);
    for (const c of [5]) expect(hpAt(w, 5, c)).toBe(9); // three cells away
    expect(ev).toContainEqual({ type: 'dmg', r: 6, c: 1, amount: 5 });
    expect(ev).toContainEqual({ type: 'dmg', r: 7, c: 0, amount: 3 });
  });
  it('uses the per-level blast and chain-reacts other bombs', () => {
    const w = createWorld(lvl(['b1 b3 . 5 . . 5'], { lowestRow: 3, bombBlast: 3 }));
    const ev = hit(w, 3, 0);
    expect(w.grid[3][1]).toBeNull(); // second bomb broken by 3 damage
    expect(hpAt(w, 3, 3)).toBe(3); // 3 cells from the first bomb (untouched), 2 from the second (−2)
    expect(hpAt(w, 3, 6)).toBe(5);
    expect(ev.filter((e) => e.type === 'bomb').length).toBe(2);
  });
});

describe('line laser (REQ-015)', () => {
  it('each pass damages every block in its row; removed after the shot', () => {
    // Laser at row 4 col 3 directly above the launcher; blocks in the same row.
    const w = createWorld(lvl(['. . . 9 . . .', '9 9 . L- . 9 9'], { volley: 4, lowestRow: 4 }));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    // Each of 4 balls passes the laser going up and again coming down: ≥ 4 passes.
    const hp = [0, 1, 5, 6].map((c) => hpAt(w, 3, c)!);
    expect(new Set(hp).size).toBe(1);
    expect(hp[0]).toBeLessThanOrEqual(9 - 4);
    expect(w.grid[3][3]).toBeNull(); // laser removed at the end of the shot
  });
  it('vertical laser damages its column', () => {
    const w = createWorld(lvl(['. 7 . . . . .', '. L| . . . . .', '. 7 . . . . 1'], { lowestRow: 2 }));
    const r = new Rules(w, []);
    r.laser(3, 1, 'v');
    r.drain();
    expect(hpAt(w, 4, 1)).toBe(6);
    expect(hpAt(w, 2, 1)).toBe(6);
    expect(hpAt(w, 2, 6)).toBe(1);
  });
});

describe('steel (REQ-016)', () => {
  it('is indestructible', () => {
    const w = createWorld(lvl(['# 1 . . . . .']));
    for (let i = 0; i < 50; i++) hit(w, 4, 0);
    expect(w.grid[4][0]).toMatchObject({ kind: 'steel' });
  });
  it('reflects balls and does not block clearing', () => {
    const w = createWorld(lvl(['. . . # . . .', '. . . . . . .', '1 . . . . . .']));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(ev.filter((e) => e.type === 'hit').length).toBeGreaterThan(0);
    expect(w.grid[5][3]).toMatchObject({ kind: 'steel' });
  });
});
