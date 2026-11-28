import { describe, expect, it } from 'vitest';
import { stepBall, type Handler } from '../../src/sim/physics';
import { Rules, gameHandler } from '../../src/sim/rules';
import { fire, runShot, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, SPINNER_DECAY_STEPS, cellY, type Spinner } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { hit, lvl, X } from './helpers';

const spinnerAt = (w: ReturnType<typeof createWorld>, r: number, c: number) => w.grid[r][c] as Spinner;

describe('spinner reveal (REQ-020)', () => {
  it('appears still in the cell when its block breaks', () => {
    const w = createWorld(lvl(['p1 . . . . . 9']));
    const ev = hit(w, 4, 0);
    expect(w.grid[4][0]).toMatchObject({ t: 'spinner', spin: 0 });
    expect(ev.some((e) => e.type === 'spinnerReveal')).toBe(true);
  });
  it('is indestructible, advances, and does not block clearing', () => {
    const w = createWorld(lvl(['. . . p1 . . .']));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.phase).toBe('cleared');
    expect(w.grid[4][3]).toMatchObject({ t: 'spinner' });
  });
});

describe('spinner physics (REQ-021)', () => {
  function shootAt(w: ReturnType<typeof createWorld>, x: number) {
    const ev: never[] = [];
    const spawned: never[] = [];
    const h: Handler = gameHandler(w, new Rules(w, ev), ev, spawned);
    const b = makeBall(w, 0);
    Object.assign(b, { x, y: cellY(4) + CELL / 2 + 18 + 14, vx: 0, vy: -BALL_SPEED, state: 'flying' });
    for (let i = 0; i < 6; i++) stepBall(w, b, h);
    return b;
  }
  it('a still spinner reflects normally and starts spinning', () => {
    const w = createWorld(lvl(['. . . . . . 9']));
    w.grid[4][3] = { t: 'spinner', id: 999, spin: 0, angle: 0 };
    const b = shootAt(w, X(3));
    expect(b.vx).toBeCloseTo(0, 6);
    expect(b.vy).toBeCloseTo(BALL_SPEED, 6);
    expect(spinnerAt(w, 4, 3).spin).toBeGreaterThan(0);
  });
  it('a spinning spinner scatters balls (deterministically)', () => {
    const run = () => {
      const w = createWorld(lvl(['. . . . . . 9']));
      w.grid[4][3] = { t: 'spinner', id: 999, spin: 1, angle: 0 };
      return shootAt(w, X(3));
    };
    const a = run(), b = run();
    expect(Math.abs(a.vx)).toBeGreaterThan(1);
    expect(a.vx).toBe(b.vx);
  });
  it('slows to a stop within 3 s of game time', () => {
    const w = createWorld(lvl(['. . . . . . 9'], { volley: 400 }));
    w.grid[4][3] = { t: 'spinner', id: 999, spin: 1, angle: 0 };
    w.launcherX = X(0); // keep balls away from the spinner
    fire(w, { x: 0.0001, y: -1 });
    for (let i = 0; i < SPINNER_DECAY_STEPS; i++) step(w);
    expect(spinnerAt(w, 4, 3).spin).toBe(0);
  });
});
