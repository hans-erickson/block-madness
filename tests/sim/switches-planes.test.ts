// Switches and doors (REQ-065), sideways creeping walls (REQ-066), and two planes (REQ-067).
import { describe, expect, it } from 'vitest';
import { parseLevel, parseToken } from '../../src/sim/level';
import { fire, fireMutual, runShot, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, VISIBLE_ROWS, cellX, cellY, type Ball, type GameEvent, type World } from '../../src/sim/types';
import { breakableCount, createWorld, makeBall } from '../../src/sim/world';
import { UP, X, hpAt, lvl } from './helpers';

function launch(w: World, x: number, y: number, vx: number, vy: number): Ball {
  w.phase = 'flying';
  const b: Ball = { ...makeBall(w, 0), state: 'flying', x, y, vx, vy };
  w.balls = [b, { ...makeBall(w, 1e9) }]; // the queued ball keeps the shot running
  return b;
}
const run = (w: World, n: number, until?: (ev: GameEvent[]) => boolean): GameEvent[] => {
  const all: GameEvent[] = [];
  for (let i = 0; i < n; i++) {
    const ev = step(w);
    all.push(...ev);
    if (until?.(ev)) break;
  }
  return all;
};
const centerY = (r: number) => cellY(r) + CELL / 2;
const raw = (rows: string[], extra: Record<string, unknown> = {}) => ({
  id: 't', name: 't', seed: 1, volley: 1, stars: { three: 5, two: 10 }, lowestRow: 4, rows, ...extra,
});
const R15 = (s: string) => { const t = s.split(' '); while (t.length < 15) t.push('.'); return t.join(' '); };

describe('level tokens and checks for switches, doors, and tunnels', () => {
  it('parses switches, doors, wired targets, and tunnels', () => {
    expect(parseToken('S1')).toEqual({ t: 'switch', ch: '1' });
    expect(parseToken('D@2')).toEqual({ t: 'door', ch: '2', open: false });
    expect(parseToken('d@2')).toEqual({ t: 'door', ch: '2', open: true });
    expect(parseToken('^@1')).toEqual({ t: 'gate', dir: 'up', ch: '1' });
    expect(parseToken('G@1')).toEqual({ t: 'well', ch: '1' });
    expect(parseToken('g@1')).toEqual({ t: 'well', ch: '1', off: true });
    expect(parseToken('r6@1')).toEqual({ t: 'block', kind: 'rotor', hp: 6, hidesSpinner: false, ch: '1' });
    expect(parseToken('Pa@3')).toEqual({ t: 'portal', pair: 'a', ch: '3' });
    expect(parseToken('T')).toEqual({ t: 'tunnel' });
    expect(parseToken('F')).toEqual({ t: 'switch', ch: 'F' });
    expect(parseToken('5@1')).toBeNull();
    expect(parseToken('D@0')).toBeNull();
  });
  it('rejects unwired switches and targets, bad trios, and tunnels without a back plane', () => {
    const errs = (rows: string[], extra = {}) => parseLevel(raw(rows.map(R15), extra)).errors.map((e) => e.message).join(' | ');
    expect(errs(['S1 5'])).toMatch(/S1 has no targets/);
    expect(errs(['D@2 5'])).toMatch(/channel 2 has targets but no switch/);
    expect(errs(['Pa Pa Pa 5'])).toMatch(/portal Pa/);
    expect(errs(['Pa@1 Pa Pa S1 5'])).toBe('');
    expect(errs(['T 5'])).toMatch(/need a back plane/);
    expect(errs(['F 5'])).toMatch(/need a back plane/);
    expect(errs(['T 5'], { back: [R15('5 5')] })).toMatch(/must be "\." behind a tunnel/);
    expect(errs(['F 5'], { back: [R15('. 5')] })).toBe('');
    expect(errs(['T 5'], { back: [R15('. 5')], spiders: [{ atShot: 1, col: 3 }, { atShot: 1, col: 3, board: 'B' }] })).toBe(''); // REQ-144
  });
});

describe('switches (REQ-065)', () => {
  // Row 9: switch at col 7; row 6: door (col 2), gate (col 4), well (col 10), rotor (col 12), all on channel 1.
  const world = () => createWorld(lvl([
    '. . . . . . . S1',
    '.',
    '.',
    '. . D@1 . ^@1 . . . . . G@1 . r5@1',
    '. . . . . . . . . . . . . . 9',
  ], { lowestRow: 5 }));
  const cell = (w: World, r: number, c: number) => w.grid[r][c] as unknown as Record<string, unknown>;

  it('the first hit in a shot toggles every target on its channel; later hits that shot do nothing', () => {
    const w = world();
    const b = launch(w, X(7), centerY(5), 0, -BALL_SPEED);
    const ev = run(w, 200, (e) => e.some((x) => x.type === 'switch'));
    expect(ev).toContainEqual(expect.objectContaining({ type: 'switch', ch: '1', on: true }));
    expect(w.channels).toEqual({ '1': true });
    expect(cell(w, 6, 2).open).toBe(true);
    expect(cell(w, 6, 4).dir).toBe('down');
    expect(cell(w, 6, 10).off).toBe(true);
    expect(cell(w, 6, 12).turn).toBe(1);
    // The same ball comes back and hits it again in the same shot: no change.
    Object.assign(b, { x: X(7), y: centerY(5), vx: 0, vy: -BALL_SPEED, contacts: [] });
    const again = run(w, 200, (e) => e.some((x) => x.type === 'hit'));
    expect(again.some((x) => x.type === 'switch')).toBe(false);
    expect(w.channels).toEqual({ '1': true });
    // Next shot: it toggles back.
    w.shot += 1;
    Object.assign(b, { x: X(7), y: centerY(5), vx: 0, vy: -BALL_SPEED, contacts: [] });
    run(w, 200, (e) => e.some((x) => x.type === 'switch'));
    expect(w.channels).toEqual({ '1': false });
    expect(cell(w, 6, 2).open).toBe(false);
  });
  it('a closed door bounces balls; an open one lets them through', () => {
    const w = world();
    const b = launch(w, X(2), centerY(5), 0, -BALL_SPEED);
    run(w, 60);
    expect(b.vy).toBeGreaterThan(0); // bounced off the door
    w.channels = { '1': true };
    (w.grid[6][2] as { open: boolean }).open = true;
    Object.assign(b, { x: X(2), y: centerY(5), vx: 0, vy: -BALL_SPEED, contacts: [] });
    run(w, 60);
    expect(b.y).toBeLessThan(cellY(6));
  });
  it('a ball inside a door when it closes passes out of it', () => {
    const w = world();
    (w.grid[6][2] as { open: boolean }).open = true;
    const b = launch(w, X(2), centerY(6), 0, -BALL_SPEED);
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: X(7), y: centerY(7), vx: 0, vy: -BALL_SPEED });
    run(w, 30, (e) => e.some((x) => x.type === 'switch'));
    expect((w.grid[6][2] as { open: boolean }).open).toBe(false);
    run(w, 20);
    expect(b.y).toBeLessThan(cellY(6)); // kept going up, out of the door
  });
  it('a portal trio: the hub leads to end 0 while off, end 1 while on; the unused end leads nowhere', () => {
    const w = createWorld(lvl(['Pa . . . . . Pa . . . . . . S1', '.', '.', '. . . . . . . . . . . . . . 9', '.', '. . . Pa@1'], { lowestRow: 4 }));
    // Hub at (4, 3); end 0 at (9, 0), end 1 at (9, 6).
    const b = launch(w, X(3), centerY(2), 0, -BALL_SPEED);
    run(w, 60, (e) => e.length > 0 && b.y < centerY(8));
    expect(Math.round((b.x - CELL / 2) / CELL)).toBe(0);
    w.channels = { '1': true };
    Object.assign(b, { x: X(3), y: centerY(2), vx: 0, vy: -BALL_SPEED, contacts: [], portalLock: null });
    run(w, 60, () => b.y < centerY(8));
    expect(Math.round((b.x - CELL / 2) / CELL)).toBe(6);
    // End 0 is unused now: a ball through it keeps going.
    Object.assign(b, { x: X(0), y: centerY(7), vx: 0, vy: -BALL_SPEED, contacts: [], portalLock: null });
    run(w, 40);
    expect(Math.round((b.x - CELL / 2) / CELL)).toBe(0);
  });
});

describe('sideways creeping walls (REQ-066)', () => {
  // A 2-tall wall in column 4, rows 8–9, creeping right; 1-HP blocks in column 5, a 9 in column 9.
  const world = () => createWorld(lvl([
    '. . . . . 1 . . . 9',
    '. . . . . 1 . . . 9',
  ], { lowestRow: 8, walls: [{ axis: 'creep', row: 8, col: 4, len: 2, dir: 'right' }] }));
  it('stays while the column ahead holds anything, then creeps right until the next object', () => {
    const w = world();
    const m = w.walls[0];
    expect(m.axis).toBe('creepX');
    launch(w, X(13), centerY(3), 0, BALL_SPEED * 0.01);
    run(w, 240);
    expect(m.x).toBe(cellX(4));
    w.grid[8][5] = null;
    run(w, 240);
    expect(m.x).toBe(cellX(4)); // the other block still holds it
    w.grid[9][5] = null;
    run(w, 240 * 12);
    expect(m.x).toBe(cellX(8)); // stopped next to the 9s in column 9
  });
  it('waits while a ball is in the column ahead', () => {
    const w = world();
    w.grid[8][5] = null; w.grid[9][5] = null;
    const b = launch(w, X(5), centerY(8), 0, 0.0001);
    b.vy = 0; b.vx = 0;
    run(w, 240);
    expect(w.walls[0].x).toBe(cellX(4));
  });
  // Two walls creeping toward each other (concept level 6): left wall in column 1 creeping right,
  // right wall in column 11 creeping left; 1-HP blocks in column 2 hold the left one.
  const facing = () => createWorld(lvl([
    '. . 1 . . . . . . . . . . . 9',
    '. . 1 . . . . . . . . . . . 9',
  ], { lowestRow: 8, walls: [{ axis: 'creep', row: 8, col: 1, len: 2, dir: 'right' }, { axis: 'creep', row: 8, col: 11, len: 2, dir: 'left' }] }));
  it('stops at another wall instead of passing it, and the wall that crept less moves first', () => {
    const w = facing();
    const [l, r] = w.walls;
    launch(w, X(13), centerY(3), 0, BALL_SPEED * 0.01);
    run(w, 240 * 20);
    expect(l.x).toBe(cellX(1));
    expect(r.x).toBe(cellX(3)); // crept up to the column of blocks holding the left wall
    w.grid[8][2] = null; w.grid[9][2] = null;
    run(w, 240 * 20);
    expect(l.x).toBe(cellX(2)); // the left wall, still at its start, takes the freed column
    expect(r.x).toBe(cellX(3)); // and the right wall stops against it: the left doorway is open
  });
});

describe('two planes (REQ-067)', () => {
  // Front: a tunnel or plane switch at (6, 7) and a 9 at (10, 7). Back: a 4 at (10, 7), the same cell as the front 9.
  const planes = (mid = 'T') => createWorld(lvl(
    ['. . . . . . . 9', '.', '.', '.', `. . . . . . . ${mid}`],
    { lowestRow: 6, back: [R15('. . . . . . . 4'), R15('.'), R15('.'), R15('.'), R15('.')] },
  ));

  it('a tunnel moves only the ball to the other plane, and its hits land there', () => {
    const w = planes();
    const front = w.grid;
    const b = launch(w, X(7), centerY(4), 0, -BALL_SPEED);
    const ev = run(w, 240, () => (w.back!.grid[10][7] as { hp: number }).hp !== 4);
    expect(w.grid).toBe(front);
    expect(b.plane).toBe(1);
    expect(ev).toContainEqual(expect.objectContaining({ type: 'tunnel', to: 1 }));
    expect((w.back!.grid[10][7] as { hp: number }).hp).toBe(3);
    expect(hpAt(w, 10, 7)).toBe(9);
    // Plane 1 is drawn behind, so its events are tagged for the back.
    expect(ev.filter((e) => e.type === 'dmg').every((e) => e.plane === 1)).toBe(true);
  });
  it('the plane switch brings the other plane to the front once per shot; balls stay where they are', () => {
    const w = planes('F');
    expect(w.back!.grid[6][7]).toMatchObject({ t: 'switch', ch: 'F' });
    const b = launch(w, X(7), centerY(4), 0, -BALL_SPEED);
    const ev = run(w, 120, (e) => e.some((x) => x.type === 'planeFlip'));
    expect(ev).toContainEqual({ type: 'planeFlip', flipped: true });
    expect(w.flipped).toBe(true);
    expect(b.plane ?? 0).toBe(0);
    expect((w.back!.grid[6][7] as { lastShot: number }).lastShot).toBe(w.shot);
    // A ball hitting it again this shot changes nothing.
    b.x = X(7); b.y = centerY(4); b.vx = 0; b.vy = -BALL_SPEED; b.contacts = [];
    const more = run(w, 120);
    expect(more.some((x) => x.type === 'planeFlip')).toBe(false);
    // New shots launch onto the plane in front.
    expect(makeBall(w, 0).plane).toBe(1);
  });
  it('the aim preview follows the plane in front', async () => {
    const { previewPath } = await import('../../src/sim/physics');
    // Straight up column 7: plane 0's 9 is at row 10, plane 1's 4 lower, at row 8.
    const w = createWorld(lvl(['. . . . . . . 9', '.', '.', '.', '.'], { lowestRow: 6, back: [R15('.'), R15('.'), R15('. . . . . . . 4'), R15('.'), R15('.')] }));
    const top = (pts: { y: number }[]) => Math.min(...pts.map((p) => p.y));
    const front = top(previewPath(w, { x: 0, y: -1 }, 1));
    w.flipped = true;
    const back = top(previewPath(w, { x: 0, y: -1 }, 1));
    expect(back - front).toBeCloseTo(2 * CELL, 0); // it stops two rows lower, under the 4
  });
  it('a level clears only when both planes are empty', () => {
    const w = planes();
    expect(breakableCount(w)).toBe(2);
    w.grid[10][7] = null;
    expect(breakableCount(w)).toBe(1);
  });
  it('blocks on either plane reaching the red line end the level', () => {
    const w = createWorld(lvl(['. . . . . . . 9', '. . . . . . . T'], {
      lowestRow: 1, back: [R15('. . . . . . . 5'), R15('5 5 5')],
    }));
    launch(w, X(2), cellY(-1), 0, BALL_SPEED); // a ball already on its way home ends the shot at once
    w.balls = w.balls.slice(0, 1);
    run(w, 60, () => w.phase !== 'flying');
    expect(w.phase).toBe('failed');
  });
  it('tunnels reaching the red line wrap to the top with their twin', () => {
    const w = createWorld(lvl(['. . . . . . . 9', '. . . . . . . T'], {
      lowestRow: 1, back: [R15('. . . . . . . 5'), R15('.')],
    }));
    launch(w, X(2), cellY(-1), 0, BALL_SPEED);
    w.balls = w.balls.slice(0, 1);
    run(w, 60, () => w.phase !== 'flying');
    expect(w.phase).toBe('aiming');
    const top = VISIBLE_ROWS - 1;
    expect(w.grid[top][7]?.t).toBe('tunnel');
    expect(w.back!.grid[top][7]?.t).toBe('tunnel');
  });
  it('a plane switch reaching the bottom row stays there, in one column on both boards, and still works', () => {
    // Behind it stands a numbered switch that arrives one advance earlier, so the pair has to move over together.
    const w = createWorld(lvl(['. . . . 9 . . . . . . . . . 9', '.', '.', '. . . . . . . F', '.'], {
      lowestRow: 1, volley: 1, back: ['. . . . 9 . . . . . . . . . 9', '. . . . . . . . . . . D@1', '.', '.', '. . . . . . . S1'].map(R15),
    }));
    const shot = (c: number) => { w.launcherX = X(c); fire(w, { x: 0.0001, y: -1 }); return runShot(w); };
    const cols = (g: World['grid'], ch: string) => g[0].flatMap((c, i) => (c?.t === 'switch' && c.ch === ch ? [i] : []));
    shot(1);
    expect(cols(w.back!.grid, '1')).toEqual([7]);
    const ev = shot(1);
    expect(ev.filter((e) => e.type === 'switchStay')).toEqual([expect.objectContaining({ c: 6 })]);
    for (let i = 0; i < 2; i++) {
      expect([cols(w.grid, 'F'), cols(w.back!.grid, 'F')]).toEqual([[6], [6]]);
      expect(w.grid[VISIBLE_ROWS - 1].every((c) => c === null)).toBe(true);
      expect(shot(i ? 1 : 6).some((e) => e.type === 'planeFlip')).toBe(!i);
    }
    expect(w.flipped).toBe(true);
  });
});

describe('both boards work the same way (REQ-067)', () => {
  // The same pieces on board A or B: a spinner, a laser, and a burning block.
  const pieces = ['9 . . . 9', '.', '. . L| . 9', '.', '.'].map(R15), blank = ['9', '.', '.', '.', '.'].map(R15);
  const play = (plane: 0 | 1) => {
    const w = createWorld(parseLevel(raw(plane ? blank : pieces, { back: plane ? pieces : blank, lowestRow: 9 })).level!);
    const grid = () => (plane ? w.back!.grid : w.grid);
    const r = grid().findIndex((row) => row[2]?.t === 'laser');
    grid()[r][0] = { t: 'spinner', id: 900, spin: 0, angle: 0 };
    const burning = grid()[r][4]!;
    if (burning.t === 'block') burning.burn = 960;
    launch(w, X(0) + 4, centerY(r) + 200, 0, -BALL_SPEED).plane = plane;
    w.balls = [w.balls[0], { ...makeBall(w, 0), state: 'flying' as const, plane, x: X(2), y: centerY(r) + 200, vx: 0, vy: -BALL_SPEED }];
    let turned = 0, burned = 0;
    const planes = new Set<unknown>();
    for (let i = 0; i < 240 * 8 && w.phase === 'flying'; i++) {
      const ev = step(w);
      for (const c of grid().flat()) if (c?.t === 'spinner') turned = Math.max(turned, c.angle);
      if (w.phase === 'flying' && burning.t === 'block') burned = 9 - burning.hp;
      for (const e of ev) if (e.type === 'hit' && e.id === burning.id) planes.add(e.plane ?? 0);
    }
    const left = grid().flat();
    const spinner = left.find((c) => c?.t === 'spinner');
    return { turned, burned, planes: [...planes], spin: spinner?.t === 'spinner' ? spinner.spin : null, lasers: left.filter((c) => c?.t === 'laser').length };
  };
  it('spinners turn and stop, lasers burn out, and fire burns during the shot, on board B as on board A', () => {
    const a = play(0), b = play(1);
    expect(a.turned).toBeGreaterThan(1);
    expect(a.burned).toBeGreaterThan(0);
    expect(a).toMatchObject({ spin: 0, lasers: 0, planes: [0] });
    expect(b).toEqual({ ...a, planes: [1] });
  });
});

describe('showcase 2 (REQ-065..REQ-067)', () => {
  it('loads with every switch target, a sideways creeping wall, a plane switch, and a back plane', async () => {
    const { default: json } = await import('../../src/levels/showcase2.json');
    const { loadLevel } = await import('../../src/sim/level');
    const { runShot, fire } = await import('../../src/sim/sim');
    const w = createWorld(loadLevel(json));
    const kinds = new Set<string>(w.grid.flat().filter(Boolean).map((c) => (c!.t === 'block' && c!.kind === 'rotor' && c!.ch ? 'rotor@' : c!.t === 'switch' && c!.ch === 'F' ? 'F' : c!.t)));
    for (const k of ['switch', 'door', 'gate', 'well', 'portal', 'rotor@', 'tunnel', 'F']) expect(kinds.has(k), k).toBe(true);
    expect(w.walls.some((m) => m.axis === 'creepX')).toBe(true);
    expect(w.back).toBeDefined();
    fire(w, { x: 0.05, y: -1 });
    runShot(w);
    expect(w.phase).toBe('aiming');
  });
});

describe('switches and Mutual volleys (REQ-065, DEC-032)', () => {
  const R = ['. . . . . . . 99 99 D@1', '.', '.', 'S1'].map(R15);
  it('a switch works once per volley, and a leftover ball cannot undo a newer volley', () => {
    const w = createWorld(lvl(R, { volley: 3 }));
    const hits = (ev: GameEvent[]) => ev.filter((e) => e.type === 'switch').length;
    w.launcherX = X(0);
    fire(w, UP);
    w.balls.push(makeBall(w, 1e9)); // a queued ball keeps the shot running
    expect(hits(run(w, 240))).toBe(1);
    for (const on of [false, true]) { // two Mutual volleys in the same shot
      w.firstReturnX = X(0);
      w.mutual.held = true;
      expect(fireMutual(w, UP).length).toBeGreaterThan(0);
      expect(hits(run(w, 240))).toBe(1);
      expect(w.channels!['1']).toBe(on);
      const old = { ...makeBall(w, 0), state: 'flying' as const, x: X(0), y: cellY(5), vx: 0, vy: -BALL_SPEED };
      w.balls.push(old);
      expect(hits(run(w, 120))).toBe(0);
    }
  });
  it('announces a board cleared while the other still has blocks, once, and not when both clear (REQ-067)', () => {
    const boards = (ev: GameEvent[]) => ev.flatMap((e) => (e.type === 'boardClear' ? [`${e.board}${e.front ? '' : ' behind'}`] : []));
    // Board A's only block breaks; board B still has its 5s.
    const w = createWorld(lvl([R15('. . . 1')], { lowestRow: 10, back: [R15('5 5')] }));
    launch(w, cellX(3) + CELL / 2, cellY(6), 0, -BALL_SPEED);
    expect(boards(run(w, 600))).toEqual(['A']);
    // The level's last block: no board message, only Success! (allClear).
    const w2 = createWorld(lvl([R15('. . . 1')], { lowestRow: 10, back: [R15('. . . . . . . . . . . . . . .')] }));
    launch(w2, cellX(3) + CELL / 2, cellY(6), 0, -BALL_SPEED);
    const ev2 = run(w2, 600);
    expect(boards(ev2)).toEqual([]);
    expect(ev2.some((e) => e.type === 'allClear')).toBe(true);
  });
});
