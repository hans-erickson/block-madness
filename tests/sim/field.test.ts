import { describe, expect, it } from 'vitest';
import { previewPath, stepBall } from '../../src/sim/physics';
import { Rules, gameHandler } from '../../src/sim/rules';
import { fire, runShot } from '../../src/sim/sim';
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

describe('moving walls (REQ-029)', () => {
  const L = () => lvl(['9 . . . . . 9', '. . . . . . .'], { lowestRow: 4, walls: [{ row: 5, col: 2, len: 2, route: [2, 3, 4] }] });
  it('step along their route once per shot', () => {
    const w = createWorld(L());
    expect(w.walls[0]).toMatchObject({ col: 2, row: 5 });
    w.launcherX = X(0);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.walls[0]).toMatchObject({ col: 3, row: 4 });
  });
  it('reflect balls and the preview accounts for them', () => {
    const w = createWorld(L());
    w.launcherX = X(2);
    const pts = previewPath(w, { x: 0.0001, y: -1 }, 1);
    const top = Math.min(...pts.map((p) => p.y));
    expect(top).toBeGreaterThan(cellY(5) + CELL - 20); // stops at the wall's underside
  });
});
