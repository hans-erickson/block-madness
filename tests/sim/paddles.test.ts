// Paddles and trap doors (REQ-097, DES-050), and the viewer's status labels (REQ-053).
import { describe, expect, it } from 'vitest';
import { AHEAD, VIEWER, labelOf } from '../../src/app/fx-scripts';
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { cloneWorld } from '../../src/sim/clone';
import { hashWorld } from '../../src/sim/hash';
import { parseLevel } from '../../src/sim/level';
import { SWING_TIME, paddleAt, paddleContact } from '../../src/sim/paddles';
import { toggleChannel } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import { BALL_SPEED, COLS, cellY, type World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { UP, X, lvl } from './helpers';

const full = (r: string) => { const t = r.split(' '); while (t.length < COLS) t.push('.'); return t.join(' '); };
/** A door across columns 2..5 of row 10, hinged at column 2; it opens upward. */
const door = (o: object = {}) => createWorld(lvl(['. . 9 9 9 9', '.', '.', '.', '.', '.', '.', '. . . . . . . . S1 . S1'], {
  volley: 1, lowestRow: 8, paddles: [{ row: 10, col: 2, len: 4, from: 'right', to: 'up', ch: '1' }], ...o,
}));
const shoot = (w: World, c: number) => { w.launcherX = X(c); fire(w, UP); for (let i = 0; i < 2400 && w.phase === 'flying'; i++) step(w); };
const hp = (w: World) => w.grid.flat().reduce((s, c) => s + (c?.t === 'block' ? c.hp : 0), 0);

describe('paddles (REQ-097)', () => {
  it('blocks balls at rest, lets them by once its switch is hit, and closes on the next hit', () => {
    const w = door();
    shoot(w, 4);
    expect(hp(w)).toBe(36);
    shoot(w, 8); // the switch
    expect(w.paddles![0]).toMatchObject({ on: true, k: 1 });
    shoot(w, 4);
    expect(hp(w)).toBeLessThan(36);
    const before = hp(w);
    shoot(w, 10);
    expect(w.paddles![0]).toMatchObject({ on: false, k: 0 });
    shoot(w, 4);
    expect(hp(w)).toBe(before);
  });
  it('takes SWING_TIME for the quarter turn, and turns back from wherever it is', () => {
    const w = door(), p = w.paddles![0];
    w.launcherX = X(13);
    fire(w, UP);
    toggleChannel(w, '1', []);
    for (let i = 0; i < Math.round((SWING_TIME / 2) * 240); i++) step(w);
    expect(p.k).toBeGreaterThan(0.4);
    expect(p.k).toBeLessThan(0.6);
    toggleChannel(w, '1', []);
    const k = p.k;
    step(w);
    expect(p.k).toBeLessThan(k);
  });
  it('a swinging paddle bats a ball that a still one would not touch', () => {
    const w = door(), p = w.paddles![0];
    w.launcherX = X(13);
    fire(w, UP);
    step(w);
    const b = w.balls[0];
    Object.assign(b, { x: X(2), y: cellY(11) + 24, vx: BALL_SPEED, vy: 0.0001 }); // flying level, a row above the door
    toggleChannel(w, '1', []);
    let vy = 0;
    for (let i = 0; i < 30; i++) { step(w); vy = Math.min(vy, b.vy); }
    expect(vy).toBeLessThan(-BALL_SPEED * 0.5); // sent upward
    expect(Math.hypot(b.vx, b.vy)).toBeCloseTo(BALL_SPEED, 3);
    expect(p.k).toBeGreaterThan(0);
  });
  it('never leaves a ball inside it, whichever way it swings', () => {
    const w = createWorld(lvl(['. . . . . . . . . . . 99 99', '.', '.', '.', '. . . . . . . . . . S1'], { volley: 30, lowestRow: 8, paddles: [{ row: 10, col: 2, len: 4, from: 'right', to: 'up', ch: '1' }] }));
    w.launcherX = X(4);
    fire(w, { x: 0.1, y: -0.995 });
    let worst = 0;
    for (let i = 0; i < 2400 && w.phase === 'flying'; i++) {
      if (i % 50 === 0) toggleChannel(w, '1', []);
      step(w);
      for (const b of w.balls) if (b.state === 'flying') worst = Math.max(worst, paddleContact(w.paddles![0], b.x, b.y, b.r)?.depth ?? 0);
    }
    expect(worst).toBeLessThan(2);
    expect(w.phase).toBe('aiming');
  });
  it('a closed trap door between steel lets no ball squeeze by, at the hinge or the tip', () => {
    // Straight up through every x under the door and its ends; a ball once slipped between the hinge and the steel.
    for (let x = 5 * 48 - 20; x <= 9 * 48 + 20; x += 1) {
      const w = createWorld(lvl(['. . . . . 99 99 99 99', '.', '.', '.', '# # # # # . . . . # # # # # #', '.', '.', 'S1'], {
        volley: 1, lowestRow: 7, paddles: [{ row: 10, col: 5, len: 4, from: 'right', to: 'up', ch: '1' }],
      }));
      w.launcherX = X(12);
      fire(w, UP);
      step(w);
      const b = w.balls[0];
      Object.assign(b, { x, y: cellY(8), vx: 0, vy: -BALL_SPEED });
      for (let i = 0; i < 60; i++) { step(w); expect(b.y, `x ${x}`).toBeGreaterThan(cellY(10)); }
    }
  });
  it('keeps its sweep clear, rides down with the rows, and leaves at the bottom', () => {
    const w = door({ lowestRow: 8, paddles: [{ row: 3, col: 2, len: 2, from: 'right', to: 'up', ch: '1' }] });
    expect(paddleAt(w, 3, 3)).toBe(true);
    expect(paddleAt(w, 4, 2)).toBe(true);
    expect(paddleAt(w, 2, 2)).toBe(false);
    shoot(w, 13);
    expect(w.paddles![0].row).toBe(2);
    shoot(w, 13); shoot(w, 13);
    expect(w.paddles).toHaveLength(0);
  });
  it('rejects a level whose paddle would hit something or leave the board', () => {
    const bad = (paddle: object, rows = ['. . . . . 9', '.', '. . . . . . . . S1']) => parseLevel({ id: 't', name: 't', seed: 1, volley: 1, stars: { three: 1, two: 2 }, lowestRow: 8, rows: rows.map(full), paddles: [{ row: 10, col: 2, len: 4, from: 'right', to: 'down', ch: '1', ...paddle }] }).errors.map((e) => e.message).join();
    expect(bad({ col: 0, len: 3 })).toBe('');
    expect(bad({})).toMatch('hit something');
    expect(bad({ to: 'left' })).toMatch('quarter turn');
    expect(bad({ col: 13, len: 3 })).toMatch('off the board');
    expect(bad({ col: 0, len: 3, ch: '2' })).toMatch('no switch');
  });
  it('is deterministic and survives a copy', () => {
    const run = (w: World) => { w.launcherX = X(8); fire(w, UP); for (let i = 0; i < 400; i++) step(w); return hashWorld(w); };
    const a = door();
    expect(run(cloneWorld(a))).toBe(run(a));
  });
});

describe('viewer status labels (REQ-053)', () => {
  it('every label belongs to an entry, and says planned or idea', () => {
    for (const id of Object.keys(AHEAD)) expect(VIEWER.some((v) => v.id === id), id).toBe(true);
    const name = (id: string) => labelOf(VIEWER.find((v) => v.id === id)!);
    expect(name('birdCatch')).toMatch(/^A bird/); // built in chapter 9
    expect(name('clank')).toMatch(/^Plated/); // built in chapter 8
    expect(name('polarize')).toMatch(/^Polarity/); // built in chapter 7
    expect(name('rubble')).toMatch(/^Idea: /);
    expect(name('well')).toBe('Gravity well');
    for (const v of VIEWER) expect(v.name).not.toMatch(/^(Idea|Planned)/);
  });
  it('nothing is still planned for a chapter that is built', () => {
    const built = CAMPAIGN_LEVELS.length / 10;
    for (const [id, a] of Object.entries(AHEAD)) if (a !== 'idea') expect(a, id).toBeGreaterThan(built);
  });
  it('no entry is planned before the chapter that introduces a piece it uses', () => {
    // Each unbuilt piece: the entry that introduces it, and how to spot it on a staged board.
    const uses = (w: World): string[] => {
      const out = new Set<string>();
      if (w.paddles?.length) out.add('trapDoor');
      if (w.birds?.length) out.add('birdCatch');
      for (const m of w.walls) if (m.ch) out.add(m.alt === undefined ? 'wallReverse' : 'wallSpeed');
      for (const c of w.grid.flat()) {
        if (c?.t === 'switch' && c.fuse) out.add('fuse');
        if (c?.t === 'switch' && c.timer) out.add('timerSwitch');
        if (c?.t === 'emag') out.add('emag');
        if (c && 'pole' in c && c.pole) out.add(c.t === 'door' ? 'filter' : 'polarize');
        if (c?.t === 'block' && c.key) out.add('keyDone');
        if (c?.t === 'block' && c.tough) out.add('clank');
      }
      return [...out];
    };
    const when = (id: string) => (AHEAD[id] === undefined ? 0 : AHEAD[id] === 'idea' ? 99 : (AHEAD[id] as number));
    const seen = new Set<string>();
    for (const v of VIEWER) for (const piece of uses(v.stage().world)) { seen.add(piece); expect(when(v.id), `${v.id} uses ${piece}`).toBeGreaterThanOrEqual(when(piece)); }
    expect(seen.size).toBe(11); // every kind above was spotted somewhere
  });
  it.each(['trapDoor', 'paddle', 'trapDoorFuse'])('%s swings', (id) => {
    const s = VIEWER.find((v) => v.id === id)!.stage();
    let swings = 0;
    for (let i = 0; i < s.simulate * 240; i++) { if (s.again && s.world.phase === 'aiming') fire(s.world, s.again); swings += step(s.world).filter((e) => e.type === 'paddle').length; }
    expect(swings).toBe({ trapDoor: 2, paddle: 5, trapDoorFuse: 1 }[id]);
  });
});
