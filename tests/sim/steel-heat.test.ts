// Steel heating under trapped balls (REQ-068, DES-031).
import { describe, expect, it } from 'vitest';
import { step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, COOL_STEPS, MELT_MAX_STEPS, MELT_MIN_STEPS, RELEASE_STEPS, SLAG_HP, TRAP_STEPS, cellY, type Ball, type Block, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { X, lvl } from './helpers';

// Steel at (6, 7) and (10, 7) with three empty rows between: a ball moving straight up and down is trapped.
const cage = (melt = true) => createWorld(lvl(['9 . . . . . . #', '.', '.', '.', '. . . . . . . #'], { lowestRow: 6, ...(melt ? { meltSteel: true } : {}) }));
function trap(w: World, n: number): Ball[] {
  w.phase = 'flying';
  const balls = Array.from({ length: n }, (_, i): Ball => ({ ...makeBall(w, 0), state: 'flying', x: X(7) + (i % 5) * 3 - 6, y: cellY(8) + CELL / 2 + i * 9, vx: 0, vy: i % 2 ? BALL_SPEED : -BALL_SPEED }));
  w.balls = [...balls, { ...makeBall(w, 1e9) }]; // a queued ball keeps the shot running
  return balls;
}
/** Steps until the first melt, or -1. */
function meltAt(w: World, max: number): number {
  for (let i = 1; i <= max; i++) if (step(w).some((e) => e.type === 'melt')) return i;
  return -1;
}
const steel = (w: World, r: number) => w.grid[r][7] as Block;

describe('steel heating (REQ-068)', () => {
  it('one trapped ball melts steel after it is trapped, within the slowest melt time', () => {
    const w = cage();
    trap(w, 1);
    const t = meltAt(w, TRAP_STEPS + MELT_MAX_STEPS + 2 * 240);
    expect(t).toBeGreaterThan(TRAP_STEPS + MELT_MIN_STEPS);
    expect(t).toBeLessThanOrEqual(TRAP_STEPS + MELT_MAX_STEPS + 2 * 240);
  });
  it('many trapped balls melt it sooner, but never faster than the quickest melt time', () => {
    const one = cage(); trap(one, 1);
    const many = cage(); trap(many, 12);
    const t1 = meltAt(one, 30 * 240), tn = meltAt(many, 30 * 240);
    expect(tn).toBeGreaterThan(0);
    expect(tn).toBeLessThan(t1);
    expect(tn).toBeGreaterThanOrEqual(TRAP_STEPS + MELT_MIN_STEPS - 2);
  });
  it('melted steel becomes a weak breakable slag block', () => {
    const w = cage();
    trap(w, 6);
    meltAt(w, 30 * 240);
    const melted = [6, 10].map((r) => steel(w, r)).find((b) => b.slag)!;
    expect(melted).toMatchObject({ kind: 'std', slag: true });
    expect(melted.hp).toBeLessThanOrEqual(SLAG_HP);
  });
  it('nothing heats in a level without melting steel', () => {
    const w = cage(false);
    trap(w, 6);
    expect(meltAt(w, 30 * 240)).toBe(-1);
    expect(steel(w, 6).heat).toBeUndefined();
  });
  it('on a level without melting steel, a trapped ball drops home after RELEASE_STEPS (REQ-079)', () => {
    const w = cage(false);
    const [b] = trap(w, 1);
    let at = -1;
    for (let i = 1; i <= 20 * 240 && at < 0; i++) if (step(w).some((e) => e.type === 'freed')) at = i;
    expect(at).toBeGreaterThanOrEqual(RELEASE_STEPS);
    expect(at).toBeLessThan(RELEASE_STEPS + 240);
    expect(b.state).toBe('falling');
  });
  it('a ball that keeps making progress is never trapped', () => {
    // The 9 at (10, 0) stands in for blocks a free ball keeps hitting.
    const w = cage();
    const [b] = trap(w, 1);
    for (let i = 0; i < 20 * 240; i++) {
      if (i % 480 === 0) { b.idle = 0; b.idleHits = 0; } // as progress() does on a hit
      step(w);
    }
    expect(steel(w, 6).heat).toBeUndefined();
    expect(steel(w, 10).heat).toBeUndefined();
  });
  it('steel no trapped ball touches cools down again', () => {
    const w = cage();
    trap(w, 1);
    w.balls[0].x = X(2); // out of the cage
    Object.assign(steel(w, 6), { heat: 0.5, heatPool: 0, warmAt: -1e9 });
    for (let i = 0; i < COOL_STEPS / 4; i++) step(w);
    expect(steel(w, 6).heat).toBeCloseTo(0.25, 2);
    for (let i = 0; i < COOL_STEPS; i++) step(w);
    expect(steel(w, 6).heat).toBeUndefined();
  });
});
