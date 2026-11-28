import { describe, expect, it } from 'vitest';
import { fixVelocity, stepBall, type Handler } from '../../src/sim/physics';
import { fire, runShot, step } from '../../src/sim/sim';
import { BALL_R, BALL_SPEED, LAUNCH_Y, SIN_5DEG_TEST, W, cellY, type Ball } from './physics-consts';
import { createWorld, makeBall } from '../../src/sim/world';
import { X, dirDeg, lvl } from './helpers';
import { CELL, CELL_INSET, cellX } from '../../src/sim/types';

const noRules: Handler = { solid: () => 'reflect', trigger: () => {} };

function ballAt(w: ReturnType<typeof createWorld>, x: number, y: number, vx: number, vy: number): Ball {
  const b = makeBall(w, 0);
  Object.assign(b, { x, y, vx, vy, state: 'flying' });
  return b;
}

describe('walls and ceiling (REQ-001)', () => {
  const w = createWorld(lvl(['1 . . . . . .'], { lowestRow: 1 }));
  it('reflects off the right wall with equal angles', () => {
    const v = dirDeg(30);
    const b = ballAt(w, W - BALL_R - 1, 500, v.x * BALL_SPEED, v.y * BALL_SPEED);
    stepBall(w, b, noRules);
    expect(b.vx).toBeCloseTo(-v.x * BALL_SPEED, 6);
    expect(b.vy).toBeCloseTo(v.y * BALL_SPEED, 6);
  });
  it('reflects off the left wall', () => {
    const b = ballAt(w, BALL_R + 1, 500, -BALL_SPEED * 0.8, -BALL_SPEED * 0.6);
    stepBall(w, b, noRules);
    expect(b.vx).toBeGreaterThan(0);
  });
  it('reflects off the ceiling', () => {
    const b = ballAt(w, X(3), BALL_R + 1, BALL_SPEED * 0.6, -BALL_SPEED * 0.8);
    stepBall(w, b, noRules);
    expect(b.vy).toBeCloseTo(BALL_SPEED * 0.8, 6);
    expect(b.vx).toBeCloseTo(BALL_SPEED * 0.6, 6);
  });
});

describe('blocks (REQ-004)', () => {
  it('reflects off a block face and costs 1 HP per new contact', () => {
    // Block in row 4 col 3: x 300..400, y 400..500.
    const w = createWorld(lvl(['. . . 3 . . .']));
    fire(w, { x: 0.0001, y: -1 });
    w.launcherX = X(3);
    w.balls[0].x = X(3);
    const evs = runShot(w);
    expect(evs.filter((e) => e.type === 'hit').length).toBe(1);
    // Block advanced one row after the shot; hp now 2.
    expect(w.grid[3][3]).toMatchObject({ hp: 2 });
  });

  it('breaks at zero HP', () => {
    const w = createWorld(lvl(['. . . 1 . . .']));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    const evs = runShot(w);
    expect(evs.some((e) => e.type === 'break')).toBe(true);
    expect(w.phase).toBe('cleared');
  });

  it('shows 2, then 1, then breaks for HP 3', () => {
    const w = createWorld(lvl(['. . . 3 . . .'], { lowestRow: 7 }));
    w.launcherX = X(3);
    const hps: number[] = [];
    for (let i = 0; i < 3; i++) {
      fire(w, { x: 0.0001, y: -1 });
      runShot(w);
      let hp = 0;
      w.grid.forEach((row) => row.forEach((c) => { if (c && c.t === 'block') hp = c.hp; }));
      hps.push(w.phase === 'cleared' ? 0 : hp);
    }
    expect(hps).toEqual([2, 1, 0]);
  });

  it('handles corner hits by reflecting along the corner normal', () => {
    const w = createWorld(lvl(['. . . 3 . . .']));
    // Approach the bottom-left corner diagonally from below-left.
    const y0 = cellY(4) + CELL - CELL_INSET;
    const x0 = cellX(3) + CELL_INSET;
    const b = ballAt(w, x0 - 6, y0 + 6, BALL_SPEED * Math.SQRT1_2, -BALL_SPEED * Math.SQRT1_2);
    stepBall(w, b, noRules);
    expect(b.vx).toBeLessThan(0);
    expect(b.vy).toBeGreaterThan(0);
  });

  it('does not damage on a continuing contact', () => {
    const w = createWorld(lvl(['. . . 3 . . .']));
    let hits = 0;
    const h: Handler = { solid: (_k, _c, _b, isNew) => { if (isNew) hits++; return 'reflect'; }, trigger: () => {} };
    const b = ballAt(w, X(3), cellY(4) + CELL - CELL_INSET + BALL_R - 1, 0, -BALL_SPEED);
    b.contacts = [w.grid[4][3]!.id];
    stepBall(w, b, h);
    expect(hits).toBe(0);
  });
});

describe('shallow-angle guard', () => {
  it('keeps |vy| at least speed·sin 5°', () => {
    const w = createWorld(lvl(['1 . . . . . .']));
    const b = ballAt(w, W - BALL_R - 1, 500, BALL_SPEED, -1);
    stepBall(w, b, noRules);
    expect(Math.abs(b.vy)).toBeGreaterThanOrEqual(BALL_SPEED * SIN_5DEG_TEST - 1e-6);
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(BALL_SPEED, 6);
  });
  it('fixVelocity preserves speed', () => {
    const w = createWorld(lvl(['1 . . . . . .']));
    const b = ballAt(w, 0, 0, 3, 4);
    fixVelocity(b);
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(BALL_SPEED, 9);
  });
});

describe('return line (REQ-005)', () => {
  it('a ball moving down across the launch line returns and the shot ends', () => {
    const w = createWorld(lvl(['1 . . . . . .'], { lowestRow: 8 }));
    w.launcherX = X(14);
    fire(w, dirDeg(80));
    let steps = 0;
    while (w.phase === 'flying' && steps < 5000) { step(w); steps++; }
    expect(w.phase).toBe('aiming');
    expect(w.balls.length).toBe(0);
    expect(LAUNCH_Y).toBe(1056);
  });
});
