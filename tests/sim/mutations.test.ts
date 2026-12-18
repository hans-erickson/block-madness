import { describe, expect, it } from 'vitest';
import { stepBall } from '../../src/sim/physics';
import { Rules, gameHandler } from '../../src/sim/rules';
import { BALL_SPEED, BURN_STEPS, BURN_TICK, CELL, FROZEN_SHOTS, cellX, cellY, type GameEvent } from '../../src/sim/types';
import { playShot } from '../../src/sim/replay';
import { createWorld, makeBall } from '../../src/sim/world';
import { hit, hpAt, lvl } from './helpers';

function shootUp(w: ReturnType<typeof createWorld>, x: number, y: number, mutation: 'fire' | 'ice' | 'heavy' | null = null) {
  const ev: never[] = [];
  const h = gameHandler(w, new Rules(w, ev), ev, []);
  const b = makeBall(w, 0);
  Object.assign(b, { x, y, vx: 0, vy: -BALL_SPEED, state: 'flying', mutation });
  for (let i = 0; i < 40; i++) stepBall(w, b, h);
  return b;
}

describe('element balls (REQ-030)', () => {
  const x = cellX(3) + CELL / 2;
  it('a fire block gives the ball fire; the next block it hits loses 1 HP and starts burning', () => {
    const w = createWorld(lvl(['. . . 9 . . .', '. . . . . . .', '. . . f1 . . .'], { lowestRow: 3 }));
    const b = shootUp(w, x, cellY(3) + CELL + 30);
    expect(b.mutation).toBe('fire');
    const w2 = createWorld(lvl(['. . . 9 . . .'], { lowestRow: 4 }));
    shootUp(w2, x, cellY(4) + CELL + 30, 'fire');
    expect(w2.grid[4][3]).toMatchObject({ hp: 8, burn: BURN_STEPS });
  });
  it('an ice ball freezes the block it hits; a frozen block takes double damage', () => {
    const w = createWorld(lvl(['. . . 6 . . .'], { lowestRow: 4 }));
    shootUp(w, x, cellY(4) + CELL + 30, 'ice');
    expect(w.grid[4][3]).toMatchObject({ frozen: FROZEN_SHOTS, hp: 5 });
    hit(w, 4, 3);
    expect(hpAt(w, 4, 3)).toBe(3);
  });
  it('a block frozen in one shot stays frozen through the next two, then thaws (REQ-030)', () => {
    const w = createWorld(lvl(['9 . . . . . .'], { lowestRow: 15 }));
    const block = () => w.grid.flat().find((c) => c?.t === 'block' && c.kind === 'std') as { frozen: number };
    block().frozen = FROZEN_SHOTS; // frozen during shot 1
    const frozenAfter: number[] = [];
    for (let k = 0; k < 3; k++) { playShot(w, { dir: [0, -1] }); frozenAfter.push(block().frozen); }
    expect(frozenAfter).toEqual([2, 1, 0]); // still frozen in shots 2 and 3, thawed in shot 4
  });
  it('thermal shock: fire on a frozen block lands the whole burn at once, doubled, and puts the fire out (REQ-030)', () => {
    const w = createWorld(lvl(['. . . 9 . . .'], { lowestRow: 4 }));
    (w.grid[4][3] as { frozen: number }).frozen = FROZEN_SHOTS;
    shootUp(w, x, cellY(4) + CELL + 30, 'fire');
    expect(w.grid[4][3]).toMatchObject({ hp: 9 - 2 - 6, burn: 0 });
  });
  it('thermal shock: an ice ball on a burning block lands the burn still to come, doubled', () => {
    const w = createWorld(lvl(['. . . 9 . . .'], { lowestRow: 4 }));
    (w.grid[4][3] as { burn: number }).burn = 2 * BURN_TICK; // 2 s of burning left
    shootUp(w, x, cellY(4) + CELL + 30, 'ice');
    expect(w.grid[4][3]).toMatchObject({ hp: 9 - 1 - 4, burn: 0, frozen: FROZEN_SHOTS });
  });
  it('steam: an ice ball never freezes a fire block, even a burning one (REQ-030)', () => {
    const w = createWorld(lvl(['. . . f9 . . .'], { lowestRow: 4 }));
    (w.grid[4][3] as { burn: number }).burn = 2 * BURN_TICK;
    const ev: GameEvent[] = [];
    const h = gameHandler(w, new Rules(w, ev), ev, []);
    const b = makeBall(w, 0);
    Object.assign(b, { x, y: cellY(4) + CELL + 30, vx: 0, vy: -BALL_SPEED, state: 'flying', mutation: 'ice' });
    for (let i = 0; i < 40; i++) stepBall(w, b, h);
    expect(w.grid[4][3]).toMatchObject({ hp: 8, frozen: 0, burn: 2 * BURN_TICK });
    expect(ev.some((e) => e.type === 'steam')).toBe(true);
    expect(ev.some((e) => e.type === 'thermalShock')).toBe(false);
  });
  it('steam: a fire ball never sets an ice block burning (REQ-030)', () => {
    const w = createWorld(lvl(['. . . i9 . . .'], { lowestRow: 4 }));
    const ev: GameEvent[] = [];
    const h = gameHandler(w, new Rules(w, ev), ev, []);
    const b = makeBall(w, 0);
    Object.assign(b, { x, y: cellY(4) + CELL + 30, vx: 0, vy: -BALL_SPEED, state: 'flying', mutation: 'fire' });
    for (let i = 0; i < 40; i++) stepBall(w, b, h);
    expect(w.grid[4][3]).toMatchObject({ hp: 8, burn: 0 });
    expect(ev.some((e) => e.type === 'steam')).toBe(true);
  });
  it('thermal shock breaks a block into a shatter that reaches its frozen neighbors', () => {
    const w = createWorld(lvl(['. . 3 3 . . .'], { lowestRow: 4 }));
    for (const c of [2, 3]) (w.grid[4][c] as { frozen: number }).frozen = FROZEN_SHOTS;
    shootUp(w, x, cellY(4) + CELL + 30, 'fire');
    expect(w.grid[4][3]).toBeNull();
    expect(hpAt(w, 4, 2)).toBe(1); // 3 − 2 from the shatter
  });
  it('a frozen hardening block does not harden', () => {
    const w = createWorld(lvl(['. . h5 1 . . .'], { lowestRow: 4 }));
    (w.grid[4][2] as { frozen: number }).frozen = 1;
    hit(w, 4, 3);
    expect(hpAt(w, 4, 2)).toBe(5);
  });
  it('a heavy ball smashes through the next 3 blocks, then bounces', () => {
    const w = createWorld(lvl(['. . . 9 . . .', '. . . 9 . . .', '. . . 9 . . .', '. . . 9 . . .'], { lowestRow: 4 }));
    const h = gameHandler(w, new Rules(w, []), [], []);
    const b = makeBall(w, 0);
    Object.assign(b, { x, y: cellY(4) + CELL + 30, vx: 0, vy: -BALL_SPEED, state: 'flying', mutation: 'heavy', pierce: 3 });
    for (let i = 0; i < 200 && b.vy < 0; i++) stepBall(w, b, h);
    // At the moment it first bounces: three blocks smashed through, the fourth hit and bounced off.
    expect(b.vy).toBeGreaterThan(0);
    expect([4, 5, 6, 7].map((r) => hpAt(w, r, 3))).toEqual([8, 8, 8, 8]);
    expect(b.pierce).toBe(0);
  });
  it('each block a heavy ball smashes through crumbles', () => {
    const w = createWorld(lvl(['. . . 9 . . .', '. . . 1 . . .', '. . . 9 . . .'], { lowestRow: 4 }));
    const ev: GameEvent[] = [];
    const h = gameHandler(w, new Rules(w, ev), ev, []);
    const b = makeBall(w, 0);
    Object.assign(b, { x, y: cellY(4) + CELL + 30, vx: 0, vy: -BALL_SPEED, state: 'flying', mutation: 'heavy', pierce: 3 });
    for (let i = 0; i < 200 && b.vy < 0; i++) stepBall(w, b, h);
    const crumbles = ev.filter((e) => e.type === 'crumble');
    expect(crumbles).toEqual([
      { type: 'crumble', r: 4, c: 3, broke: false },
      { type: 'crumble', r: 5, c: 3, broke: true },
      { type: 'crumble', r: 6, c: 3, broke: false },
    ]);
  });
  it('hitting a heavy block arms 3 smashes', () => {
    const w = createWorld(lvl(['. . . w9 . . .'], { lowestRow: 4 }));
    const b = shootUp(w, x, cellY(4) + CELL + 30);
    expect(b).toMatchObject({ mutation: 'heavy', pierce: 3 });
  });
});

describe('shattering ice (REQ-030)', () => {
  const freeze = (w: ReturnType<typeof createWorld>, cells: [number, number][]) => {
    for (const [r, c] of cells) (w.grid[r][c] as { frozen: number }).frozen = 1;
  };
  it('a breaking frozen block deals 2 to each frozen neighbor, and shatters', () => {
    const w = createWorld(lvl(['. . . 1 3 . .'], { lowestRow: 4 }));
    freeze(w, [[4, 3], [4, 4]]);
    const ev = hit(w, 4, 3);
    expect(w.grid[4][3]).toBeNull();
    expect(hpAt(w, 4, 4)).toBe(1);
    expect(ev.some((e) => e.type === 'shatter')).toBe(true);
  });
  it('an unfrozen neighbor is not hurt', () => {
    const w = createWorld(lvl(['. . . 1 3 . .'], { lowestRow: 4 }));
    freeze(w, [[4, 3]]);
    hit(w, 4, 3);
    expect(hpAt(w, 4, 4)).toBe(3);
  });
  it('a row of frozen 2-HP blocks shatters in a chain', () => {
    const w = createWorld(lvl(['. 2 2 2 2 2 .'], { lowestRow: 4 }));
    freeze(w, [1, 2, 3, 4, 5].map((c) => [4, c] as [number, number]));
    const ev = hit(w, 4, 1);
    expect([1, 2, 3, 4, 5].map((c) => w.grid[4][c])).toEqual([null, null, null, null, null]);
    expect(ev.filter((e) => e.type === 'shatter')).toHaveLength(5);
  });
});

