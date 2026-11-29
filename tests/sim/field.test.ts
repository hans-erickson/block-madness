import { describe, expect, it } from 'vitest';
import { previewPath, stepBall } from '../../src/sim/physics';
import { Rules, gameHandler } from '../../src/sim/rules';
import { fire, recall, runShot, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, cellX, cellY } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { X, lvl } from './helpers';

describe('bumpers (REQ-028)', () => {
  it('deflect balls and are indestructible', () => {
    const w = createWorld(lvl(['. . . O . . 9']));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.grid[3][3]).toMatchObject({ t: 'bumper' });
    expect(Math.abs(w.launcherX - X(3))).toBeLessThan(5); // came straight back down
  });
});

describe('portals (REQ-028)', () => {
  it('a ball entering A exits B with unchanged velocity, without looping', () => {
    const w = createWorld(lvl(['. . . . . . 9', '. Pa . . . Pa .'], { lowestRow: 3 }));
    const ev: never[] = [];
    const h = gameHandler(w, new Rules(w, ev), ev, []);
    const b = makeBall(w, 0);
    const ax = cellX(1) + CELL / 2, ay = cellY(3) + CELL / 2;
    Object.assign(b, { x: ax, y: ay + 40, vx: 0, vy: -BALL_SPEED, state: 'flying' });
    let teleported = false;
    for (let i = 0; i < 20; i++) {
      stepBall(w, b, h);
      if (b.x > cellX(5)) teleported = true;
    }
    expect(teleported).toBe(true);
    expect(b.vx).toBe(0);
    expect(b.vy).toBe(-BALL_SPEED);
    expect(b.x).toBeCloseTo(cellX(5) + CELL / 2, 6);
    expect(b.y).toBeLessThan(cellY(3)); // carried on upward past B
  });
});

describe('moving walls (REQ-029, DES-018)', () => {
  const L = () => lvl(['9 . . . . . 9', '. . . . . . .'], { lowestRow: 4, walls: [{ row: 5, col: 2, len: 2, range: [2, 4] }] });
  it('slide continuously within their range while balls fly, and stay still while aiming', () => {
    const w = createWorld(L());
    const x0 = w.walls[0].x;
    expect(x0).toBe(cellX(2));
    step(w); // aiming: nothing moves
    expect(w.walls[0].x).toBe(x0);
    w.launcherX = X(12);
    fire(w, { x: 0.0001, y: -1 });
    const xs: number[] = [];
    while (w.phase === 'flying') { step(w); if (w.phase === 'flying') xs.push(w.walls[0].x); }
    expect(xs[0]).toBeGreaterThan(x0);
    expect(xs[0]).toBeLessThan(x0 + 1); // slow: 1 cell per second
    for (const x of xs) { expect(x).toBeGreaterThanOrEqual(cellX(2)); expect(x).toBeLessThanOrEqual(cellX(4)); }
  });
  it('turn around at the ends of their range', () => {
    const w = createWorld(L());
    w.walls[0].speed = 480; // faster, to cover the range within one shot
    w.launcherX = X(12);
    fire(w, { x: 0.0001, y: -1 });
    const xs: number[] = [];
    while (w.phase === 'flying') { step(w); xs.push(w.walls[0].x); }
    expect(Math.max(...xs)).toBe(cellX(4));
    expect(xs[xs.length - 1]).toBeLessThan(cellX(4));
  });
  it('turn around at a block in their row', () => {
    const w = createWorld(lvl(['. . . . . . 9'], { lowestRow: 5, walls: [{ row: 5, col: 2, len: 2, range: [2, 8], speed: 480 }] }));
    w.launcherX = X(12);
    fire(w, { x: 0.0001, y: -1 });
    let maxX = 0;
    while (w.phase === 'flying') { step(w); maxX = Math.max(maxX, w.walls[0].x); }
    expect(maxX + 2 * CELL).toBeLessThanOrEqual(cellX(6)); // never overlaps the block in column 6
  });
  it('reflect balls and the preview accounts for them', () => {
    const w = createWorld(L());
    w.launcherX = X(2);
    const pts = previewPath(w, { x: 0.0001, y: -1 }, 1);
    const top = Math.min(...pts.map((p) => p.y));
    expect(top).toBeGreaterThan(cellY(5) + CELL - 20); // stops at the wall's underside
  });
});

describe('portal wrap (REQ-028)', () => {
  it('a portal advancing into the bottom row reappears in the top row', () => {
    const w = createWorld(lvl(['. . 9 . . . . . . . . . . . 9', '. . Pa . . . . . . . . . . Pa .'], { lowestRow: 1, volley: 1 }));
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.grid[0][2]).toBeNull();
    expect(w.grid[19][2]).toMatchObject({ t: 'portal', pair: 'a' });
    expect(w.grid[19][13]).toMatchObject({ t: 'portal', pair: 'a' });
  });
});

describe('mid-shot clear (REQ-010, REQ-013)', () => {
  it('the last break emits allClear and offers Recall at once', () => {
    const w = createWorld(lvl(['. . . . . . . 1'], { lowestRow: 15, volley: 3 }));
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    let ev: string[] = [];
    while (w.phase === 'flying' && !w.canRecall) ev = step(w).map((e) => e.type);
    expect(ev).toContain('allClear');
    expect(w.canRecall).toBe(true);
    recall(w);
    step(w);
    expect(w.phase).toBe('cleared');
  });
});
