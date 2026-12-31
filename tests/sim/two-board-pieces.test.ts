// Spiders, webs, paddles, walls, and refill rows on either board (REQ-144, DES-077).
import { describe, expect, it } from 'vitest';
import { VIEWER } from '../../src/app/fx-scripts';
import { cloneWorld } from '../../src/sim/clone';
import { hashWorld } from '../../src/sim/hash';
import { parseLevel } from '../../src/sim/level';
import { previewPath } from '../../src/sim/physics';
import { fire, recall, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, LAUNCH_Y, type Ball, type GameEvent, type World } from '../../src/sim/types';
import { createWorld, makeBall, onPlane, wallOccupies } from '../../src/sim/world';
import { X, lvl } from './helpers';

const pad = (r: string) => { const t = r.split(' '); while (t.length < 15) t.push('.'); return t.join(' '); };
const UP = { x: 0, y: -1 };
const FULL = '9 9 9 9 9 9 9 9 9 9 9 9 9 9 9';
/** Board A and B of the same height, with the top row at row 14. */
const json = (a: string[], b: string[], opts: Record<string, unknown> = {}) => ({ lowestRow: 15 - a.length, back: b.map(pad), ...opts, rows: a.map(pad) });
const two = (a: string[], b: string[], opts: Record<string, unknown> = {}): World => { const { rows, ...rest } = json(a, b, opts); return createWorld(lvl(rows as string[], rest)); };
const errors = (o: Record<string, unknown>) => parseLevel({ id: 1, name: 'x', seed: 1, volley: 3, madness: 'mitosis', stars: { three: 2, two: 4 }, ...o }).errors.map((e) => `${e.path}: ${e.message}`);
/** A ball flying straight up from the launch line in column c of a board. */
const ball = (w: World, c: number, plane: 0 | 1): Ball => ({ ...makeBall(w, 0), state: 'flying', plane, x: X(c), y: LAUNCH_Y - 20, vx: 0, vy: -BALL_SPEED });
/** Step to the end of the shot, or until `done`; returns the events. */
function run(w: World, done: () => boolean = () => false, max = 40 * 240): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < max && w.phase === 'flying' && !done(); i++) { all.push(...step(w)); if (w.canRecall) recall(w); }
  return all;
}
const of = <T extends GameEvent['type']>(ev: GameEvent[], t: T) => ev.filter((e): e is Extract<GameEvent, { type: T }> => e.type === t);

describe('the loader (REQ-144)', () => {
  const A = [FULL, '.', '. . T', '.', '. . . . . . . . . S1'], B = [FULL, '.', '.', '. . 5', '.'];
  const paddle = { row: 11, col: 9, len: 3, from: 'right', to: 'up', ch: '1' }, wall = { axis: 'h', row: 11, col: 5, len: 2 };
  it('takes each piece on either board, A unless it says so', () => {
    expect(errors(json(A, B, { paddles: [{ ...paddle, board: 'B' }], walls: [{ ...wall, board: 'B' }, wall], webs: [{ row: 12, col: 12, board: 'B' }, { row: 12, col: 12 }], spiders: [{ atShot: 1, col: 4, board: 'B' }, { atShot: 2, col: 4 }], refillBack: '# . . . . . . . . . . . . . #' }))).toEqual([]);
  });
  it('checks each against its own board, with the tunnels that both share', () => {
    const at = (o: Record<string, unknown>) => errors(json([...A], [...B], { paddles: [paddle], ...o }));
    for (const [list, o] of [['webs', { row: 11, col: 2 }], ['walls', { ...wall, col: 2 }]] as const) {
      expect(at({ [list]: [{ ...o, board: 'B' }] })[0]).toContain('overlaps a cell at row 11');
      expect(at({ [list]: [o] })).toEqual([]);
    }
    expect(at({ webs: [{ row: 12, col: 2, board: 'B' }] })[0]).toContain('overlaps'); // the tunnel's other end
    expect(at({ paddles: [{ ...paddle, row: 10, col: 2, board: 'B' }] })[0]).toContain('would hit something at row 11 col 2');
  });
  it('refuses a board on a one-board level, any other board, and a second refill row without a second board', () => {
    const one = { rows: A.map((r) => pad(r).replace('T', '.')), lowestRow: 10, paddles: [paddle] };
    expect(errors(one)).toEqual([]);
    expect(errors({ ...one, walls: [{ ...wall, board: 'B' }] })[0]).toContain('board must be');
    expect(errors({ ...one, spiders: [{ atShot: 1, col: 1, board: 'A' }] })[0]).toContain('board must be');
    expect(errors({ ...one, refillBack: FULL.replace(/9/g, '#') })[0]).toContain('needs a second board');
    expect(errors(json(A, B, { paddles: [paddle], webs: [{ row: 12, col: 12, board: 'C' }] }))[0]).toContain('board must be');
  });
});

describe('spiders and webs on board B (REQ-144)', () => {
  const HOLE = ['9 9 9 9 9 . 9 9 9 9 9 9 9 9 9', '.', '.'];
  it('a spider comes down on its own board and webs the hole there; board A never sees it', () => {
    const w = two([FULL, '.', '.'], HOLE, { spiders: [{ atShot: 1, col: 3, board: 'B' }] });
    expect([w.spiders.length, w.back!.spiders.length]).toEqual([0, 1]);
    fire(w, UP);
    w.balls = [{ ...ball(w, 1, 0), state: 'queued', fireAt: 1e9 }]; // keeps the shot going
    const ev: GameEvent[] = [];
    for (let i = 0; i < 20 * 240 && !of(ev, 'web').length; i++) ev.push(...step(w));
    expect(of(ev, 'web').map((e) => e.plane)).toEqual([1]);
    expect(w.back!.grid[14][5]).toMatchObject({ kind: 'web' });
    expect([w.webs.length, w.back!.webs.length]).toEqual([0, 1]);
    expect(w.grid[14][5]).toMatchObject({ kind: 'std' });
  });
  it('a web catches balls of its board, comes down with the rows, and lets them go on that board', () => {
    const w = two([FULL, '.', '.'], [FULL, '.', '.'], { webs: [{ row: 12, col: 5, webHp: 4, balls: 1, board: 'B' }], volley: 6 });
    expect(w.captured).toBe(1);
    w.phase = 'flying';
    w.balls = [ball(w, 5, 1), ball(w, 9, 0)];
    run(w);
    expect(w.back!.webs[0].balls).toHaveLength(2);
    expect(w.captured).toBe(2);
    expect(w.back!.grid[11][5]).toMatchObject({ kind: 'web' });
    const s = w.back!.spiders[0];
    expect(Math.floor(s.y / CELL)).toBe(19 - 11); // it sits in its block
    // Each ball costs the web 1 HP; the one that brings it to 0 frees the rest.
    w.phase = 'flying';
    w.balls = [0, 1, 2, 3].map((i) => ({ ...ball(w, 5, 1), y: LAUNCH_Y - 20 + 60 * i }));
    let free: Ball[] = [];
    const ev = run(w, () => { if (!w.back!.webs.length && !free.length) free = [...w.balls]; return free.length > 0; });
    expect(of(ev, 'webBreak').map((e) => [e.plane, e.held! > 0])).toEqual([[1, true]]);
    expect(free.length).toBeGreaterThan(0);
    expect(free.every((b) => b.plane === 1)).toBe(true);
    expect([w.captured, w.back!.spiders.length]).toEqual([0, 0]);
  });
  it('a ball on A flies through where the web is on B', () => {
    const w = two([FULL, '.', '.'], [FULL, '.', '.'], { webs: [{ row: 12, col: 5, board: 'B' }] });
    w.phase = 'flying';
    w.balls = [ball(w, 5, 0)];
    const ev = run(w);
    expect(of(ev, 'capture')).toHaveLength(0);
    expect(w.grid[13][5]).toMatchObject({ hp: 8 });
  });
  it('a push on B carries the web there up, and says that it is behind', () => {
    const w = two([FULL, '.', '.', '.'], ['.', '.', '. . . . . . . . . . . . . . 9', '. . . . . 9'], { webs: [{ row: 12, col: 5, board: 'B' }] });
    w.phase = 'flying';
    w.balls = [{ ...ball(w, 5, 1), charged: true }];
    const ev = run(w, () => w.back!.grid[13][5] !== null);
    expect(w.back!.grid[13][5]).toMatchObject({ kind: 'web' });
    expect(of(ev, 'push').map((e) => e.plane)).toEqual([1]);
    expect(w.back!.spiders[0].y).toBeCloseTo((19 - 13 + 0.5) * CELL);
  });
  it('once a board is clear, its spiders leave and no more come, so it stays clear', () => {
    const w = two([FULL, '.', '.'], ['# # . # # . . 1', '.', '.'], { spiders: [{ atShot: 1, col: 13, board: 'B' }, { atShot: 2, col: 1, board: 'B' }, { atShot: 2, col: 2 }] });
    fire(w, UP);
    w.balls = [ball(w, 7, 1)];
    const ev = run(w, () => !w.back!.spiders.length);
    expect(of(ev, 'boardClear').map((e) => e.board)).toEqual(['B']);
    expect(of(ev, 'web')).toHaveLength(0);
    run(w);
    expect(w.phase).toBe('aiming');
    expect([w.spiders.length, w.back!.spiders.length]).toEqual([1, 0]);
  });
  it('a web that comes down to the red line on B ends the level', () => {
    const w = two(['9', '.', '.', '.', '.'].map(pad), ['.', '.', '.', '.', '.'], { lowestRow: 1, webs: [{ row: 1, col: 5, board: 'B' }] });
    w.phase = 'flying';
    w.balls = [ball(w, 9, 0)];
    run(w);
    expect(w.phase).toBe('failed');
  });
});

describe('paddles, walls, and refill rows on board B (REQ-144)', () => {
  const A = [FULL, '.', '.', '. . . . . . . . . S1', '.'], B = [FULL, '.', '.', '.', '.'];
  const paddles = [{ row: 11, col: 3, len: 3, from: 'right', to: 'up', ch: '1', board: 'B' }];
  it('a switch on A swings a paddle on B, which stops only balls of B', () => {
    const w = two(A, B, { paddles });
    w.phase = 'flying';
    const [a, b, s] = (w.balls = [ball(w, 5, 0), ball(w, 5, 1), { ...ball(w, 9, 0), y: 1040, state: 'queued', fireAt: 400 }]);
    const ev = run(w, () => w.time > 300);
    expect(of(ev, 'hit').map((e) => e.plane)).toEqual([undefined]); // only a reached a block
    expect([a, b].every((o) => o.state === 'returned')).toBe(true);
    const swing = run(w, () => w.back!.paddles![0].k === 1);
    expect(of(swing, 'paddle')).toHaveLength(1);
    expect(s.plane).toBe(0);
    expect(w.paddles).toEqual([]);
    run(w);
    expect(w.back!.paddles![0]).toMatchObject({ row: 10, on: true, k: 1 }); // it comes down with its rows
  });
  it('a switch in the bottom row stays there for a paddle on the other board', () => {
    const w = two(['9', '.', '.', '.', '. . . . . . . . . S1'], ['9', '.', '.', '.', '.'], { lowestRow: 1, paddles: [{ ...paddles[0], row: 8 }] });
    for (let i = 0; i < 2; i++) { w.phase = 'flying'; w.balls = [ball(w, 12, 0)]; run(w); }
    expect(w.grid[0][9]).toMatchObject({ t: 'switch' });
  });
  it('the aim line bounces off the paddle of the board in front', () => {
    const w = two(A, B, { paddles });
    w.launcherX = X(5);
    const top = () => Math.min(...previewPath(w, UP, 1).map((p) => p.y));
    const before = top();
    w.flipped = true;
    expect(top()).toBeGreaterThan(before + 2 * CELL);
  });
  it('a wall slides on its own board, and is in the way there only', () => {
    const w = two(A.map((r) => r.replace('S1', '.')), B, { walls: [{ axis: 'h', row: 11, col: 4, len: 3, range: [2, 8], board: 'B' }] });
    expect([w.walls.length, w.back!.walls.length]).toEqual([0, 1]);
    expect([0, 1].map((p) => onPlane(w, p as 0 | 1, () => wallOccupies(w, 11, 5)))).toEqual([false, true]);
    const x0 = w.back!.walls[0].x;
    w.phase = 'flying';
    w.balls = [ball(w, 5, 0)];
    run(w, () => w.time > 60);
    expect(w.back!.walls[0].x).not.toBe(x0);
  });
  it('each board refills its own top row', () => {
    const w = two(['9', '.'], ['9', '.'], { lowestRow: 10, refill: 'O . . . . . . . . . . . . . .', refillBack: '. # . . . . . . . . . . . . .' });
    w.phase = 'flying';
    w.balls = [ball(w, 9, 0)];
    run(w);
    expect([w.grid[19][0]?.t, w.grid[19][1], w.back!.grid[19][0], (w.back!.grid[19][1] as { kind?: string }).kind]).toEqual(['bumper', null, null, 'steel']);
  });
  it('is deterministic and survives a copy, with everything on both boards', () => {
    const w = two(A, ['9 9 9 9 . 9 9', '.', '.', '.', '.'], {
      paddles: [...paddles, { row: 11, col: 11, len: 3, from: 'right', to: 'up', ch: '1' }], walls: [{ axis: 'h', row: 13, col: 4, len: 3, range: [2, 8], board: 'B' }],
      spiders: [{ atShot: 1, col: 3, board: 'B' }, { atShot: 1, col: 3 }], webs: [{ row: 13, col: 10, board: 'B', balls: 1 }], volley: 8,
    });
    const go = (v: World) => { for (let s = 0; s < 3 && v.phase === 'aiming'; s++) { fire(v, { x: 0.3 * (s - 1), y: -1 }); v.balls.forEach((b, i) => (b.plane = (i % 2) as 0 | 1)); run(v); } return hashWorld(v); };
    expect(go(cloneWorld(w))).toBe(go(w));
  });
});

it.each([['spiderBehind', ['web', 'capture', 'release', 'planeFlip']], ['paddleBehind', ['paddle', 'planeFlip']]] as const)('the viewer entry %s shows all of it', (id, want) => {
  const s = VIEWER.find((v) => v.id === id)!.stage(), ev: GameEvent[] = [];
  for (let i = 0; i < s.simulate * 240 && s.world.phase === 'flying'; i++) ev.push(...step(s.world));
  for (const t of want) expect(ev.some((e) => e.type === t), t).toBe(true);
});
