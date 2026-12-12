import { describe, expect, it } from 'vitest';
import { clampAim, fire, runShot, step } from '../../src/sim/sim';
import { BALL_R, FIRE_INTERVAL_STEPS, W } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { dirDeg, lvl, X } from './helpers';

describe('firing (REQ-003)', () => {
  it('launches N balls in order, equally spaced, same direction', () => {
    const w = createWorld(lvl(['1 . . . . . .'], { volley: 4, lowestRow: 8 }));
    const d = dirDeg(60);
    fire(w, d);
    const launchedAt: Record<number, number> = {};
    const dirs: [number, number][] = [];
    for (let i = 0; i < FIRE_INTERVAL_STEPS * 4 + 2; i++) {
      step(w);
      for (const b of w.balls) if (b.state === 'flying' && launchedAt[b.id] === undefined) {
        launchedAt[b.id] = w.time;
        dirs.push([b.vx, b.vy]);
      }
    }
    const times = Object.entries(launchedAt).sort((a, b) => +a[0] - +b[0]).map(([, t]) => t);
    expect(times.length).toBe(4);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    expect(new Set(gaps)).toEqual(new Set([FIRE_INTERVAL_STEPS]));
    // All balls are launched with the same velocity (none has bounced yet in the first step).
    expect(new Set(dirs.map((d) => d.join(',')))).toEqual(new Set([dirs[0].join(',')]));
  });

  it('clamps aim to at least 8° above horizontal', () => {
    const d = clampAim({ x: 1, y: -0.01 });
    expect(-d.y).toBeCloseTo(Math.sin((8 * Math.PI) / 180), 12);
    const e = clampAim({ x: -1, y: 0.5 });
    expect(e.x).toBeLessThan(0);
    expect(e.y).toBeLessThan(0);
  });

  it('ignores fire while not aiming', () => {
    const w = createWorld(lvl(['1 . . . . . .']));
    fire(w, dirDeg(60));
    const n = w.balls.length;
    fire(w, dirDeg(60));
    expect(w.balls.length).toBe(n);
  });
});

describe('launcher position (REQ-006)', () => {
  it('next shot starts where the first ball landed', () => {
    const w = createWorld(lvl(['1 . . . . . .'], { volley: 3, lowestRow: 8 }));
    fire(w, dirDeg(70));
    let first: number | null = null;
    while (w.phase === 'flying') {
      for (const e of step(w)) if (e.type === 'return' && first === null) first = e.x;
    }
    expect(first).not.toBeNull();
    const expected = Math.min(W - BALL_R, Math.max(BALL_R, first!));
    expect(w.launcherX).toBeCloseTo(expected, 9);
    expect(w.launcherX).not.toBe(W / 2);
  });
});

describe('pickups (REQ-007)', () => {
  it('+1 pickup grows the next volley', () => {
    // Pickup directly above the launcher (col 3), block elsewhere so the level doesn't clear.
    const w = createWorld(lvl(['1 . . . . . .', '. . . + . . .'], { volley: 5, lowestRow: 4 }));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(ev.some((e) => e.type === 'pickup')).toBe(true);
    expect(w.volley).toBe(6);
    fire(w, dirDeg(80));
    expect(w.balls.length).toBe(6);
  });
  it('a bonus coin is collected once, without deflecting the ball or growing the volley (REQ-085)', () => {
    const w = createWorld(lvl(['1 . . . . . .', '. . . M . . .'], { volley: 5, lowestRow: 4 }));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(ev.filter((e) => e.type === 'bonusCoin')).toHaveLength(1);
    expect(ev.some((e) => e.type === 'pickup')).toBe(false);
    expect(w.volley).toBe(5);
    expect(w.grid.flat().some((c) => c?.t === 'pickup')).toBe(false);
  });
  it('an uncollected pickup that reaches the bottom row is removed without failing', () => {
    const w = createWorld(lvl(['9 . . . . . .', '. . . . . . .', '. . . . . . .', '. . . . . . +'], { lowestRow: 1 }));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.phase).toBe('aiming');
    expect(w.grid[0][6]).toBeNull();
    expect(w.volley).toBe(1);
  });
});

describe('advance (REQ-008)', () => {
  it('every grid object moves down one row after a shot', () => {
    const w = createWorld(lvl(['9 . . . . . 9', '. O . . . + .'], { lowestRow: 5 }));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.grid[5][0]).toMatchObject({ t: 'block' });
    expect(w.grid[4][1]).toMatchObject({ t: 'bumper' });
    expect(w.grid[4][5]).toMatchObject({ t: 'pickup' });
  });
});

describe('fail (REQ-009)', () => {
  it('fails when a breakable block enters the bottom row', () => {
    const w = createWorld(lvl(['5 . . . . . .'], { lowestRow: 1 }));
    w.launcherX = X(6);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(w.phase).toBe('failed');
    expect(ev.some((e) => e.type === 'fail')).toBe(true);
  });
  it('steel reaching the bottom row is removed without failing', () => {
    const w = createWorld(lvl(['9 . . . . . .', '. . . . . . #'], { lowestRow: 1 }));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.phase).toBe('aiming');
    expect(w.grid[0][6]).toBeNull();
  });
});

describe('clear (REQ-010)', () => {
  it('clears when no breakable blocks remain, even with steel left', () => {
    const w = createWorld(lvl(['# . . 1 . . #']));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(w.phase).toBe('cleared');
    expect(ev.some((e) => e.type === 'clear')).toBe(true);
    expect(w.shotsUsed).toBe(1);
  });
});
