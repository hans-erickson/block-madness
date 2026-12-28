// New mechanics, shown in the showcase level only (REQ-056..REQ-060, DES-024).
import { describe, expect, it } from 'vitest';
import showcase from '../../src/levels/showcase.json';
import { loadLevel, parseLevel, parseToken } from '../../src/sim/level';
import { Rules } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import {
  ACCEL_MAX, ACCEL_STEP, BALL_R, BALL_SPEED, CELL, DT, cellY,
  type Ball, type GameEvent, type World,
} from '../../src/sim/types';
import { breakableCount, createWorld, makeBall } from '../../src/sim/world';
import { X, hit, hpAt, lvl } from './helpers';

/** A ball flying from (x, y) with velocity (vx, vy) as the only ball in play. */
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

describe('level tokens for the new mechanics', () => {
  it('parses accelerators, wells, gates, mega blocks, and rotating blocks', () => {
    expect(parseToken('A')).toEqual({ t: 'accel' });
    expect(parseToken('G')).toEqual({ t: 'well' });
    expect(parseToken('^')).toEqual({ t: 'gate', dir: 'up' });
    expect(parseToken('v')).toEqual({ t: 'gate', dir: 'down' });
    expect(parseToken('<')).toEqual({ t: 'gate', dir: 'left' });
    expect(parseToken('>')).toEqual({ t: 'gate', dir: 'right' });
    expect(parseToken('m4')).toMatchObject({ t: 'block', kind: 'mega', hp: 4 });
    expect(parseToken('r6')).toMatchObject({ t: 'block', kind: 'rotor', hp: 6 });
  });
  it('a rotating block may not have a block above, below, or beside it, but may at its corners (REQ-059)', () => {
    const base = { id: 1, name: 'x', seed: 1, volley: 1, stars: { three: 3, two: 5 }, lowestRow: 3 };
    const errs = (rows: string[]) => parseLevel({ ...base, rows }).errors.map((e) => e.message).join('\n');
    expect(errs(['r3 . . . . . . . . . . . . . .', '. . . . . . . . . . . . . . .'])).toBe('');
    const wide = (rows: string[]) => errs(rows.map((r) => [...r.split(' '), ...Array(15).fill('.')].slice(0, 15).join(' ')));
    expect(wide(['. 1 . #', '. . r3 .', '. r2 . R'])).toBe(''); // corners, other rotating blocks included
    for (const rows of [['. 1', '. r3'], ['. r3', '. #'], ['# r3'], ['. r3 1'], ['r3 r3']]) expect(wide(rows), rows.join(' / ')).toMatch(/rotating block/);
    expect(errs(['r3 . . . . . . . . . . . . . .', 'A G ^ . . . . . . . . . . . .'])).toBe(''); // non-blocks are fine
  });
  it('the showcase level loads and contains every new mechanic', () => {
    const w = createWorld(loadLevel(showcase));
    const cells = w.grid.flat().filter((c) => c);
    for (const t of ['accel', 'well', 'gate']) expect(cells.some((c) => c!.t === t), t).toBe(true);
    for (const k of ['mega', 'rotor']) expect(cells.some((c) => c!.t === 'block' && c!.kind === k), k).toBe(true);
    expect(w.walls.some((m) => m.axis === 'creep'), 'creeping wall').toBe(true);
  });
});

describe('accelerator bumpers (REQ-056)', () => {
  it('each hit speeds the ball up by ACCEL_STEP, up to ACCEL_MAX, and it bounces', () => {
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . A'], { lowestRow: 8 }));
    const b = launch(w, X(7), centerY(5), 0, -BALL_SPEED);
    const ev = run(w, 120, (e) => e.some((x) => x.type === 'accel'));
    expect(ev).toContainEqual(expect.objectContaining({ type: 'accel', speed: 1 + ACCEL_STEP }));
    expect(b.accel).toBe(1 + ACCEL_STEP);
    expect(b.vy).toBeGreaterThan(0);
    // Moves farther per step than a normal ball.
    const y0 = b.y;
    step(w);
    expect(b.y - y0).toBeCloseTo(BALL_SPEED * DT * b.accel, 6);
    b.accel = ACCEL_MAX - 0.1;
    Object.assign(b, { x: X(7), y: centerY(5), vx: 0, vy: -BALL_SPEED, contacts: [] });
    run(w, 120, (e) => e.some((x) => x.type === 'accel'));
    expect(b.accel).toBe(ACCEL_MAX);
  });
  it('a fast ball deals 1 extra damage per block hit (momentum)', () => {
    const w = createWorld(lvl(['. . . . . . . 9'], { lowestRow: 10 }));
    const b = launch(w, X(7), centerY(6), 0, -BALL_SPEED);
    b.accel = 1.5;
    run(w, 200, () => hpAt(w, 10, 7) !== 9);
    expect(hpAt(w, 10, 7)).toBe(7);
  });
});

describe('gravity wells (REQ-057)', () => {
  it('bend a passing ball toward the well without changing its speed', () => {
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . . G'], { lowestRow: 6 }));
    const b = launch(w, X(7), centerY(6) + CELL, 0, -BALL_SPEED); // passes one column left of the well
    run(w, 40);
    expect(b.vx).toBeGreaterThan(0); // pulled right, toward the well
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(BALL_SPEED, 6);
  });
  it('do nothing to a ball out of range', () => {
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . . . . . . . . G'], { lowestRow: 6 }));
    const b = launch(w, X(2), centerY(4), 0, -BALL_SPEED);
    run(w, 40);
    expect(b.vx).toBe(0);
  });
  it('the aim preview curves too', async () => {
    const { previewPath } = await import('../../src/sim/physics');
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . . G'], { lowestRow: 6 }));
    w.launcherX = X(7);
    const pts = previewPath(w, { x: 0, y: -1 }, 1);
    expect(pts.some((p) => p.x > X(7) + 1)).toBe(true);
  });
});

describe('mega blocks (REQ-058)', () => {
  it('make the ball that hits them a Mega ball: twice the size, double damage', () => {
    const w = createWorld(lvl(['. . . . . . . 20', '.', '.', '.', '. . . . . . . m9'], { lowestRow: 6 }));
    const b = launch(w, X(7), centerY(3), 0, -BALL_SPEED);
    const ev = run(w, 120, (e) => e.some((x) => x.type === 'grow'));
    expect(ev.some((e) => e.type === 'grow')).toBe(true);
    expect(hpAt(w, 6, 7)).toBe(8); // the mega block itself takes a normal hit
    expect(b.r).toBe(2 * BALL_R);
    expect(b.mad).toEqual(['mega']);
    // Send it at the 20 above.
    Object.assign(b, { x: X(7), y: centerY(8), vx: 0, vy: -BALL_SPEED, contacts: [] });
    run(w, 200, () => hpAt(w, 10, 7) !== 20);
    expect(hpAt(w, 10, 7)).toBe(18);
  });
  it('turn a Mega ball Giga: Mega size, 4 damage per hit, once', () => {
    const w = createWorld(lvl(['. . . . . . . 20', '.', '.', '.', '. . . . . . . m9'], { lowestRow: 6 }));
    const b = launch(w, X(7), centerY(3), 0, -BALL_SPEED);
    b.mad = ['mega']; b.r = 2 * BALL_R;
    const ev = run(w, 120, () => hpAt(w, 6, 7) !== 9);
    expect(ev.filter((e) => e.type === 'grow')).toMatchObject([{ giga: true }]);
    expect(hpAt(w, 6, 7)).toBe(7); // the hit that changes it is a Mega hit
    expect(b.giga).toBe(true);
    expect(b.r).toBe(2 * BALL_R); // no further growth (CHG-060)
    Object.assign(b, { x: X(7), y: centerY(8), vx: 0, vy: -BALL_SPEED, contacts: [] });
    run(w, 200, () => hpAt(w, 10, 7) !== 20);
    expect(hpAt(w, 10, 7)).toBe(16);
    // Another mega block changes nothing more.
    Object.assign(b, { x: X(7), y: centerY(3), vx: 0, vy: -BALL_SPEED, contacts: [] });
    const again = run(w, 120, () => hpAt(w, 6, 7) !== 7);
    expect(again.some((e) => e.type === 'grow')).toBe(false);
    expect(hpAt(w, 6, 7)).toBe(3);
  });
});

describe('angled steel (REQ-084)', () => {
  it('parses ◣ ◢ ◤ ◥ as steel with a slope', () => {
    expect(['◣', '◢', '◤', '◥'].map((t) => parseToken(t))).toEqual([0, 1, 2, 3].map((slope) => ({ t: 'block', kind: 'steel', hp: 1, hidesSpinner: false, slope })));
  });
  // A ball fired straight up the middle of column 7 into each orientation of the block at row 10.
  const upInto = (tok: string) => {
    const w = createWorld(lvl([`. . . . . . . ${tok}`, '.', '.', '9'], { lowestRow: 7 }));
    const b = launch(w, X(7), centerY(7), 0, -BALL_SPEED);
    run(w, 200, () => b.vy > -BALL_SPEED * 0.5);
    return { w, b };
  };
  it('turns a ball moving straight up into its diagonal face sideways, toward where the face points', () => {
    // The shallow-angle guard (fixVelocity) keeps a little vertical speed, so "sideways" is within a few degrees.
    const left = upInto('◥').b; // solid upper-right: the face looks down and left
    expect(left.vx).toBeLessThan(-0.99 * BALL_SPEED);
    const right = upInto('◤').b; // solid upper-left: the face looks down and right
    expect(right.vx).toBeGreaterThan(0.99 * BALL_SPEED);
  });
  it('sends a ball straight back off its flat underside', () => {
    for (const tok of ['◣', '◢']) {
      const { b } = upInto(tok);
      expect(b.vx, tok).toBeCloseTo(0, 6);
      expect(b.vy, tok).toBeCloseTo(BALL_SPEED, 0);
    }
  });
  it('lets a ball through the empty half', () => {
    // Solid lower-left (◣): its diagonal runs from the upper-left to the lower-right corner. A ball moving
    // down and to the right, parallel to it and 16 units into the open half, crosses the cell untouched.
    const w = createWorld(lvl(['. . . . . . . ◣', '.', '.', '9'], { lowestRow: 7 }));
    const v = BALL_SPEED * Math.SQRT1_2;
    const off = 16 * Math.SQRT1_2;
    const b = launch(w, X(7) - CELL + off, centerY(10) - CELL - off, v, v);
    run(w, 60, () => b.x > X(7) + CELL);
    expect(b.x).toBeGreaterThan(X(7) + CELL);
    expect(b.vx).toBe(v);
    expect(b.vy).toBe(v);
  });
  it('never breaks and does not count toward clearing', () => {
    const { w } = upInto('◣');
    for (let i = 0; i < 100; i++) hit(w, 10, 7);
    expect(w.grid[10][7]).toMatchObject({ kind: 'steel', slope: 0 });
    expect(breakableCount(w)).toBe(1);
  });
});

describe('rotating steel (REQ-069)', () => {
  it('parses R and R@N', () => {
    expect(parseToken('R')).toEqual({ t: 'block', kind: 'rotor', hp: 1, hidesSpinner: false, steel: true });
    expect(parseToken('R@2')).toMatchObject({ kind: 'rotor', steel: true, ch: '2' });
  });
  it('turns 45° on each hit, sends a straight shot back, and takes no damage', () => {
    const w = createWorld(lvl(['. . . . . . . R', '.', '.', '9'], { lowestRow: 7 }));
    const b = launch(w, X(7) + 3, centerY(7), 0, -BALL_SPEED);
    const ev = run(w, 200, (e) => e.some((x) => x.type === 'rotor'));
    expect(ev).toContainEqual(expect.objectContaining({ type: 'rotor', turn: 1 }));
    expect(b.vx).toBe(0);
    const cell = w.grid[10][7];
    expect(cell && cell.t === 'block' && cell.steel && cell.hp).toBe(1);
    expect(ev.some((x) => x.type === 'break')).toBe(false);
  });
  it('is untouched by a bomb and does not count toward clearing the level', () => {
    const w = createWorld(lvl(['. . . . . . . R', '.', '. . . . . . . b1'], { lowestRow: 8 }));
    expect(breakableCount(w)).toBe(1);
    const ev = hit(w, 8, 7);
    expect(ev.some((x) => x.type === 'bomb')).toBe(true);
    const cell = w.grid[10][7];
    expect(cell && cell.t === 'block' && cell.steel).toBe(true);
    expect(breakableCount(w)).toBe(0);
  });
});

describe('flare blocks and midnight (REQ-070)', () => {
  it('parses lN as a flare block and the midnight flag', () => {
    expect(parseToken('l4')).toMatchObject({ t: 'block', kind: 'flare', hp: 4 });
    expect(lvl(['1'], { midnight: true }).midnight).toBe(true);
    expect(lvl(['1']).midnight).toBeUndefined();
  });
  it('every hit on a flare block emits a flare event, marked when it breaks', () => {
    const w = createWorld(lvl(['. . . l2'], { lowestRow: 8 }));
    expect(hit(w, 8, 3)).toContainEqual({ type: 'flare', r: 8, c: 3, broke: false });
    expect(hit(w, 8, 3)).toContainEqual({ type: 'flare', r: 8, c: 3, broke: true });
    expect(w.grid[8][3]).toBeNull();
  });
});

describe('rotating blocks (REQ-059)', () => {
  it('turn 45° on each hit; on a corner they deflect a straight shot sideways', () => {
    const w = createWorld(lvl(['. . . . . . . r9'], { lowestRow: 10 }));
    const b = launch(w, X(7) + 3, centerY(7), 0, -BALL_SPEED);
    const ev = run(w, 200, (e) => e.some((x) => x.type === 'rotor'));
    expect(ev).toContainEqual(expect.objectContaining({ type: 'rotor', turn: 1 }));
    expect(b.vx).toBe(0); // the upright square sent it straight back
    // Now the block stands on a corner: the same shot glances off to the right.
    Object.assign(b, { x: X(7) + 3, y: centerY(7), vx: 0, vy: -BALL_SPEED, contacts: [] });
    run(w, 200, (e) => e.some((x) => x.type === 'rotor'));
    expect(b.vx).toBeGreaterThan(BALL_SPEED * 0.5);
    const cell = w.grid[10][7];
    expect(cell && cell.t === 'block' && cell.turn).toBe(2);
  });
  it('spreading blocks never grow next to one', () => {
    const w = createWorld(lvl(['. . . s1 . r9', '. . . 1 . .'], { lowestRow: 10 }));
    const ev: GameEvent[] = [];
    const rules = new Rules(w, ev);
    rules.damage(10, 3, 1, 'ball'); // a non-spreading neighbor breaks
    rules.drain();
    // The spread block at (11, 3) may grow up or left, but never right to (11, 4), beside the rotor at (11, 5).
    expect(w.grid[11][4]).toBeNull();
    expect(w.grid[12][3] ?? w.grid[11][2]).toBeTruthy();
  });
  it('spreading blocks may grow at its corners', () => {
    // The spread block at (11, 3) grows up first, to (12, 3), a corner of the rotor at (13, 4).
    const w = createWorld(lvl(['. . . . r9', '.', '. . . s1', '. . . 1'], { lowestRow: 10 }));
    const rules = new Rules(w, []);
    rules.damage(10, 3, 1, 'ball');
    rules.drain();
    expect(w.grid[12][3]).toMatchObject({ kind: 'spread' });
  });
  it('balls do not get stuck in the pockets between it and blocks at its corners', () => {
    for (const mega of [false, true]) for (let i = 0; i < 60; i++) {
      const w = createWorld(lvl(['. . . . . . # . #', '. . . . . . . R .', '. . . . . . # . #', '.', '9'], { lowestRow: 8 }));
      const t = (i / 60) * Math.PI * 2 + 0.01, dx = Math.cos(t), dy = Math.sin(t);
      const b = launch(w, X(7) - dx * CELL * 2.6, centerY(11) - dy * CELL * 2.6, dx * BALL_SPEED, dy * BALL_SPEED);
      if (mega) { b.mad = ['mega']; b.r = 2 * BALL_R; }
      let inside = 0, pushedIn = 0;
      for (let n = 0; n < 720; n++) {
        step(w);
        if (Math.abs(b.x - X(7)) < CELL * 1.5 && Math.abs(b.y - centerY(11)) < CELL * 1.5) inside++;
        // Never pushed into a steel corner block.
        for (const [r, c] of [[10, 6], [10, 8], [12, 6], [12, 8]]) if (Math.abs(b.x - X(c)) < CELL / 2 - 4 && Math.abs(b.y - centerY(r)) < CELL / 2 - 4) pushedIn++;
      }
      expect(pushedIn, `angle ${i}, mega ${mega}`).toBe(0); // counted, since an expect per step is slow
      expect(inside, `angle ${i}, mega ${mega}`).toBeLessThan(360);
    }
  }, 20_000); // 120 flights: slow on a busy machine
});

describe('one-way gates (REQ-060)', () => {
  it('let a ball through in their direction and bounce it the other way', () => {
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . ^'], { lowestRow: 6 }));
    const up = launch(w, X(7), centerY(4), 0, -BALL_SPEED);
    run(w, 60);
    expect(up.y).toBeLessThan(centerY(6) - CELL); // went straight through, upward
    expect(up.vy).toBeLessThan(0);
    const down = launch(w, X(7), centerY(8), 0, BALL_SPEED);
    const ev = run(w, 60);
    expect(ev.some((e) => e.type === 'gate')).toBe(true);
    expect(down.vy).toBeLessThan(0); // bounced back up
    expect(down.y).toBeLessThan(centerY(6));
  });
  it('sideways gates work the same way', () => {
    const w = createWorld(lvl(['9', '.', '.', '.', '.', '. . . . . . . >'], { lowestRow: 6 }));
    const right = launch(w, X(5), centerY(6), BALL_SPEED, -BALL_SPEED * 0.1);
    run(w, 50);
    expect(right.x).toBeGreaterThan(X(8));
    const left = launch(w, X(9), centerY(6), -BALL_SPEED, -BALL_SPEED * 0.1);
    run(w, 50);
    expect(left.vx).toBeGreaterThan(0);
  });
});

describe('the new mechanics in a real shot', () => {
  it('the showcase plays a full shot deterministically', async () => {
    const { runShot } = await import('../../src/sim/sim');
    const { hashWorld } = await import('../../src/sim/hash');
    const play = () => {
      const w = createWorld(loadLevel(showcase));
      fire(w, { x: 0.3, y: -1 });
      runShot(w);
      return hashWorld(w);
    };
    expect(play()).toBe(play());
  });
});

describe('creeping walls (REQ-062)', () => {
  /** A 3-wide wall at row 8 creeping up under a row of 1-HP blocks at row 9; more blocks at row 12. */
  const creepWorld = (dir: 'up' | 'down' = 'up') => createWorld(lvl(
    ['9', '.', '. . . . . 1 1 1', '.', '.', '. . . . . 1 1 1'],
    { lowestRow: 9, walls: [{ axis: 'creep', row: 8, col: 5, len: 3, dir }] },
  ));
  const flyAway = (w: World) => launch(w, X(13), centerY(2), 0, BALL_SPEED); // keeps the shot running, far away
  it('stays put while any block touches its leading face', () => {
    const w = creepWorld();
    flyAway(w);
    const y = w.walls[0].y;
    run(w, 240);
    expect(w.walls[0].y).toBe(y);
  });
  it('creeps into cleared space until it touches the next blocks, then stops', () => {
    const w = creepWorld();
    for (const c of [5, 6, 7]) w.grid[9][c] = null;
    flyAway(w).vy = 0.0001; // nearly parked, far from the wall
    run(w, 240 * 7);
    const m = w.walls[0];
    expect(m.y).toBe(cellY(11)); // rose from row 8 to row 11, just under the blocks at row 12
    expect(m.row).toBe(11);
  });
  it('one block still touching is enough to hold it', () => {
    const w = creepWorld();
    w.grid[9][5] = null; w.grid[9][6] = null;
    flyAway(w);
    run(w, 240 * 3);
    expect(w.walls[0].y).toBe(cellY(8));
  });
  it('waits while a ball is in the row ahead, so it cannot trap one', () => {
    const w = creepWorld();
    for (const c of [5, 6, 7]) w.grid[9][c] = null;
    const b = launch(w, X(6), centerY(9), BALL_SPEED * 0.6, -BALL_SPEED * 0.8);
    b.vx = 0; b.vy = 0; // parked in the row ahead
    run(w, 240);
    expect(w.walls[0].y).toBe(cellY(8));
    b.x = X(13); // gone
    run(w, 240);
    expect(w.walls[0].y).toBeLessThan(cellY(8));
  });
  it('creeps down too, never into row 0, and moves with the rows', () => {
    const w = createWorld(lvl(['9', '.', '.'], { lowestRow: 10, walls: [{ axis: 'creep', row: 5, col: 2, len: 2, dir: 'down' }] }));
    flyAway(w).x = X(12);
    run(w, 240 * 12);
    expect(w.walls[0].y).toBe(cellY(1));
  });
  it('a dev madness override parses like a level madness', async () => {
    const { madnessFromParam } = await import('../../src/sim/level');
    expect(madnessFromParam('mirrorTop')).toBe('mirrorTop');
    expect(madnessFromParam('mega,mirrorSide')).toEqual(['mega', 'mirrorSide']);
    expect(madnessFromParam('bogus')).toBeNull();
  });
  it('the loader checks dir', () => {
    const base = { id: 1, name: 'x', seed: 1, volley: 1, stars: { three: 3, two: 5 }, lowestRow: 3, rows: ['1 . . . . . . . . . . . . . .'] };
    expect(parseLevel({ ...base, walls: [{ axis: 'creep', row: 6, col: 0, len: 2 }] }).errors[0]?.message).toMatch(/dir/);
    expect(parseLevel({ ...base, walls: [{ axis: 'creep', row: 6, col: 0, len: 2, dir: 'up' }] }).errors).toEqual([]);
  });
});

describe('Top Mirror and Side Mirror madness (REQ-063)', () => {
  const ready = (w: World) => { w.meters[0].ready = true; return w; };
  const twins = (w: World) => w.balls.filter((b) => b.twin);
  it('Top Mirror: each twin starts at the top above the launcher and heads down, reflected top-bottom', () => {
    const w = ready(createWorld(lvl(['. . . . . . . . . . 9'], { madness: 'mirrorTop', volley: 3, lowestRow: 8 })));
    w.launcherX = X(4);
    fire(w, { x: 0.6, y: -0.8 });
    expect(twins(w)).toHaveLength(3);
    for (const t of twins(w)) {
      expect(t.x).toBe(X(4));
      expect(t.y).toBeLessThan(CELL);
      expect(t.vx).toBeCloseTo(0.6 * BALL_SPEED, 6);
      expect(t.vy).toBeCloseTo(0.8 * BALL_SPEED, 6);
    }
  });
  it('Top Mirror: a block in the way moves the start along the top edge', () => {
    const w = ready(createWorld(lvl(['. . . . 9'], { madness: 'mirrorTop', volley: 1, lowestRow: 19 })));
    w.launcherX = X(4);
    fire(w, { x: 0.6, y: -0.8 });
    const t = twins(w)[0];
    expect(Math.abs(t.x - X(4))).toBeGreaterThan(CELL / 2);
  });
  it('Side Mirror: aimed right, the twin starts on the left wall as high as the launcher is from it, heading right and up', () => {
    const w = ready(createWorld(lvl(['. . . . . . . . . . . . . . 9'], { madness: 'mirrorSide', volley: 2, lowestRow: 18 })));
    w.launcherX = X(4);
    fire(w, { x: 0.6, y: -0.8 });
    for (const t of twins(w)) {
      expect(t.x).toBeLessThan(BALL_R + 1);
      expect(t.y).toBeCloseTo(1056 - BALL_R - 0.5 - X(4), 6);
      expect(t.vx).toBeCloseTo(0.8 * BALL_SPEED, 6);
      expect(t.vy).toBeCloseTo(-0.6 * BALL_SPEED, 6);
    }
  });
  it('Side Mirror: aimed left, from the right wall', () => {
    const w = ready(createWorld(lvl(['9'], { madness: 'mirrorSide', volley: 1, lowestRow: 18 })));
    w.launcherX = X(10);
    fire(w, { x: -0.6, y: -0.8 });
    const t = twins(w)[0];
    expect(t.x).toBeGreaterThan(720 - BALL_R - 1);
    expect(t.vx).toBeLessThan(0);
    expect(t.vy).toBeLessThan(0);
  });
  it('Mirror World: the twins fly in mirror image on the other board, whichever is in front', () => {
    const back = [['9', ...Array(14).fill('.')].join(' ')];
    for (const flipped of [false, true]) {
      const w = ready(createWorld(lvl(['9'], { madness: 'mirrorBack', volley: 2, lowestRow: 18, back })));
      w.flipped = flipped;
      fire(w, { x: 0.6, y: -0.8 });
      const own = w.balls.filter((b) => !b.twin);
      expect(twins(w)).toHaveLength(2);
      for (const b of own) expect(b.plane).toBe(flipped ? 1 : 0);
      for (const t of twins(w)) { expect(t.plane).toBe(flipped ? 0 : 1); expect(t.vx).toBeCloseTo(-0.6 * BALL_SPEED, 6); }
    }
  });
  it('Mirror World needs a second board', () => {
    expect(() => lvl(['9'], { madness: 'mirrorBack' })).toThrow();
  });
  it('the twins play out and the shot ends normally; not in the Myriad cycle', async () => {
    const { runShot } = await import('../../src/sim/sim');
    const { MADNESS_ORDER } = await import('../../src/sim/types');
    const w = ready(createWorld(lvl(['9 9 9 9 9'], { madness: 'mirrorSide', volley: 3, lowestRow: 12 })));
    fire(w, { x: 0.3, y: -1 });
    runShot(w);
    expect(w.phase).toBe('aiming');
    expect(MADNESS_ORDER).not.toContain('mirrorSide');
    expect(MADNESS_ORDER).not.toContain('mirrorTop');
  });
});
