import { describe, expect, it } from 'vitest';
import { previewPath, stepBall } from '../../src/sim/physics';
import { Rules, gameHandler } from '../../src/sim/rules';
import { fire, recall, runShot, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, HALT_STEPS, VISIBLE_ROWS, cellX, cellY, type World } from '../../src/sim/types';
import { createWorld, makeBall, wallOccupies } from '../../src/sim/world';
import { X, lvl } from './helpers';

describe('bumpers (REQ-028)', () => {
  it('deflect balls and are indestructible', () => {
    const w = createWorld(lvl(['. . . O . . 9']));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.grid[3][3]).toMatchObject({ t: 'bumper' });
    expect(Math.abs(w.launcherX - X(3))).toBeLessThan(5); // came straight back down
  });
});

describe('portals (REQ-028)', () => {
  it('a ball entering A exits B with unchanged velocity, without looping', () => {
    const w = createWorld(lvl(['. . . . . . 9', '. Pa . . . Pa .'], { lowestRow: 3 }));
    const ev: never[] = [];
    const h = gameHandler(w, new Rules(w, ev), ev, []);
    const b = makeBall(w, 0);
    const ax = cellX(1) + CELL / 2, ay = cellY(3) + CELL / 2;
    Object.assign(b, { x: ax, y: ay + 40, vx: 0, vy: -BALL_SPEED, state: 'flying' });
    let teleported = false;
    for (let i = 0; i < 20; i++) {
      stepBall(w, b, h);
      if (b.x > cellX(5)) teleported = true;
    }
    expect(teleported).toBe(true);
    expect(b.vx).toBe(0);
    expect(b.vy).toBe(-BALL_SPEED);
    expect(b.x).toBeCloseTo(cellX(5) + CELL / 2, 6);
    expect(b.y).toBeLessThan(cellY(3)); // carried on upward past B
  });
});

describe('moving walls (REQ-029, DES-018)', () => {
  const L = () => lvl(['9 . . . . . 9', '. . . . . . .'], { lowestRow: 4, walls: [{ row: 5, col: 2, len: 2, range: [2, 4] }] });
  it('slide continuously within their range while balls fly, and stay still while aiming', () => {
    const w = createWorld(L());
    const x0 = w.walls[0].x;
    expect(x0).toBe(cellX(2));
    step(w); // aiming: nothing moves
    expect(w.walls[0].x).toBe(x0);
    w.launcherX = X(12);
    fire(w, { x: 0.0001, y: -1 });
    const xs: number[] = [];
    while (w.phase === 'flying') { step(w); if (w.phase === 'flying') xs.push(w.walls[0].x); }
    expect(xs[0]).toBeGreaterThan(x0);
    expect(xs[0]).toBeLessThan(x0 + 1); // slow: 1 cell per second
    for (const x of xs) { expect(x).toBeGreaterThanOrEqual(cellX(2)); expect(x).toBeLessThanOrEqual(cellX(4)); }
  });
  it('turn around at the ends of their range', () => {
    const w = createWorld(L());
    w.walls[0].speed = 480; // faster, to cover the range within one shot
    w.launcherX = X(12);
    fire(w, { x: 0.0001, y: -1 });
    const xs: number[] = [];
    while (w.phase === 'flying') { step(w); xs.push(w.walls[0].x); }
    expect(Math.max(...xs)).toBe(cellX(4));
    expect(xs[xs.length - 1]).toBeLessThan(cellX(4));
  });
  it('turn around at a block in their row', () => {
    const w = createWorld(lvl(['. . . . . . 9'], { lowestRow: 5, walls: [{ row: 5, col: 2, len: 2, range: [2, 8], speed: 480 }] }));
    w.launcherX = X(12);
    fire(w, { x: 0.0001, y: -1 });
    let maxX = 0;
    while (w.phase === 'flying') { step(w); maxX = Math.max(maxX, w.walls[0].x); }
    expect(maxX + 2 * CELL).toBeLessThanOrEqual(cellX(6)); // never overlaps the block in column 6
  });
  it('reflect balls and the preview accounts for them', () => {
    const w = createWorld(L());
    w.launcherX = X(2);
    const pts = previewPath(w, { x: 0.0001, y: -1 }, 1);
    const top = Math.min(...pts.map((p) => p.y));
    expect(top).toBeGreaterThan(cellY(5) + CELL - 20); // stops at the wall's underside
  });
});

describe('vertical moving walls (REQ-049, DES-018)', () => {
  // A 3-tall wall in column 7 with its bottom between rows 6 and 9.
  const V = (opts: Record<string, unknown> = {}) =>
    lvl(['9 . . . . . 9'], { lowestRow: 4, volley: 3, walls: [{ axis: 'v', row: 6, col: 7, len: 3, range: [6, 9], ...opts }] });
  const bottomRow = (w: World) => VISIBLE_ROWS - 1 - (Math.ceil((w.walls[0].y + w.walls[0].len * CELL) / CELL) - 1);
  it('moves continuously along its column within its range while balls fly, and not while aiming', () => {
    const w = createWorld(V({ speed: 480 }));
    const y0 = w.walls[0].y;
    expect(y0).toBe(cellY(8));
    step(w);
    expect(w.walls[0].y).toBe(y0);
    w.launcherX = X(2);
    fire(w, { x: 0.0001, y: -1 });
    const ys: number[] = [];
    while (w.phase === 'flying') { step(w); if (w.phase === 'flying') ys.push(w.walls[0].y); }
    expect(ys[0]).toBeLessThan(y0); // moving up first
    expect(Math.min(...ys)).toBe(cellY(11)); // top at row 11 = bottom row 9
    expect(Math.max(...ys)).toBeLessThanOrEqual(cellY(8));
    expect(new Set(ys.map((y) => Math.round(y))).size).toBeGreaterThan(20); // continuous, not stepwise
  });
  it('occupies the cells it covers and reflects balls', () => {
    const w = createWorld(V());
    expect(wallOccupies(w, 6, 7) && wallOccupies(w, 8, 7)).toBe(true);
    expect(wallOccupies(w, 9, 7) || wallOccupies(w, 6, 8)).toBe(false);
    w.launcherX = X(7);
    const pts = previewPath(w, { x: 0.0001, y: -1 }, 1);
    expect(Math.min(...pts.map((p) => p.y))).toBeGreaterThan(cellY(6) + CELL - 20); // stops at its underside
  });
  it('turns around at a block in its column', () => {
    const w = createWorld(lvl(['. . . . . . . 9', '. . . . . . .', '. . . . . . .', '. . . . . . .', '. . . . . . .', '. . . . . . .'],
      { lowestRow: 4, volley: 3, walls: [{ axis: 'v', row: 4, col: 7, len: 2, range: [4, 12], speed: 480 }] }));
    w.launcherX = X(2);
    fire(w, { x: 0.0001, y: -1 });
    let minY = Infinity;
    while (w.phase === 'flying') { step(w); minY = Math.min(minY, w.walls[0].y); }
    expect(minY).toBeGreaterThanOrEqual(cellY(8)); // never enters the block at row 9
  });
  it('moves down with the rows, range and all', () => {
    const w = createWorld(V({ speed: 0 }));
    w.launcherX = X(2);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.walls[0]).toMatchObject({ min: 5, max: 8 });
    expect(bottomRow(w)).toBe(5);
  });
  it('is removed if, held at row 1, it would overlap something that moved down into it', () => {
    const w = createWorld(lvl(['. . . . . . . 9', '. . . . . . .', '. . . . . . .'], { lowestRow: 1, volley: 1,
      walls: [{ axis: 'v', row: 1, col: 7, len: 2, range: [1, 1], speed: 0 }] }));
    expect(w.walls).toHaveLength(1);
    w.launcherX = X(2);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w); // the block at row 3 moves to row 2, inside the wall held at rows 1–2
    expect(w.walls).toHaveLength(0);
  });
  it('the loader checks axis, range, and overlap', () => {
    expect(() => V({ range: [7, 9] })).toThrow(/range/);
    expect(() => lvl(['9 . . . . . 9'], { lowestRow: 6, walls: [{ axis: 'v', row: 6, col: 0, len: 2, range: [6, 7] }] })).toThrow(/overlaps/);
    expect(() => V({ axis: 'x' })).toThrow(/axis/);
  });
});

describe('portal wrap (REQ-028)', () => {
  it('a portal advancing into the bottom row reappears in the top row', () => {
    const w = createWorld(lvl(['. . 9 . . . . . . . . . . . 9', '. . Pa . . . . . . . . . . Pa .'], { lowestRow: 1, volley: 1 }));
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.grid[0][2]).toBeNull();
    expect(w.grid[19][2]).toMatchObject({ t: 'portal', pair: 'a' });
    expect(w.grid[19][13]).toMatchObject({ t: 'portal', pair: 'a' });
  });
  const flat = (w: World) => { w.launcherX = X(7); fire(w, { x: -1, y: -0.2 }); return runShot(w); };
  it('switches (plain, timer, and fuse) advancing into the bottom row stay there (REQ-065)', () => {
    const w = createWorld(lvl(['. . 9 . . . D@1 D@2 D@3 . . . . . 9', '.', '.', '.', '.', '. . S1 . . S2t . . . . . . S3x .'], { lowestRow: 1, volley: 1 }));
    const ev = flat(w);
    expect(ev.filter((e) => e.type === 'switchStay').map((e) => e.type === 'switchStay' && e.c)).toEqual([2, 5, 12]);
    const row = () => w.grid[0].flatMap((c, i) => (c?.t === 'switch' ? [`${i}:${c.ch}`] : c ? ['other'] : []));
    for (let i = 0; i < 3; i++) {
      expect(row().filter((x) => x !== '12:3')).toEqual(['2:1', '5:2']); // the fuse may have been hit
      expect(w.grid[19].every((c) => c === null)).toBe(true);
      flat(w);
    }
  });
  it('a switch in the bottom row still works, and goes once nothing it works is left (REQ-065)', () => {
    const w = createWorld(lvl(['. . . . 9 . . . . . . . . . 9', '. . . . . . . . . . . D@1', '.', '. . . . . . . S1'], { lowestRow: 1, volley: 1 }));
    w.launcherX = X(1); fire(w, { x: 0.0001, y: -1 }); runShot(w);
    expect(w.grid[0][7]).toMatchObject({ t: 'switch', ch: '1' });
    w.launcherX = X(7); fire(w, { x: 0.0001, y: -1 });
    expect(runShot(w).some((e) => e.type === 'switch')).toBe(true);
    expect(w.grid[1][11]).toMatchObject({ t: 'door', open: true });
    w.launcherX = X(1); fire(w, { x: 0.0001, y: -1 }); runShot(w);
    expect(w.grid[0].every((c) => c === null)).toBe(true); // its door rode off, so it went too
  });
  it('two switches in one column stand side by side, and other pieces go as before (REQ-065)', () => {
    const w = createWorld(lvl(['. . . . 9 . . . . . . . . . 9', '. . . . . . . . . . D@1 D@2', '.', '.', '. . . . . . . #', '. . . . . . . S2', '. . . . . . . S1'], { lowestRow: 1, volley: 1 }));
    for (let i = 0; i < 3; i++) { w.launcherX = X(1); fire(w, { x: 0.0001, y: -1 }); runShot(w); }
    expect(w.grid[0].flatMap((c, i) => (c ? [`${i}:${c.t === 'switch' ? c.ch : c.t}`] : []))).toEqual(['6:2', '7:1']);
  });
  it('a polarity gate stays in the bottom row while a filter of its side touches it from above, and works there (REQ-093)', () => {
    const w = createWorld(lvl(['. . . . . . . 9', '.', '.', '[+] . . . . . . . . . [+] . . . .', '(+) (+) (+) . . (+) . . . . (-) . . . .'], { lowestRow: 1, volley: 1 }));
    const shoot = (c: number) => { w.launcherX = X(c); fire(w, { x: 0.0001, y: -1 }); return runShot(w); };
    const gates = () => w.grid[0].flatMap((c, i) => (c ? [`${i}:${c.t}`] : []));
    shoot(4);
    expect(gates()).toEqual(['0:pickup', '1:pickup']); // 2 and 5 touch no filter, and 10 has the other sign
    expect(shoot(0).some((e) => e.type === 'polarize')).toBe(true);
    expect(gates()).toEqual([]); // the filter went, and so did its gates
  });
  it('a beacon advancing into the bottom row reappears in the top row (REQ-134)', () => {
    const w = createWorld(lvl(['. . 9 . . . . . . . . . . . 9', '. . . . L* . . . . . . . . . .'], { lowestRow: 1, volley: 1, midnight: true }));
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(w.grid[0][4]).toBeNull();
    expect(w.grid[19][4]).toMatchObject({ t: 'block', kind: 'steel', beacon: true });
    expect(ev.filter((e) => e.type === 'beaconWrap')).toHaveLength(1);
  });
});

describe('mid-shot clear (REQ-010, REQ-013)', () => {
  it('the last break emits allClear and offers Recall at once', () => {
    const w = createWorld(lvl(['. . . . . . . 1'], { lowestRow: 15, volley: 3 }));
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    let ev: string[] = [];
    while (w.phase === 'flying' && !w.canRecall) ev = step(w).map((e) => e.type);
    expect(ev).toContain('allClear');
    expect(w.canRecall).toBe(true);
    recall(w);
    for (let i = 0; i < 360 && w.phase === 'flying'; i++) step(w); // the balls fall (REQ-013)
    expect(w.phase).toBe('cleared');
  });
  it('after the last break, balls slow to a halt over 2 s, then fall and the level clears (REQ-010)', () => {
    const w = createWorld(lvl(['. . . . . . . 1', '# #'], { lowestRow: 14, volley: 1 }));
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    // Break the last breakable block by hand just after launch; steel stays.
    for (let i = 0; i < 2; i++) step(w);
    w.grid[15][7] = null;
    const ev = step(w);
    expect(ev.some((e) => e.type === 'allClear')).toBe(true);
    const b = w.balls[0];
    const y0 = b.y;
    step(w);
    const fast = Math.abs(b.y - y0);
    for (let i = 0; i < HALT_STEPS - 10; i++) step(w);
    expect(b.state).toBe('flying');
    const y1 = b.y;
    step(w);
    expect(Math.abs(b.y - y1)).toBeLessThan(fast * 0.05); // nearly stopped
    for (let i = 0; i < 12; i++) step(w);
    expect(b.state).toBe('falling');
    for (let i = 0; i < 480 && w.phase === 'flying'; i++) step(w);
    expect(w.phase).toBe('cleared');
  });
  it('a spider still descending when the field clears leaves instead of spinning a web (REQ-010)', () => {
    const w = createWorld(lvl(['. . . . . . . 1', '. . . . . . . . . . . . # # #'], { lowestRow: 10, volley: 1, spiders: [{ atShot: 1, col: 13 }] }));
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    for (let i = 0; i < 600 && w.phase === 'flying'; i++) step(w);
    expect(w.webs).toHaveLength(0);
    expect(w.spiders.every((s) => s.state === 'leaving')).toBe(true);
    for (let i = 0; i < 2000 && w.phase === 'flying'; i++) step(w);
    expect(w.phase).toBe('cleared');
  });
});
