// The tornado (REQ-079, DES-041).
import { describe, expect, it } from 'vitest';
import { hashWorld } from '../../src/sim/hash';
import { recall, step } from '../../src/sim/sim';
import { GATHER_STEPS, RELEASE_STEPS } from '../../src/sim/tornado';
import { BALL_SPEED, CELL, TRAP_HITS, cellY, type Ball, type GameEvent, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { X, lvl } from './helpers';

// Steel at rows 10 and 6 of column 7: a ball moving straight up and down between them is trapped.
// A 9 at the top left is the only thing left to break.
const CAGE = ['9 . . . . . . #', '.', '.', '.', '. . . . . . . #'];
const board = (rows = CAGE, opts: Record<string, unknown> = {}) => createWorld(lvl(rows, { lowestRow: 6, ...opts }));

/** Put balls in the cage, already idle for `idle[i]` steps with plenty of bounces. */
function trap(w: World, idle: number[]): Ball[] {
  w.phase = 'flying';
  w.balls = idle.map((n, i): Ball => ({
    ...makeBall(w, 0), state: 'flying', x: X(7) + (i % 3) * 4 - 4, y: cellY(8) + CELL / 2 + i * 9, vx: 0,
    vy: i % 2 ? BALL_SPEED : -BALL_SPEED, idle: n, idleHits: TRAP_HITS,
  }));
  return w.balls;
}
function runUntil(w: World, type: GameEvent['type'], max = 30 * 240): { at: number; ev: GameEvent[] } {
  const all: GameEvent[] = [];
  for (let i = 1; i <= max; i++) {
    const ev = step(w);
    all.push(...ev);
    if (ev.some((e) => e.type === type)) return { at: i, ev: all };
  }
  return { at: -1, ev: all };
}

describe('the tornado (REQ-079)', () => {
  it('comes for a ball trapped 12 s, carries it away from the trap, and flings it back into play', () => {
    const w = board();
    const [b] = trap(w, [0]);
    b.mad = ['magma'];
    const arrive = runUntil(w, 'tornado');
    expect(arrive.at).toBeGreaterThanOrEqual(RELEASE_STEPS);
    expect(arrive.at).toBeLessThan(RELEASE_STEPS + 240);
    expect(runUntil(w, 'tornadoGrab').at).toBeGreaterThan(0);
    expect(w.balls).not.toContain(b);
    const dest = { ...w.tornado!.dest };
    const rel = runUntil(w, 'tornadoRelease');
    expect(rel.at).toBeGreaterThan(0);
    expect(w.phase).toBe('flying'); // the shot waited for the tornado
    expect(w.balls).toContain(b);
    expect(b).toMatchObject({ state: 'flying', mad: ['magma'], idle: 0, idleHits: 0 });
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(BALL_SPEED, 0);
    // The release spot is clear of the cage and can see the 9.
    const col = Math.floor(dest.x / CELL), row = Math.round((cellY(0) + CELL / 2 - dest.y) / CELL);
    expect(col === 7 && row >= 6 && row <= 10).toBe(false);
    expect(runUntil(w, 'tornadoGone').at).toBeGreaterThan(0);
    expect(w.tornado).toBeUndefined();
  });

  it('takes balls idle 5 s or more along, and leaves a fresher one alone', () => {
    const w = board();
    const [a, b, c] = trap(w, [RELEASE_STEPS - 10, GATHER_STEPS + 100, 0]);
    runUntil(w, 'tornadoGrab');
    const held = w.tornado!.held.map((h) => h.ball);
    expect(held).toEqual(expect.arrayContaining([a, b]));
    expect(held).not.toContain(c);
    expect(w.balls).toContain(c);
  });

  it('is deterministic: same path, same release directions', () => {
    const run = () => { const w = board(); trap(w, [RELEASE_STEPS - 5, GATHER_STEPS, GATHER_STEPS + 50]); runUntil(w, 'tornadoRelease'); for (let i = 0; i < 100; i++) step(w); return hashWorld(w); };
    expect(run()).toBe(run());
  });

  it('drops the ball home when no spot can see a breakable block', () => {
    // The 9 is sealed in steel.
    const w = board(['# # # . . . . #', '# 9 # . . . . .', '# # # . . . . .', '.', '. . . . . . . #']);
    const [b] = trap(w, [RELEASE_STEPS - 5]);
    const r = runUntil(w, 'freed', 240);
    expect(r.at).toBeGreaterThan(0);
    expect(r.ev.some((e) => e.type === 'tornado')).toBe(false);
    expect(b.state).toBe('falling');
  });

  it('never comes on a melting-steel level', () => {
    const w = board(CAGE, { meltSteel: true });
    trap(w, [RELEASE_STEPS - 5]);
    w.balls.push({ ...makeBall(w, 1e9) }); // keeps the shot running while the steel melts
    expect(runUntil(w, 'tornado', 20 * 240).at).toBe(-1);
  });

  it('drops what it holds on Recall and dissipates', () => {
    const w = board();
    const [b] = trap(w, [RELEASE_STEPS - 5]);
    runUntil(w, 'tornadoGrab');
    w.canRecall = true;
    recall(w);
    expect(w.balls).toContain(b);
    expect(b.state).toBe('falling');
    expect(w.tornado!.phase).toBe('out');
  });
});
