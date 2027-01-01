// The tornado (REQ-079, DES-041).
import { describe, expect, it } from 'vitest';
import { hashWorld } from '../../src/sim/hash';
import { recall, step } from '../../src/sim/sim';
import { AGAIN_STEPS, GATHER_STEPS, RELEASE_STEPS, TORNADO_MAX, gemRooms, releaseSpots, trapRoom } from '../../src/sim/tornado';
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
  it('comes for a ball bouncing between a steel fire block and a steel ice block: changing element back and forth is no progress', () => {
    const w = board(['9 . . . . . . #f', '.', '.', '.', '. . . . . . . #i']);
    const [b] = trap(w, [0]);
    b.idleHits = 0;
    let changes = 0, at = -1;
    for (let i = 1, last = b.mutation; i <= 20 * 240 && at < 0; i++) {
      if (step(w).some((e) => e.type === 'tornado')) at = i;
      if (b.mutation !== last) { changes += 1; last = b.mutation; }
    }
    expect(changes).toBeGreaterThan(4); // it kept changing element
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(12 * 240);
  });
  it('comes for a ball that keeps pressing a timer switch: only its first press is progress (snapshot 20261229-172912-p48)', () => {
    const w = board(['9 . D@1 . . . . #', '.', '.', '.', '. . . . . . . S1t']);
    const [b] = trap(w, [0]);
    b.idleHits = 0;
    let presses = 0, at = -1;
    for (let i = 1; i <= 20 * 240 && at < 0; i++) {
      const ev = step(w);
      presses += ev.filter((e) => e.type === 'switch').length;
      if (ev.some((e) => e.type === 'tornado')) at = i;
    }
    expect(presses).toBeGreaterThan(1); // the timer ran out and it pressed again
    expect(at).toBeGreaterThan(RELEASE_STEPS);
    expect(at).toBeLessThan(10 * 240);
  });
  it('comes for a ball trapped 8 s, carries it away from the trap, and flings it back into play', () => {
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

  it('sees through an open door: a block behind one still brings the tornado (snapshot 20261221-024656-p21)', () => {
    // The 9 is walled in steel but for an open door below it; with the door shut, the ball would drop "stuck".
    const play = (door: string) => {
      const w = board(['# # # . . . . #', '# 9 # . . . . .', `# ${door} # . . . . .`, '.', 'S1 . . . . . . #']);
      trap(w, [RELEASE_STEPS - 5]);
      const r = runUntil(w, 'tornado', 240);
      return r.at > 0;
    };
    expect(play('d@1')).toBe(true);
    expect(play('D@1')).toBe(false);
  });

  it('no trapped ball drops "stuck" once the last block is gone: they halt (snapshot 20261208-050632-switchback)', () => {
    const w = board();
    trap(w, [RELEASE_STEPS - 5, RELEASE_STEPS - 5]);
    w.grid[10][0] = null; // the last breakable block is gone
    w.haltAt = w.time;
    const r = runUntil(w, 'freed', 3 * 240);
    expect(r.at).toBe(-1);
    expect(r.ev.some((e) => e.type === 'tornado')).toBe(false);
  });

  // Second Wind's shape: an emptied top room above a steel row with two up gates (cols 2 and 12).
  const ROOM = ['.', '.', '# # ^ # # # # # # # # # ^ # #', '.', '3 3 3 . . . . . . . . . . 3 3'];
  const GATE_ROW = 12;
  /** Balls in the top room, bouncing straight up and down at column `col`. */
  function inRoom(w: World, idle: number[], col = 10): Ball[] {
    w.phase = 'flying';
    w.balls = idle.map((n, i): Ball => ({
      ...makeBall(w, 0), state: 'flying', x: X(col) + i * 5, y: cellY(16) + i * 13, vx: 0,
      vy: i % 2 ? BALL_SPEED : -BALL_SPEED, idle: n, idleHits: TRAP_HITS,
    }));
    return w.balls;
  }
  const gateDir = (w: World, c: number) => { const g = w.grid[GATE_ROW][c]; return g && g.t === 'gate' ? g.dir : null; };

  it('finds the closed room, its entry gates, and whether anything is left in it', () => {
    const w = board(ROOM, { lowestRow: 10 });
    const [b] = inRoom(w, [0]);
    const room = trapRoom(w, b)!;
    expect(room.hasWork).toBe(false);
    expect(room.gates).toEqual(expect.arrayContaining([{ r: GATE_ROW, c: 2 }, { r: GATE_ROW, c: 12 }]));
    const open = board();
    expect(trapRoom(open, trap(open, [0])[0])).toBeNull(); // the cage reaches the field below
  });

  it('takes every ball in an emptied room, and leaves its gates as they are', () => {
    const w = board(ROOM, { lowestRow: 10 });
    const [a, fresh] = inRoom(w, [RELEASE_STEPS - 10, 0]);
    expect(runUntil(w, 'tornadoGrab').at).toBeGreaterThan(0);
    expect(w.tornado!.held.map((h) => h.ball)).toEqual(expect.arrayContaining([a, fresh]));
    expect(runUntil(w, 'tornadoRelease').at).toBeGreaterThan(0);
    expect([gateDir(w, 2), gateDir(w, 12)]).toEqual(['up', 'up']);
  });

  it('on a sealing level, takes the balls to each gate, nearest first, and leaves rubble there before it lets go (REQ-091)', () => {
    const w = board(ROOM, { lowestRow: 10, seal: true });
    inRoom(w, [RELEASE_STEPS - 10, 0]);
    const r = runUntil(w, 'tornadoRelease');
    expect(r.at).toBeGreaterThan(0);
    const order = r.ev.filter((e) => ['tornadoGrab', 'rubble', 'tornadoRelease'].includes(e.type)).map((e) => (e.type === 'rubble' ? e.c : e.type));
    expect(order).toEqual(['tornadoGrab', 12, 2, 'tornadoRelease']);
    for (const c of [2, 12]) expect(w.grid[GATE_ROW][c]).toMatchObject({ t: 'block', kind: 'steel', rubble: true });
  });

  it("on a sealing level, leaves a room's gates alone while it still has a block to break (REQ-091)", () => {
    const w = board(['3 . . . . . . . . . . . . . .', ...ROOM], { lowestRow: 10, seal: true });
    inRoom(w, [RELEASE_STEPS - 10]);
    expect(runUntil(w, 'tornadoRelease').at).toBeGreaterThan(0);
    expect([gateDir(w, 2), gateDir(w, 12)]).toEqual(['up', 'up']);
  });

  it('counts wall and ceiling bounces: a ball flying wall to wall in the room gets its tornado after 8 s', () => {
    const w = board(ROOM, { lowestRow: 10 });
    const [b] = inRoom(w, [0]);
    b.idleHits = 0;
    b.vx = -BALL_SPEED * 0.995; b.vy = BALL_SPEED * 0.0998; // almost level, like the play-test snapshot
    const r = runUntil(w, 'tornado');
    // About two bounces a second, so the 30 bounces take a little longer than the 8 s.
    expect(r.at).toBeGreaterThanOrEqual(RELEASE_STEPS);
    expect(r.at).toBeLessThan(12 * 240);
  });

  it('comes after 4 s once the attempt has had a tornado', () => {
    const w = board();
    trap(w, [RELEASE_STEPS - 5]);
    expect(runUntil(w, 'tornadoGone').at).toBeGreaterThan(0);
    trap(w, [0]);
    const again = runUntil(w, 'tornado');
    expect(again.at).toBeGreaterThanOrEqual(AGAIN_STEPS);
    expect(again.at).toBeLessThan(AGAIN_STEPS + 240);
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

describe('balls the tornado touches but does not take (REQ-079)', () => {
  it('takes 12, and throws the others another way, once each, with a fresh trap timer', () => {
    const w = board(), balls = trap(w, Array<number>(TORNADO_MAX + 3).fill(RELEASE_STEPS - 1));
    for (const [i, b] of balls.entries()) b.y = cellY(8) + CELL / 2 + (i % 5) * 9; // all inside the cage
    const { ev } = runUntil(w, 'tornadoGrab');
    expect(ev.find((e) => e.type === 'tornadoGrab')).toMatchObject({ n: TORNADO_MAX });
    const left = balls.filter((b) => !w.tornado!.held.some((h) => h.ball === b));
    expect(left).toHaveLength(3);
    for (let i = 0; i < 60; i++) step(w);
    const thrown = left.filter((b) => w.tornado!.touched?.includes(b.id));
    expect(thrown.length).toBeGreaterThan(0);
    expect(new Set(w.tornado!.touched).size).toBe(w.tornado!.touched!.length);
    for (const b of thrown) expect(b.idle).toBeLessThan(RELEASE_STEPS / 2);
    expect(thrown.some((b) => Math.abs(b.vx) > 1)).toBe(true); // it no longer goes straight up and down
  });
  it('leaves alone balls out of its reach', () => {
    const w = board(), [, far] = trap(w, [RELEASE_STEPS - 1, 0]);
    far.x = X(13); far.y = cellY(1); far.vx = 0; far.vy = -BALL_SPEED;
    runUntil(w, 'tornadoGrab');
    expect(w.tornado!.touched ?? []).not.toContain(far.id);
  });
});

describe("a gem's closed room is no place to be set down (REQ-079, REQ-143)", () => {
  // The room at the top right holds a gem and a 9; the door below it is its only way in.
  const room = (gem: string, door: string) => ['9 . . . . . . . . # # # # # .', `. . . . . . . . . # 9 . ${gem} # .`, '. . . . . . . . . # . . . # .', `. . . . . . . . . # # ${door} # # .`, '. . . . . . . . . . . S1 . . .'];
  const at = (gem: string, door: string) => board(room(gem, door), { lowestRow: 11 });
  const inRoom = (w: World) => releaseSpots(w, 0, { x: X(1), y: cellY(3) }, 0).filter((s) => s.x > X(9) && s.x < X(13) && s.y < cellY(12) && s.y > cellY(15));
  it('no spot is in it, whether its door is shut or open; without the gem there are some', () => {
    expect(gemRooms(at('*9', 'D@1')).size).toBe(4);
    expect(inRoom(at('*9', 'D@1'))).toHaveLength(0);
    expect(inRoom(at('*9', 'd@1'))).toHaveLength(0);
    expect(inRoom(at('.', 'D@1')).length).toBeGreaterThan(0);
  });
  it('a gem that free cells lead to from below has no such room', () => {
    const w = board(room('*9', '.').slice(0, 4), { lowestRow: 11 });
    expect(gemRooms(w).size).toBe(0);
    expect(inRoom(w).length).toBeGreaterThan(0);
  });
});

describe('a level with locked rooms (REQ-154)', () => {
  const rows = (door: string) => ['9 . . . . . . . . # # # # # .', '. . . . . . . . . # 9 . . # .', '. . . . . . . . . # . . . # .', `. . . . . . . . . # # ${door} # # .`, '. . . . . S1 . . . . . . . . .'];
  const inRoom = (door: string, locked: boolean) => releaseSpots(board(rows(door), { lowestRow: 11, ...(locked ? { locked: true } : {}) }), 0, { x: X(1), y: cellY(3) }, 0).filter((s) => s.x > X(9) && s.x < X(13) && s.y < cellY(12) && s.y > cellY(15)).length;
  it('no rescue sets a ball down in a room until its door opens; one-way gates never count as a way in', () => {
    expect(inRoom('D@1', true)).toBe(0);
    expect(inRoom('d@1', true)).toBeGreaterThan(0);
    expect(inRoom('D@1', false)).toBeGreaterThan(0);
  });
  it('a trap door locks the room above it until it swings', () => {
    const w = board(['9 . . # . . . . . . . . . . .', '. . . # . . . . . . . . . . .', '. . . . . . . . . . . . . . .', '. . . . . . . . . . . . . . .', '. . . . . . . . . . . . . . .', '. . . . . S1 . . . . . . . . .'], { lowestRow: 14, locked: true, paddles: [{ row: 17, col: 3, len: 4, from: 'left', to: 'down', ch: '1' }] });
    const spots = () => releaseSpots(w, 0, { x: X(12), y: cellY(3) }, 0).filter((s) => s.x < X(3) && s.y < cellY(17)).length;
    expect(spots()).toBe(0);
    w.paddles![0].on = true;
    expect(spots()).toBeGreaterThan(0);
  });
});
