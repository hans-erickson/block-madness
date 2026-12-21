import { describe, expect, it } from 'vitest';
import { fire, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, cellY, type GameEvent, type World } from '../../src/sim/types';
import { addWeb, createWorld, makeBall } from '../../src/sim/world';
import { lvl, X } from './helpers';

/** Rows (top→bottom) padded to 15 columns; column 7 is the test column. */
const col7 = (hps: string[]) => hps.map((h) => `. . . . . . . ${h}`);

function untilEvent(w: World, type: GameEvent['type'], max = 2000): GameEvent | undefined {
  for (let i = 0; i < max && w.phase === 'flying'; i++) {
    const e = step(w).find((x) => x.type === type);
    if (e) return e;
  }
  return undefined;
}
const ids = (w: World, rows: number[]) => rows.map((r) => w.grid[r][7]?.id ?? null);

describe('push blocks (REQ-050, DES-019)', () => {
  it('a ball that hits a push block becomes charged', () => {
    const w = createWorld(lvl(col7(['u5']), { lowestRow: 12 }));
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    untilEvent(w, 'hit');
    expect(w.balls[0].charged).toBe(true);
  });
  it('a charged ball pushes the block it hits and the stack above it up one row, spending the charge', () => {
    const w = createWorld(lvl(col7(['9', '9', '9']), { lowestRow: 10 })); // rows 12, 11, 10
    const before = ids(w, [10, 11, 12]);
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    step(w);
    w.balls[0].charged = true;
    const e = untilEvent(w, 'push');
    expect(e).toEqual({ type: 'push', c: 7, r0: 10, r1: 12 });
    expect(ids(w, [11, 12, 13])).toEqual(before);
    expect(w.grid[10][7]).toBeNull();
    expect(w.grid[11][7]).toMatchObject({ hp: 8 }); // the hit itself still damaged it
    expect(w.balls[0].charged).toBe(false);
  });
  it('nothing moves when there is no empty cell above the stack; the charge is still spent', () => {
    const rows = Array.from({ length: 10 }, () => '9'); // rows 19 .. 10
    const w = createWorld(lvl(col7(rows), { lowestRow: 10 }));
    const before = ids(w, [10, 15, 19]);
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    step(w);
    w.balls[0].charged = true;
    expect(untilEvent(w, 'hit')).toBeDefined();
    step(w);
    expect(ids(w, [10, 15, 19])).toEqual(before);
    expect(w.balls[0].charged).toBe(false);
  });
  it('a ball in the target cell stops the push (hit from above)', () => {
    const w = createWorld(lvl(col7(['9']), { lowestRow: 10 }));
    const id = w.grid[10][7]!.id;
    w.phase = 'flying';
    const b = makeBall(w, 0);
    Object.assign(b, { state: 'flying', x: X(7), y: cellY(11) + CELL / 2, vx: 0, vy: BALL_SPEED, charged: true });
    w.balls = [b];
    expect(untilEvent(w, 'hit')).toBeDefined();
    step(w);
    expect(w.grid[10][7]?.id).toBe(id);
    expect(b.charged).toBe(false);
  });
  it('a spider standing on the stack rides up with it', () => {
    const w = createWorld(lvl(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9'], { lowestRow: 10, volley: 1, spiders: [{ atShot: 1, col: 7 }] }));
    // Keep the shot in flight with a ball that never launches, so the spider can land.
    w.phase = 'flying';
    w.spiders[0].state = 'descending';
    const idle = makeBall(w, 1e9);
    w.balls = [idle];
    for (let i = 0; i < 3000 && (w.spiders[0].state as string) !== 'crawling'; i++) step(w);
    const s = w.spiders[0];
    expect(s.lane).toBe(11);
    // A charged ball hits the block under the spider's column from below.
    const c = Math.floor(s.x / CELL);
    s.curl = 1e6; // keep it in place
    const b = makeBall(w, 0);
    Object.assign(b, { state: 'flying', x: c * CELL + CELL / 2, y: cellY(9) + CELL / 2, vx: 0, vy: -BALL_SPEED, charged: true });
    w.balls = [idle, b];
    const e = untilEvent(w, 'push');
    expect(e).toMatchObject({ c, r0: 10, r1: 10 });
    expect(s.lane).toBe(12);
  });

  it('a spider pushed up against steel is crushed and falls, and the fall pays (REQ-127)', () => {
    // The spider stands in row 11 on the blocks; steel set in row 12 above it once it has landed.
    const w = createWorld(lvl(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9'], { lowestRow: 10, volley: 1, spiders: [{ atShot: 1, col: 7 }] }));
    const steel = createWorld(lvl(['# 1'], { lowestRow: 10 })).grid[10][0];
    w.phase = 'flying';
    w.spiders[0].state = 'descending';
    const idle = makeBall(w, 1e9);
    w.balls = [idle];
    for (let i = 0; i < 3000 && (w.spiders[0].state as string) !== 'crawling'; i++) step(w);
    const s = w.spiders[0];
    expect(s.lane).toBe(11);
    const c = Math.floor(s.x / CELL);
    s.curl = 1e6; // keep it in place
    w.grid[12][c] = steel;
    const b = makeBall(w, 0);
    Object.assign(b, { state: 'flying', x: c * CELL + CELL / 2, y: cellY(9) + CELL / 2, vx: 0, vy: -BALL_SPEED, charged: true });
    w.balls = [idle, b];
    const all: GameEvent[] = [];
    for (let i = 0; i < 2000 && !all.some((e) => e.type === 'push'); i++) all.push(...step(w));
    expect(all.find((e) => e.type === 'spiderFall')).toMatchObject({ pays: true, crushed: true });
    expect(w.spiders).not.toContain(s);
  });
  it('a push presses the blocks under a web into it: the web stays, its spider is crushed, and its balls fly out of the cell the column left (REQ-127)', () => {
    // Rows 10 and 11 hold blocks; the web is in row 12 with steel right above it in row 13.
    const w = createWorld(lvl(col7(['#', '.', '9', '9']), { lowestRow: 10 }));
    addWeb(w, 12, 7, 'standard', 5, 2);
    const steelId = w.grid[13][7]!.id, top = w.grid[11][7]!.id, bottom = w.grid[10][7]!.id;
    const spider = w.spiders[0];
    w.phase = 'flying';
    const b = makeBall(w, 0);
    Object.assign(b, { state: 'flying', x: X(7), y: cellY(9) + CELL / 2, vx: 0, vy: -BALL_SPEED, charged: true });
    w.balls = [b];
    const all: GameEvent[] = [];
    for (let i = 0; i < 2000 && !all.some((e) => e.type === 'push'); i++) all.push(...step(w));
    expect(all.find((e) => e.type === 'spiderFall')).toMatchObject({ pays: true, crushed: true });
    expect(all.find((e) => e.type === 'webBreak')).toMatchObject({ r: 12, c: 7, held: 2 });
    expect(w.spiders).not.toContain(spider);
    expect(w.webs).toHaveLength(0);
    expect(w.captured).toBe(0);
    expect(ids(w, [10, 11, 12, 13])).toEqual([null, bottom, top, steelId]);
    const out = w.balls.filter((x) => x !== b);
    expect(out).toHaveLength(2);
    for (const o of out) {
      expect(o.state).toBe('flying');
      expect(Math.floor(o.x / CELL)).toBe(7);
      expect(o.y).toBeCloseTo(cellY(10) + CELL / 2);
    }
  });
  it('a web on top of the stack with room above rides up with it, and its spider is not crushed (REQ-127)', () => {
    const w = createWorld(lvl(col7(['#', '.', '.', '9', '9']), { lowestRow: 10 })); // steel in row 14, room in 12 and 13
    addWeb(w, 12, 7, 'standard', 5, 2);
    const web = w.grid[12][7]!.id;
    w.phase = 'flying';
    const b = makeBall(w, 0);
    Object.assign(b, { state: 'flying', x: X(7), y: cellY(9) + CELL / 2, vx: 0, vy: -BALL_SPEED, charged: true });
    w.balls = [b];
    const all: GameEvent[] = [];
    for (let i = 0; i < 2000 && !all.some((e) => e.type === 'push'); i++) all.push(...step(w));
    expect(all.some((e) => e.type === 'spiderFall' || e.type === 'webBreak')).toBe(false);
    expect(w.grid[13][7]?.id).toBe(web);
    expect(w.webs).toHaveLength(1);
    expect(w.spiders[0].y).toBeCloseTo(cellY(13) + CELL / 2);
  });
});

describe('steel push blocks (REQ-050)', () => {
  it('a steel push block charges the ball, takes no damage, and is never pushed', () => {
    const w = createWorld(lvl(col7(['U . . . . . . 9']), { lowestRow: 12 }));
    const id = w.grid[12][7]!.id;
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    step(w);
    w.balls[0].charged = true; // already charged: it keeps the charge and pushes nothing
    expect(untilEvent(w, 'hit')).toBeDefined();
    for (let i = 0; i < 3; i++) step(w);
    expect(w.grid[12][7]).toMatchObject({ id, kind: 'push', steel: true });
    expect(w.balls[0].charged).toBe(true);
  });
  it('a breakable push block that hides one leaves a steel push block when it breaks', () => {
    const w = createWorld(lvl(col7(['U1']), { lowestRow: 12 }));
    expect(w.grid[12][7]).toMatchObject({ kind: 'push', hp: 1, hidesPush: true });
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    expect(untilEvent(w, 'pushReveal')).toEqual({ type: 'pushReveal', r: 12, c: 7 });
    expect(w.grid[12][7]).toMatchObject({ kind: 'push', steel: true });
    expect(w.balls[0].charged).toBe(true);
  });
  it('a steel push block is not breakable: a level of only those is refused', () => {
    expect(() => lvl(col7(['U']))).toThrow();
  });
});
