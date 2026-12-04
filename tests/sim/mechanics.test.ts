// New mechanics, shown in the showcase level only (REQ-056..REQ-060, DES-024).
import { describe, expect, it } from 'vitest';
import showcase from '../../src/levels/showcase.json';
import { loadLevel, parseLevel, parseToken } from '../../src/sim/level';
import { Rules } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import {
  ACCEL_MAX, ACCEL_STEP, BALL_R, BALL_SPEED, CELL, DT, cellY,
  type Ball, type GameEvent, type World,
} from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { X, hpAt, lvl } from './helpers';

/** A ball flying from (x, y) with velocity (vx, vy) as the only ball in play. */
function launch(w: World, x: number, y: number, vx: number, vy: number): Ball {
  w.phase = 'flying';
  const b: Ball = { ...makeBall(w, 0), state: 'flying', x, y, vx, vy };
  w.balls = [b, { ...makeBall(w, 1e9) }]; // the queued ball keeps the shot running
  return b;
}
const run = (w: World, n: number, until?: (ev: GameEvent[]) => boolean): GameEvent[] => {
  const all: GameEvent[] = [];
  for (let i = 0; i < n; i++) {
    const ev = step(w);
    all.push(...ev);
    if (until?.(ev)) break;
  }
  return all;
};
const centerY = (r: number) => cellY(r) + CELL / 2;

describe('level tokens for the new mechanics', () => {
  it('parses accelerators, wells, gates, mega blocks, and rotating blocks', () => {
    expect(parseToken('A')).toEqual({ t: 'accel' });
    expect(parseToken('G')).toEqual({ t: 'well' });
    expect(parseToken('^')).toEqual({ t: 'gate', dir: 'up' });
    expect(parseToken('v')).toEqual({ t: 'gate', dir: 'down' });
    expect(parseToken('<')).toEqual({ t: 'gate', dir: 'left' });
    expect(parseToken('>')).toEqual({ t: 'gate', dir: 'right' });
    expect(parseToken('m4')).toMatchObject({ t: 'block', kind: 'mega', hp: 4 });
    expect(parseToken('r6')).toMatchObject({ t: 'block', kind: 'rotor', hp: 6 });
  });
  it('a rotating block may not have a block in any of its eight neighbors (REQ-059)', () => {
    const base = { id: 1, name: 'x', seed: 1, volley: 1, stars: { three: 3, two: 5 }, lowestRow: 3 };
    const errs = (rows: string[]) => parseLevel({ ...base, rows }).errors.map((e) => e.message).join('\n');
    expect(errs(['r3 . . . . . . . . . . . . . .', '. . . . . . . . . . . . . . .'])).toBe('');
    expect(errs(['r3 . . . . . . . . . . . . . .', '. 1 . . . . . . . . . . . . .'])).toMatch(/rotating block/);
    expect(errs(['r3 # . . . . . . . . . . . . .'])).toMatch(/rotating block/);
    expect(errs(['r3 . . . . . . . . . . . . . .', 'A G ^ . . . . . . . . . . . .'])).toBe(''); // non-blocks are fine
  });
  it('the showcase level loads and contains every new mechanic', () => {
    const w = createWorld(loadLevel(showcase));
    const cells = w.grid.flat().filter((c) => c);
    for (const t of ['accel', 'well', 'gate']) expect(cells.some((c) => c!.t === t), t).toBe(true);
    for (const k of ['mega', 'rotor']) expect(cells.some((c) => c!.t === 'block' && c!.kind === k), k).toBe(true);
  });
});

describe('accelerator bumpers (REQ-056)', () => {
  it('each hit speeds the ball up by ACCEL_STEP, up to ACCEL_MAX, and it bounces', () => {
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . A'], { lowestRow: 8 }));
    const b = launch(w, X(7), centerY(5), 0, -BALL_SPEED);
    const ev = run(w, 120, (e) => e.some((x) => x.type === 'accel'));
    expect(ev).toContainEqual(expect.objectContaining({ type: 'accel', speed: 1 + ACCEL_STEP }));
    expect(b.accel).toBe(1 + ACCEL_STEP);
    expect(b.vy).toBeGreaterThan(0);
    // Moves farther per step than a normal ball.
    const y0 = b.y;
    step(w);
    expect(b.y - y0).toBeCloseTo(BALL_SPEED * DT * b.accel, 6);
    b.accel = ACCEL_MAX - 0.1;
    Object.assign(b, { x: X(7), y: centerY(5), vx: 0, vy: -BALL_SPEED, contacts: [] });
    run(w, 120, (e) => e.some((x) => x.type === 'accel'));
    expect(b.accel).toBe(ACCEL_MAX);
  });
  it('a fast ball deals 1 extra damage per block hit (momentum)', () => {
    const w = createWorld(lvl(['. . . . . . . 9'], { lowestRow: 10 }));
    const b = launch(w, X(7), centerY(6), 0, -BALL_SPEED);
    b.accel = 1.5;
    run(w, 200, () => hpAt(w, 10, 7) !== 9);
    expect(hpAt(w, 10, 7)).toBe(7);
  });
});

describe('gravity wells (REQ-057)', () => {
  it('bend a passing ball toward the well without changing its speed', () => {
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . . G'], { lowestRow: 6 }));
    const b = launch(w, X(7), centerY(6) + CELL, 0, -BALL_SPEED); // passes one column left of the well
    run(w, 40);
    expect(b.vx).toBeGreaterThan(0); // pulled right, toward the well
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(BALL_SPEED, 6);
  });
  it('do nothing to a ball out of range', () => {
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . . . . . . . . G'], { lowestRow: 6 }));
    const b = launch(w, X(2), centerY(4), 0, -BALL_SPEED);
    run(w, 40);
    expect(b.vx).toBe(0);
  });
  it('the aim preview curves too', async () => {
    const { previewPath } = await import('../../src/sim/physics');
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . . G'], { lowestRow: 6 }));
    w.launcherX = X(7);
    const pts = previewPath(w, { x: 0, y: -1 }, 1);
    expect(pts.some((p) => p.x > X(7) + 1)).toBe(true);
  });
});

describe('mega blocks (REQ-058)', () => {
  it('make the ball that hits them a Mega ball: twice the size, double damage', () => {
    const w = createWorld(lvl(['. . . . . . . 20', '.', '.', '.', '. . . . . . . m9'], { lowestRow: 6 }));
    const b = launch(w, X(7), centerY(3), 0, -BALL_SPEED);
    const ev = run(w, 120, (e) => e.some((x) => x.type === 'grow'));
    expect(ev.some((e) => e.type === 'grow')).toBe(true);
    expect(hpAt(w, 6, 7)).toBe(8); // the mega block itself takes a normal hit
    expect(b.r).toBe(2 * BALL_R);
    expect(b.mad).toEqual(['mega']);
    // Send it at the 20 above.
    Object.assign(b, { x: X(7), y: centerY(8), vx: 0, vy: -BALL_SPEED, contacts: [] });
    run(w, 200, () => hpAt(w, 10, 7) !== 20);
    expect(hpAt(w, 10, 7)).toBe(18);
  });
  it('do not grow a ball that is already Mega', () => {
    const w = createWorld(lvl(['. . . . . . . m9'], { lowestRow: 6 }));
    const b = launch(w, X(7), centerY(3), 0, -BALL_SPEED);
    b.mad = ['mega']; b.r = 2 * BALL_R;
    const ev = run(w, 120, () => hpAt(w, 6, 7) !== 9);
    expect(ev.some((e) => e.type === 'grow')).toBe(false);
    expect(hpAt(w, 6, 7)).toBe(7);
  });
});

describe('rotating blocks (REQ-059)', () => {
  it('turn 45° on each hit; on a corner they deflect a straight shot sideways', () => {
    const w = createWorld(lvl(['. . . . . . . r9'], { lowestRow: 10 }));
    const b = launch(w, X(7) + 3, centerY(7), 0, -BALL_SPEED);
    const ev = run(w, 200, (e) => e.some((x) => x.type === 'rotor'));
    expect(ev).toContainEqual(expect.objectContaining({ type: 'rotor', turn: 1 }));
    expect(b.vx).toBe(0); // the upright square sent it straight back
    // Now the block stands on a corner: the same shot glances off to the right.
    Object.assign(b, { x: X(7) + 3, y: centerY(7), vx: 0, vy: -BALL_SPEED, contacts: [] });
    run(w, 200, (e) => e.some((x) => x.type === 'rotor'));
    expect(b.vx).toBeGreaterThan(BALL_SPEED * 0.5);
    const cell = w.grid[10][7];
    expect(cell && cell.t === 'block' && cell.turn).toBe(2);
  });
  it('spreading blocks never grow next to one', () => {
    const w = createWorld(lvl(['. . . s1 . r9', '. . . 1 . .'], { lowestRow: 10 }));
    const ev: GameEvent[] = [];
    const rules = new Rules(w, ev);
    rules.damage(10, 3, 1, 'ball'); // a non-spreading neighbor breaks
    rules.drain();
    // The spread block at (11, 3) may grow up or left, but never right to (11, 4), beside the rotor at (11, 5).
    expect(w.grid[11][4]).toBeNull();
    expect(w.grid[12][3] ?? w.grid[11][2]).toBeTruthy();
  });
});

describe('one-way gates (REQ-060)', () => {
  it('let a ball through in their direction and bounce it the other way', () => {
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . ^'], { lowestRow: 6 }));
    const up = launch(w, X(7), centerY(4), 0, -BALL_SPEED);
    run(w, 60);
    expect(up.y).toBeLessThan(centerY(6) - CELL); // went straight through, upward
    expect(up.vy).toBeLessThan(0);
    const down = launch(w, X(7), centerY(8), 0, BALL_SPEED);
    const ev = run(w, 60);
    expect(ev.some((e) => e.type === 'gate')).toBe(true);
    expect(down.vy).toBeLessThan(0); // bounced back up
    expect(down.y).toBeLessThan(centerY(6));
  });
  it('sideways gates work the same way', () => {
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . >'], { lowestRow: 6 }));
    const right = launch(w, X(5), centerY(6), BALL_SPEED, -BALL_SPEED * 0.1);
    run(w, 50);
    expect(right.x).toBeGreaterThan(X(8));
    const left = launch(w, X(9), centerY(6), -BALL_SPEED, -BALL_SPEED * 0.1);
    run(w, 50);
    expect(left.vx).toBeGreaterThan(0);
  });
});

describe('the new mechanics in a real shot', () => {
  it('the showcase plays a full shot deterministically', async () => {
    const { runShot } = await import('../../src/sim/sim');
    const { hashWorld } = await import('../../src/sim/hash');
    const play = () => {
      const w = createWorld(loadLevel(showcase));
      fire(w, { x: 0.3, y: -1 });
      runShot(w);
      return hashWorld(w);
    };
    expect(play()).toBe(play());
  });
});
