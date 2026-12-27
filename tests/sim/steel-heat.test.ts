// Steel heating (REQ-068, DES-031): Meteor balls heat steel on contact; most tests drive it through
// `warmSteel` directly.
import { describe, expect, it } from 'vitest';
import { Rules, warmSteel } from '../../src/sim/rules';
import { step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, COOL_STEPS, MELT_MAX_STEPS, MELT_MIN_STEPS, SLAG_HP, cellY, type Ball, type Block, type GameEvent, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { X, lvl } from './helpers';

// Steel at (6, 7) and (10, 7) with three empty rows between; a 9 elsewhere keeps the level going.
const cage = () => createWorld(lvl(['9 . . . . . . #', '.', '.', '.', '. . . . . . . #'], { lowestRow: 6 }));
function bounce(w: World, n: number, meteor = false): Ball[] {
  w.phase = 'flying';
  const balls = Array.from({ length: n }, (_, i): Ball => ({ ...makeBall(w, 0), state: 'flying', x: X(7) + (i % 5) * 3 - 6, y: cellY(8) + CELL / 2 + i * 9, vx: 0, vy: i % 2 ? BALL_SPEED : -BALL_SPEED, ...(meteor ? { mad: ['meteor'] } : {}) }));
  w.balls = [...balls, { ...makeBall(w, 1e9) }]; // a queued ball keeps the shot running
  return balls;
}
const steel = (w: World, r: number) => w.grid[r][7] as Block;
/** Steps until the first melt, or -1; `warm(i)` is called every step to heat as a heating block would. */
function meltAt(w: World, max: number, warm: (i: number) => void): number {
  bounce(w, 0); // a shot under way, with no ball in play
  for (let i = 1; i <= max; i++) {
    warm(i);
    if (step(w).some((e: GameEvent) => e.type === 'melt')) return i;
  }
  return -1;
}

describe('steel heating (REQ-068)', () => {
  it('steel warmed now and then melts no sooner than the quickest and no later than the slowest melt time', () => {
    const w = cage();
    const t = meltAt(w, MELT_MAX_STEPS + 240, (i) => { if (i % 240 === 1) warmSteel(w, steel(w, 6)); });
    expect(t).toBeGreaterThan(MELT_MIN_STEPS);
    expect(t).toBeLessThanOrEqual(MELT_MAX_STEPS + 2);
  });
  it('steel warmed constantly melts at the quickest melt time, never sooner', () => {
    const w = cage();
    const t = meltAt(w, MELT_MAX_STEPS, () => warmSteel(w, steel(w, 6)));
    expect(t).toBeGreaterThanOrEqual(MELT_MIN_STEPS - 2);
    expect(t).toBeLessThanOrEqual(MELT_MIN_STEPS + 2);
  });
  it('breaking slag is marked, so that it pays; breaking a plain block is not (REQ-082)', () => {
    const w = createWorld(lvl(['2 2', '9'], { lowestRow: 8 })), ev: GameEvent[] = [];
    Object.assign(w.grid[9][0]!, { slag: true });
    const r = new Rules(w, ev);
    for (const c of [0, 1]) r.damage(9, c, 2, 'ball');
    r.drain();
    expect(ev.filter((e) => e.type === 'break').map((e) => e.type === 'break' && e.slag)).toEqual([true, undefined]);
  });
  it('melted steel becomes a weak breakable slag block', () => {
    const w = cage();
    meltAt(w, MELT_MAX_STEPS, () => warmSteel(w, steel(w, 6)));
    expect(w.grid[6][7]).toMatchObject({ kind: 'std', slag: true });
    expect((w.grid[6][7] as Block).hp).toBeLessThanOrEqual(SLAG_HP);
  });
  it('Meteor balls bouncing on steel heat it until it melts, within the melt times (REQ-068)', () => {
    const w = cage();
    bounce(w, 3, true);
    let t = -1;
    for (let i = 1; i <= MELT_MAX_STEPS + 240 && t < 0; i++) if (step(w).some((e) => e.type === 'melt')) t = i;
    expect(t).toBeGreaterThanOrEqual(MELT_MIN_STEPS - 2);
    expect(t).toBeLessThanOrEqual(MELT_MAX_STEPS + 2);
  });
  it("balls that aren't Meteor balls bouncing on steel never heat it: a tornado comes for them instead (REQ-079)", () => {
    const w = cage();
    bounce(w, 3);
    const ev: GameEvent[] = [];
    for (let i = 0; i < 10 * 240; i++) ev.push(...step(w));
    expect(steel(w, 6).heat).toBeUndefined();
    expect(steel(w, 10).heat).toBeUndefined();
    expect(w.heating).toBeUndefined();
    expect(ev.some((e) => e.type === 'tornado')).toBe(true);
  });
  it('steel that is no longer warmed cools down, and then the sim stops checking', () => {
    const w = cage();
    bounce(w, 1);
    w.balls[0].x = X(2); // out of the cage
    Object.assign(steel(w, 6), { heat: 0.5, heatPool: 0, warmAt: -1e9 });
    w.heating = true;
    for (let i = 0; i < COOL_STEPS / 4; i++) step(w);
    expect(steel(w, 6).heat).toBeCloseTo(0.25, 2);
    for (let i = 0; i < COOL_STEPS; i++) step(w);
    expect(steel(w, 6).heat).toBeUndefined();
    expect(w.heating).toBeUndefined();
  });
  it('only steel takes heat', () => {
    const w = cage();
    const nine = w.grid[10][0] as Block;
    warmSteel(w, nine);
    expect(nine.heat).toBeUndefined();
    expect(w.heating).toBeUndefined();
  });
});
