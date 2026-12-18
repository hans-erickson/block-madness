// Chapter 8, Planes and Tunnels (REQ-072, DES-039): each level's boards, tunnels, timers, fuses, and plating do what its idea says.
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS, CAMPAIGN_SOLUTIONS } from '../../src/levels/campaign';
import { playShot } from '../../src/sim/replay';
import { TIMER_STEPS, toggleChannel } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, cellX, cellY, type Ball, type GameEvent, type Level, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { UP } from '../sim/helpers';

const level = (id: string): Level => CAMPAIGN_LEVELS.find((l) => l.id === id)!;
const row = (b: Ball) => (cellY(0) - b.y) / CELL + 1; // 18.x inside row 18

/** A shot in flight with its own balls parked; `put` adds balls where a test wants them. */
function flying(id: string): World { const w = createWorld(level(id)); fire(w, UP); step(w); w.balls = [makeBall(w, 1e9)]; return w; }
function put(w: World, col: number, r: number, vx: number, vy: number, more: Partial<Ball> = {}): Ball {
  const b: Ball = { ...makeBall(w, 0), state: 'flying', x: cellX(col) + CELL / 2, y: cellY(r) + CELL / 2, vx: vx * BALL_SPEED, vy: vy * BALL_SPEED, ...more };
  w.balls.push(b);
  return b;
}
function pass(w: World, seconds: number): GameEvent[] { const all: GameEvent[] = []; for (let i = 0; i < seconds * 240; i++) all.push(...step(w)); return all; }
/** Step until `done`, failing instead of looping forever when a level's layout has changed. */
function stepUntil(w: World, done: () => boolean): void { for (let i = 0; i < 2400; i++) { if (done()) return; step(w); } throw new Error('never happened within 10 s'); }
const open = (w: World, r: number, c: number, back = false) => { const d = (back ? w.back!.grid : w.grid)[r][c]; return d?.t === 'door' && d.open; };
const hp = (grid: World['grid']) => grid.flat().reduce((n, x) => n + (x?.t === 'block' && x.kind !== 'steel' && x.kind !== 'gem' ? x.hp : 0), 0);

describe('chapter 8 mechanisms (REQ-072, DES-039)', () => {
  it('The Other Side: a ball shot up a tunnel breaks into the blocks on the board behind', () => {
    const w = flying('the-other-side'), before = [hp(w.grid), hp(w.back!.grid)];
    const b = put(w, 4, 13, 0, -1);
    stepUntil(w, () => !!b.plane);
    pass(w, 0.3);
    expect(hp(w.grid)).toBe(before[0]);
    expect(hp(w.back!.grid)).toBeLessThan(before[1]);
  });
  it('Flip Side: there is no tunnel, so only the plane switch reaches the second board', () => {
    const w = flying('flip-side');
    expect(w.grid.flat().some((c) => c?.t === 'tunnel')).toBe(false);
    put(w, 7, 12, 0, -1); pass(w, 0.3);
    expect(w.flipped).toBe(true);
  });
  it('Beat the Clock: each switch opens only the doors above it, for four seconds', () => {
    for (const [ch, col, other] of [['1', 2, 12], ['2', 12, 2]] as const) {
      const w = flying('beat-the-clock');
      put(w, col, 14, 0, -1);
      stepUntil(w, () => !!w.channels?.[ch]);
      expect(open(w, 16, col)).toBe(true);
      expect(open(w, 16, other)).toBe(false);
      for (let i = 0; i < TIMER_STEPS - 2; i++) step(w);
      expect(open(w, 16, col)).toBe(true);
      pass(w, 0.1);
      expect(open(w, 16, col)).toBe(false);
    }
  });
  it('No Going Back: the fuse opens both trap doors and shuts the middle doorway except its slot, for good', () => {
    const w = flying('no-going-back');
    put(w, 7, 12, 0, -1); pass(w, 0.5);
    expect(w.grid.flat().some((c) => c?.t === 'switch')).toBe(false);
    expect(w.paddles!.map((p) => p.on)).toEqual([true, true]);
    expect([4, 5, 9, 10].map((c) => open(w, 16, c))).toEqual([false, false, false, false]);
    for (const c of [6, 7, 8]) expect(w.grid[16][c]).toBeNull();
  });
  it('Buddy System: one timer is not enough, both are', () => {
    const w = createWorld(level('buddy-system'));
    toggleChannel(w, '1', []); expect(open(w, 16, 7)).toBe(false);
    toggleChannel(w, '2', []); expect(open(w, 16, 7)).toBe(true);
  });
  it('Second Thoughts: the second switch undoes the first in the same volley', () => {
    const w = flying('second-thoughts');
    put(w, 1, 14, -1, 0.02); pass(w, 0.2);
    expect(open(w, 16, 7)).toBe(true);
    put(w, 13, 14, 1, 0.02); pass(w, 0.2);
    expect(open(w, 16, 7)).toBe(false);
  });
  it('Secret Passage: a ball from the board behind comes up through the vault floor and cannot leave', () => {
    const w = flying('secret-passage'), b = put(w, 5, 14, 0.05, -1, { plane: 1 }), before = hp(w.grid);
    pass(w, 2);
    expect(b.plane ?? 0).toBe(0);
    expect(row(b)).toBeGreaterThan(17.9);
    expect(hp(w.grid)).toBeLessThan(before);
  });
  it('Parallel Universe: the gem solution burns the fuse, then goes through the tunnel, then takes the gem', () => {
    const n = String(CAMPAIGN_LEVELS.indexOf(level('parallel-universe')) + 1).padStart(3, '0'), w = createWorld(level('parallel-universe')), seen: string[] = [];
    expect(open(w, 15, 3, true)).toBe(false);
    for (const s of CAMPAIGN_SOLUTIONS[n].gemShots!) playShot(w, s, 1, undefined, false, undefined, (ev) => ev.forEach((e) => {
      if (['fuse', 'tunnel', 'gem'].includes(e.type) && !seen.includes(e.type)) seen.push(e.type);
    }));
    expect(seen).toEqual(['fuse', 'tunnel', 'gem']);
  });
  it('Both Sides Now: the vault behind needs the fuse on this board and the timer on that one', () => {
    const w = flying('both-sides-now');
    put(w, 7, 14, 0, -1); pass(w, 0.3);
    expect(w.channels!['1']).toBe(true);
    expect(open(w, 17, 7, true)).toBe(false);
    put(w, 7, 14, 0, -1, { plane: 1 }); pass(w, 0.3);
    expect(open(w, 17, 7, true)).toBe(true);
    pass(w, 4);
    expect(open(w, 17, 7, true)).toBe(false);
  });
});
