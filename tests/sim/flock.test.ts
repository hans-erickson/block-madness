// The rescue flock (REQ-143, DES-076).
import { describe, expect, it } from 'vitest';
import { FLOCK_MIN, gullsCome } from '../../src/sim/flock';
import { hashWorld } from '../../src/sim/hash';
import { recall, step } from '../../src/sim/sim';
import { RELEASE_STEPS } from '../../src/sim/tornado';
import { BALL_SPEED, CELL, TRAP_HITS, cellY, type Ball, type GameEvent, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { X, lvl } from './helpers';

// Steel at rows 10 and 6 of column 7 traps balls flying straight up and down; the 9s are out of their reach.
const CAGE = ['9 . . . . . . # . . . . . . 9', '.', '.', '.', '. . . . . . . #'];
const board = (rows = CAGE, opts: Record<string, unknown> = {}) => createWorld(lvl(rows, { lowestRow: 6, rescue: 'starlings', ...opts }));
function trap(w: World, idle: number[]): Ball[] {
  w.phase = 'flying';
  w.balls = idle.map((n, i): Ball => ({ ...makeBall(w, 0), state: 'flying', x: X(7) + (i % 3) * 4 - 4, y: cellY(8) + CELL / 2 + i * 9, vx: 0, vy: i % 2 ? BALL_SPEED : -BALL_SPEED, idle: n, idleHits: TRAP_HITS }));
  return w.balls;
}
/** Step until `done`, gathering the events. */
function run(w: World, done: () => boolean, max = 20 * 240): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < max && !done(); i++) all.push(...step(w));
  expect(done()).toBe(true);
  return all;
}
const count = (ev: GameEvent[], t: GameEvent['type']) => ev.filter((e) => e.type === t).length;

describe('the rescue flock (REQ-143)', () => {
  it('comes instead of the tornado: a bird takes each ball to its own spot, and the balls play on with their madness', () => {
    const w = board();
    const balls = [...trap(w, [RELEASE_STEPS - 5, 6 * 240, 6 * 240])];
    balls[0].mad = ['magma'];
    const ev = run(w, () => !!w.flock);
    const f = w.flock!, dests = f.birds.flatMap((d) => (d.dest ? [d.dest] : []));
    expect(f.birds.length).toBeGreaterThanOrEqual(FLOCK_MIN);
    expect(dests).toHaveLength(3);
    for (const [i, p] of dests.entries()) for (const q of dests.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(2 * CELL);
    const flung = new Map<number, number>();
    for (let i = 0; i < 8 * 240 && flung.size < 3; i++) {
      const held = new Set(f.birds.flatMap((d) => (d.ball ? [d.ball.id] : [])));
      ev.push(...step(w));
      for (const b of w.balls) if (held.has(b.id)) flung.set(b.id, Math.hypot(b.vx, b.vy));
      expect(w.phase).toBe('flying');
    }
    expect(flung.size).toBe(3);
    for (const v of flung.values()) expect(v).toBeCloseTo(BALL_SPEED, 0);
    expect(balls[0].mad).toEqual(['magma']);
    expect([count(ev, 'starlings'), count(ev, 'tornado'), count(ev, 'birdCatch'), count(ev, 'birdRelease')]).toEqual([1, 0, 3, 3]);
  });
  it('sends a whole flock for one ball, and is gone soon after', () => {
    const w = board();
    trap(w, [RELEASE_STEPS - 5]);
    run(w, () => !!w.flock);
    expect(w.flock!.birds.filter((d) => d.target !== undefined)).toHaveLength(1);
    run(w, () => !w.flock, 7 * 240);
  });
  it('sends a spare bird for a ball that is trapped while the flock is there', () => {
    const w = board();
    const [, late] = trap(w, [RELEASE_STEPS - 5, 0]);
    run(w, () => !!w.flock);
    late.idle = RELEASE_STEPS;
    late.idleHits = TRAP_HITS;
    step(w);
    expect(w.flock!.birds.some((d) => d.target === late.id)).toBe(true);
  });
  it('drops the balls and leaves on Recall, and the shot ends', () => {
    const w = board();
    trap(w, [RELEASE_STEPS - 5, 6 * 240]);
    run(w, () => !!w.flock?.birds.some((d) => d.ball));
    w.canRecall = true;
    recall(w);
    expect(w.flock!.birds.every((d) => !d.ball && d.leaving)).toBe(true);
    expect(w.balls.every((b) => b.state === 'falling')).toBe(true);
    run(w, () => w.phase !== 'flying', 5 * 240);
    expect(w.flock).toBeUndefined();
  });
  it('on a level with birds, seagulls make about one rescue in eight, whenever it comes', () => {
    const w = board(CAGE, { rescue: 'birds' });
    let gulls = 0;
    for (w.time = 0; w.time < 40_000; w.time += 5) gulls += gullsCome(w) ? 1 : 0;
    expect(gulls / 8000).toBeGreaterThan(0.11);
    expect(gulls / 8000).toBeLessThan(0.14);
    // The flock that comes is the one picked, and the pick uses up none of the level's random numbers.
    const seen = new Set<string>();
    for (let t = 0; t < 60; t++) {
      const v = board(CAGE, { rescue: 'birds' });
      v.time = t * 7;
      trap(v, [RELEASE_STEPS]);
      const rng = v.rng.state, ev = run(v, () => !!v.flock, 240);
      expect(v.rng.state).toBe(rng);
      expect(count(ev, v.flock!.kind)).toBe(1);
      seen.add(v.flock!.kind);
    }
    expect([...seen].sort()).toEqual(['gulls', 'starlings']);
  });
  it('is deterministic', () => {
    const go = () => { const w = board(); trap(w, [RELEASE_STEPS - 5, 6 * 240, 6 * 240]); for (let i = 0; i < 5 * 240; i++) step(w); return hashWorld(w); };
    expect(go()).toBe(go());
  });
  it('drops the ball home when no spot sees a block, and leaves other levels to the tornado', () => {
    const shut = board(['# # # . . . . #', '# 9 # . . . . .', '# # # . . . . .', '.', '. . . . . . . #']);
    trap(shut, [RELEASE_STEPS - 5]);
    const ev = run(shut, () => shut.balls.some((b) => b.state === 'falling'), 240);
    expect([count(ev, 'freed'), count(ev, 'starlings')]).toEqual([1, 0]);
    const usual = board(CAGE, { rescue: undefined });
    trap(usual, [RELEASE_STEPS - 5]);
    run(usual, () => !!usual.tornado, 240);
    expect(usual.flock).toBeUndefined();
  });
});
