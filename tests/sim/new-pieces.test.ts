// Pieces built ahead of their levels and shown in the effects viewer (REQ-086..REQ-092, DES-047, DES-048).
import { describe, expect, it } from 'vitest';
import { VIEWER } from '../../src/app/fx-scripts';
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { BIRD_R, DIVE_DEPTH, MAX_PASSES, birdTarget } from '../../src/sim/birds';
import { cloneWorld } from '../../src/sim/clone';
import { hashWorld } from '../../src/sim/hash';
import { parseLevel, parseToken } from '../../src/sim/level';
import { Rules, TIMER_STEPS, peckSwitch, toggleChannel } from '../../src/sim/rules';
import { fire, recall, step } from '../../src/sim/sim';
import { BALL_R, BALL_SPEED, CELL, COLS, SPARK_STEPS, W, cellX, cellY, type GameEvent, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { scaleLevelJson } from '../../tools/human';
import { UP, X, lvl } from './helpers';

const run = (w: World, steps: number, each: (ev: GameEvent[]) => void = () => {}) => { for (let i = 0; i < steps && w.phase === 'flying'; i++) each(step(w)); };
const full = (r: string) => { const t = r.split(' '); while (t.length < COLS) t.push('.'); return t.join(' '); };
const json = (rows: string[], o: object = {}) => ({ id: 't', name: 't', seed: 1, volley: 1, stars: { three: 1, two: 2 }, lowestRow: 8, ...o, rows: rows.map(full) });

describe('birds that smuggle balls between boards (REQ-107)', () => {
  // The tunnel is walled in on board A, and opens into a closed vault on board B.
  const front = ['9 . . . . . . . . . . . . . 9', '. . . . . . # # # . . . . . .', '. . . . . . # T # . . . . . .', '. . . . . . # # # . . . . . .'];
  const vault = ['. . . . # # # # # # # . . . .', '. . . . # 9 . . . 9 # . . . .', '. . . . # . . . . . # . . . .', '. . . . # # # # # # # . . . .'];
  const world = (o: object = {}) => createWorld(parseLevel(json(front, { back: vault, lowestRow: 14, birds: [{ row: 8, col: 4 }], ...o })).level!);
  const load = (w: World, i = 0) => {
    const d = w.birds![i];
    w.phase = 'flying';
    d.t = 1000;
    w.balls.push({ ...makeBall(w, 1), plane: d.plane, x: d.x, y: d.y, vx: 0, vy: -1500 });
    return d;
  };
  it('carries its ball over the steel, through the tunnel, throws it at a block there, and goes home', () => {
    const w = world(), d = load(w), log: string[] = [];
    let threw = -1, hits = 0, inside = 0;
    run(w, 240 * 6, (ev) => {
      if (d.trip === 'drop') inside++;
      for (const e of ev) {
        if (e.type === 'birdCatch' || e.type === 'tunnel' || e.type === 'birdRelease') log.push(`${e.type} ${d.plane}`);
        if (e.type === 'birdRelease') threw = w.balls.find((b) => b.thrown)?.plane ?? 0;
        if (e.type === 'hit' && e.plane) hits++;
      }
    });
    expect(log.slice(0, 3)).toEqual(['birdCatch 0', 'tunnel 1', 'birdRelease 1']);
    expect(threw).toBe(1);
    expect(inside).toBeLessThan(120); // it sees the blocks from the tunnel, and throws at once
    expect(hits).toBeGreaterThan(0);
    expect(d).toMatchObject({ plane: 0, home: 0, ball: null });
    expect(d.trip).toBeUndefined();
  });
  it('catches only balls on its own board, and one that lives on board B smuggles the other way', () => {
    const w = world();
    load(w);
    w.balls[w.balls.length - 1].plane = 1;
    let caught = 0;
    run(w, 20, (ev) => { caught += ev.filter((e) => e.type === 'birdCatch').length; });
    expect(caught).toBe(0);
    const v = world({ birds: [{ row: 8, col: 4, board: 'B' }] }), d = load(v), to: number[] = [];
    expect(d.plane).toBe(1);
    run(v, 240 * 3, (ev) => { for (const e of ev) if (e.type === 'tunnel') to.push(e.to); });
    expect(to[0]).toBe(0);
  });
  it('throws on its own board when there is no tunnel, and drops its ball on a recall wherever it is', () => {
    const w = createWorld(parseLevel(json(['9 9 9 9 9 9 9', '. . . . . . . . . . . . . . F'], { back: ['9', '.'].map(full), lowestRow: 14, birds: [{ row: 8, col: 4 }] })).level!);
    const d = load(w);
    let crossed = false;
    run(w, 240 * 3, () => { crossed ||= d.plane === 1; });
    expect(crossed).toBe(false);
    const v = world(), e = load(v);
    for (let i = 0; i < 2400 && e.trip !== 'drop'; i++) step(v);
    expect(e.trip).toBe('drop');
    v.canRecall = true;
    recall(v);
    expect(e.ball).toBeNull();
    expect(v.balls.every((b) => b.state === 'falling')).toBe(true);
    run(v, 240 * 10);
    expect(v.phase).toBe('aiming');
  });
  it('does not wait long in the tunnel when no block is in a clear line, and delivers nothing to a clear board', () => {
    // The only block is level with the tunnel, too flat for a clear throw.
    const flat = ['. . . . # # # # # # # . . . .', '. . . . # . . . . . # . . . .', '. . . . # 9 . . . 9 # . . . .', '. . . . # # # # # # # . . . .'];
    const w = world({ back: flat }), d = load(w);
    let inside = 0, thrown = 0;
    run(w, 240 * 4, (ev) => { if (d.trip === 'drop') inside++; thrown += ev.filter((e) => e.type === 'birdRelease').length; });
    expect(thrown).toBeGreaterThan(0);
    expect(inside).toBeLessThan(160);
    const v = world({ back: vault.map((r) => r.replace(/9/g, '.')) }), e = load(v);
    let crossed = false;
    run(v, 240 * 4, () => { crossed ||= e.plane === 1; });
    expect(crossed).toBe(false);
  });
  it('with a reach, a bird snatches a ball that only comes close (REQ-109)', () => {
    const caught = (reach?: number) => {
      const w = world({ birds: [{ row: 8, col: 4, ...(reach ? { reach } : {}) }] }), d = load(w), b = w.balls[w.balls.length - 1];
      b.x = d.x + 48; // past the bird's edge, within a cell of it
      b.y = d.y + 100;
      const jumps: number[] = [];
      let x = b.x, y = b.y, n = 0;
      run(w, 60, (ev) => {
        n += ev.filter((e) => e.type === 'birdCatch').length;
        const at = d.ball ?? b;
        jumps.push(Math.hypot(at.x - x, at.y - y));
        x = at.x; y = at.y;
      });
      return { n, jump: Math.max(...jumps) };
    };
    expect(caught().n).toBe(0);
    expect(caught(0.6).n).toBe(1);
    expect(caught(0.6).jump).toBeLessThan(12); // it glides into the claws, never jumps
    expect(parseLevel(json(['9'], { birds: [{ row: 12, col: 3, reach: 9 }] })).errors[0].path).toBe('birds[0]');
  });
  it('a ball stuck in a small room with blocks left gets the tornado, not a trip home (REQ-079)', () => {
    const w = world({ birds: undefined, rows: ['. . . . . . . . . . . . . . .', '. . . . . . # # # . . . . . .', '. . . . . . # T # . . . . . .', '. . . . . . # # # . . . . . .'].map(full) });
    w.phase = 'flying';
    w.balls.push({ ...makeBall(w, 1), plane: 1, x: X(6), y: cellY(16) + CELL / 2, vx: 1500, vy: 0, idle: 8 * 240, idleHits: 99 });
    const seen: string[] = [];
    run(w, 240 * 6, (ev) => { for (const e of ev) if (/^tornado(Release)?$|^freed$/.test(e.type)) seen.push(e.type); });
    expect(seen.slice(0, 2)).toEqual(['tornado', 'tornadoRelease']);
    expect(seen).not.toContain('freed');
  });
  it('a board for a bird needs two boards', () => {
    expect(parseLevel(json(['9'], { birds: [{ row: 12, col: 3, board: 'B' }] })).errors[0].path).toBe('birds[0]');
  });
});

describe('birds (REQ-086)', () => {
  const bird = (o: object = {}) => createWorld(lvl(['9 . . . . . .', '. . . . . . .'], { volley: 1, lowestRow: 14, birds: [{ row: 8, col: 3, speed: 1 }], ...o }));
  it('catches a ball, carries it, and throws it at the block it sees', () => {
    const w = bird();
    w.launcherX = X(3);
    fire(w, UP);
    let caught = false, vy = 0;
    run(w, 240 * 4, (ev) => {
      if (ev.some((e) => e.type === 'birdCatch')) { caught = true; expect(w.balls).toHaveLength(0); }
      if (ev.some((e) => e.type === 'birdRelease')) vy = w.balls[0].vy;
    });
    expect(caught).toBe(true);
    expect(vy / 1500).toBeLessThan(-0.17); // up at the only block, at least 10° from level
    expect(w.phase).toBe('aiming'); // the shot waited for the carried ball, then ended
  });
  it('the throw is a talon strike: its first damage is doubled, once (REQ-103)', () => {
    const w = bird();
    w.launcherX = X(3);
    fire(w, UP);
    let thrown: { talon?: boolean; homing?: number; thrown?: boolean } | null = null;
    const talons: GameEvent[] = [], block = w.grid.find((r) => r[0])![0] as { id: number };
    let hits = 0;
    run(w, 240 * 4, (ev) => {
      if (ev.some((e) => e.type === 'birdRelease')) thrown = { ...w.balls[0] };
      talons.push(...ev.filter((e) => e.type === 'talon'));
      hits += ev.filter((e) => e.type === 'hit' && e.id === block.id).length;
    });
    expect(thrown).toMatchObject({ talon: true, thrown: true, homing: 240 });
    expect(talons).toHaveLength(1);
    expect(hits).toBeGreaterThan(0);
    expect(w.grid.find((r) => r[0])![0]).toMatchObject({ hp: 9 - hits - 1 }); // one of the hits counted twice
  });
  /** A ball held at (col, row), and where a bird would throw it, as [row, col]. */
  const aim = (rows: string[], col: number, row: number) => {
    const w = createWorld(lvl(rows, { volley: 1, lowestRow: 8 })), at = birdTarget(w, { ...makeBall(w, 0), x: X(col), y: cellY(row) + CELL / 2 });
    return at && [Math.round((cellY(0) + CELL / 2 - at.y) / CELL), Math.floor(at.x / CELL)];
  };
  it('throws at a block in sight, never at one behind steel', () => {
    expect(aim(['. . . . . . . .', '. # . . . # . .', '. # 9 . . # 9 .', '. # # # # # . .'], 3, 10)).toEqual([9, 2]);
  });
  it('throws at the way out when no block is in sight, and waits when it sees neither', () => {
    const roof = '# # # # # # . # # # # # # # #';
    expect(aim(['. . . .', roof, '9 . . .'], 6, 10)).toEqual([7, 6]);
    expect(aim(['. . . .', '# '.repeat(15).trim(), '9 . . .'], 6, 10)).toBeNull();
  });
  it('balls that birds keep in the air over a closed floor still call the tornado (REQ-079)', () => {
    const w = createWorld(lvl(['. . . .', '. . . .', '. . . .', '. . . .', '# '.repeat(15).trim(), '. . . .', '. . 9 9 9 .'], { volley: 1, lowestRow: 13, birds: [{ row: 18, col: 2 }, { row: 19, col: 12, dir: 'left' }] }));
    fire(w, UP); step(w);
    w.balls = [3, 9].map((c) => ({ ...makeBall(w, 0), state: 'flying' as const, x: X(c), y: cellY(18) + CELL / 2, vx: 900, vy: 1200 }));
    let called = -1, caught = 0;
    run(w, 240 * 40, (ev) => { for (const e of ev) { if (e.type === 'tornado' && called < 0) called = w.time; if (e.type === 'birdCatch' && called < 0) caught++; } });
    expect(caught).toBeGreaterThan(0);
    expect(called).toBeGreaterThan(0);
    expect(called / 240).toBeLessThan(16);
  });
  it('turns around at the side walls and drops its ball on Recall', () => {
    const w = bird({ birds: [{ row: 8, col: 3, speed: 600 }] });
    w.launcherX = X(10);
    fire(w, UP);
    const xs: number[] = [];
    run(w, 600, () => { xs.push(w.birds![0].x); w.balls.forEach((b) => { b.idle = 0; }); });
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(BIRD_R);
    expect(Math.max(...xs)).toBeLessThanOrEqual(W - BIRD_R);
    const v = bird();
    v.launcherX = X(3);
    fire(v, UP);
    while (!v.birds![0].ball) step(v);
    v.canRecall = true;
    recall(v);
    expect(v.birds![0].ball).toBeNull();
    expect(v.balls[0].state).toBe('falling');
  });
  it('dives now and then, but never closer to the blocks below than a ball in its claws needs', () => {
    const w = createWorld(lvl(['. . . . . . .', '9 9 9 9 9 9 9'], { volley: 1, lowestRow: 17, birds: [{ row: 19, col: 3 }, { row: 19, col: 10 }] }));
    fire(w, UP);
    const y0 = w.birds![0].y, deepest = [0, 0];
    run(w, 240 * 8, () => { w.balls.forEach((b) => { b.idle = 0; }); w.birds!.forEach((d, i) => { deepest[i] = Math.max(deepest[i], d.y - y0); }); });
    // The blocks' top is 1.5 cells under the bird's center: room for a dive, but not a full one.
    expect(deepest[0]).toBeGreaterThan(CELL * 0.5); // the second bird's first dive comes later
    for (const d of deepest) { expect(d).toBeLessThan(Math.min(DIVE_DEPTH, 1.5 * CELL - BIRD_R - 2 * BALL_R) + 0.01); }
  });
  it('plays the same from a copy of the world (REQ-036)', () => {
    const w = bird();
    w.launcherX = X(3);
    fire(w, UP);
    run(w, 150);
    const c = cloneWorld(w);
    run(w, 300); run(c, 300);
    expect(hashWorld(c)).toBe(hashWorld(w));
  });
});

describe('switched walls (REQ-087)', () => {
  it('a channel reverses a wall, or trades its speed, and back again', () => {
    const w = createWorld(lvl(['9 . . . . . .', '. . . . . . .', '. . . S1 . . .'], { lowestRow: 8, walls: [
      { axis: 'creep', row: 14, col: 0, len: 2, dir: 'up', ch: '1' }, { axis: 'h', row: 13, col: 4, len: 2, range: [0, 5], speed: 48, fast: 0, ch: '1' }] }));
    toggleChannel(w, '1', []);
    expect([w.walls[0].dir, w.walls[1].speed]).toEqual([-1, 0]);
    toggleChannel(w, '1', []);
    expect([w.walls[0].dir, w.walls[1].speed]).toEqual([1, 48]);
  });
  it('a wall counts as a switch target, and bad wiring is reported', () => {
    const wall = { axis: 'h', row: 9, col: 4, len: 2, range: [0, 5] };
    expect(parseLevel(json(['9', '.', 'S1'], { walls: [{ ...wall, ch: '1' }] })).errors).toEqual([]);
    expect(parseLevel(json(['9', '.', 'S1'], { walls: [wall] })).errors.length).toBeGreaterThan(0);
    expect(parseLevel(json(['9', '.', '.'], { walls: [{ ...wall, ch: '1' }] })).errors.length).toBeGreaterThan(0);
  });
});

describe('key blocks (REQ-088)', () => {
  it('the channel toggles once, when the last key block breaks', () => {
    const w = createWorld(lvl(['. . . 1!1 . . 9', '. . . 1!1 . . .', 'D@1 . . . . . .'], { volley: 2, lowestRow: 10 }));
    w.launcherX = X(3);
    fire(w, UP);
    const at: number[] = [];
    run(w, 900, (ev) => ev.forEach((e) => { if (e.type === 'keyDone') at.push(w.grid.flat().filter((c) => c?.t === 'block' && c.key).length); }));
    expect(at).toEqual([0]);
    expect(w.channels).toEqual({ 1: true });
  });
  it('keeps its key when HP is scaled; steel and gems can\'t be keys', () => {
    expect(scaleLevelJson({ rows: ['4!1 c2!3 b5!2'] }, 2).rows).toEqual(['8!1 c4!3 b5!2']);
    expect(scaleLevelJson({ rows: ['6◢ f5◣i3◥ ◢ #f◣ 4◢◣'] }, 2).rows).toEqual(['12◢ f10◣i6◥ ◢ #f◣ 8◢◣']); // half blocks (REQ-141)
    expect(parseToken('#!1')).toBeNull();
    expect(parseToken('*5!1')).toBeNull();
  });
});

describe('timer switches and fuses (REQ-089)', () => {
  const shoot = (tok: string) => {
    const w = createWorld(lvl(['9 . . . . . .', 'D@1 . . . . . .', `. . . ${tok} . . .`], { volley: 1, lowestRow: 8 }));
    w.launcherX = X(3);
    fire(w, UP);
    while (!w.channels?.['1']) step(w);
    return w;
  };
  it('a timer flips back after its time, or at the end of the shot', () => {
    const w = shoot('S1t');
    w.balls.forEach((b) => { b.vx = 1499; b.vy = 1; b.y = 700; });
    const t0 = w.time;
    while (w.channels!['1'] && w.time - t0 < TIMER_STEPS + 10) { step(w); w.balls.forEach((b) => { b.y = 700; b.idle = 0; }); }
    expect(w.time - t0).toBe(TIMER_STEPS);
    const s = shoot('S1t');
    run(s, 2000);
    expect(s.phase).toBe('aiming');
    expect(s.channels!['1']).toBe(false);
    expect(s.timing).toBeUndefined();
  });
  it('a new volley that hits a running timer starts its time again, and the door still shuts at the end', () => {
    const w = shoot('S1t'), sw = () => w.grid.flat().find((c) => c?.t === 'switch') as { lastShot?: number; lastVolley?: number; backAt?: number };
    for (let i = 0; i < 480; i++) { step(w); w.balls.forEach((b) => { b.x = X(6); b.y = 700; b.vx = 0; b.vy = 1; b.idle = 0; }); }
    const before = sw().backAt!;
    Object.assign(w.balls[0], { volley: 1, x: X(3), y: 560, vx: 0, vy: -1500 });
    while (sw().backAt === before) { step(w); expect(w.channels!['1']).toBe(true); }
    expect(sw().backAt! - w.time).toBe(TIMER_STEPS);
    expect(w.channels!['1']).toBe(true);
    run(w, 3000);
    expect(w.channels!['1']).toBe(false);
  });
  it('a fuse is gone after one use and its effect stays', () => {
    const w = shoot('S1x');
    run(w, 2000);
    expect(w.grid.flat().some((c) => c?.t === 'switch')).toBe(false);
    expect(w.channels!['1']).toBe(true);
  });
});

describe('plated blocks (REQ-090), refill rows (REQ-092)', () => {
  it('only a sped-up ball hurts a plated block (for 2: its momentum adds 1)', () => {
    for (const [accel, hp] of [[1, 5], [1.5, 3]]) {
      const w = createWorld(lvl(['. . . k5 . . .'], { volley: 1, lowestRow: 10 }));
      w.launcherX = X(3);
      fire(w, UP);
      step(w);
      w.balls[0].accel = accel;
      run(w, 2000);
      expect(w.grid.flat().find((c) => c?.t === 'block')).toMatchObject({ hp });
    }
  });
  it('the top row refills with the level\'s fixed objects, and only those are allowed', () => {
    const w = createWorld(lvl(['9 . . . . . .'], { volley: 1, lowestRow: 10, refill: full('. . . # . ^') }));
    w.launcherX = X(10);
    for (let i = 0; i < 2; i++) { fire(w, UP); run(w, 2000); }
    for (const r of [19, 18]) { expect(w.grid[r][3]).toMatchObject({ t: 'block', kind: 'steel' }); expect(w.grid[r][5]).toMatchObject({ t: 'gate' }); }
    expect(w.grid[17][3]).toBeNull();
    expect(parseLevel(json(['9'], { refill: full('5') })).errors.length).toBeGreaterThan(0);
  });
});

describe('in the effects viewer, and nowhere else yet', () => {
  it.each(['coin', 'keyDone', 'timerSwitch', 'fuse', 'clank', 'rubble', 'birdCatch', 'birdRelease', 'portalWrap', 'switchStay', 'rotorSwitch', 'channel', 'pushReveal'])('%s shows its event', (id) => {
    const v = VIEWER.find((x) => x.id === id)!;
    const s = v.stage(), seen = new Set<string>(s.events.map((e) => e.type));
    for (let i = 0; i < s.simulate * 240; i++) {
      if (s.again && s.world.phase === 'aiming') fire(s.world, s.again);
      for (const e of step(s.world)) seen.add(e.type);
    }
    expect(seen.has(v.event!)).toBe(true);
  });
  it('no campaign level uses birds before chapter 9 or channels before chapter 11, or refill rows, which are only an idea; Second Wind alone has rubble (REQ-091)', () => {
    CAMPAIGN_LEVELS.forEach((L, i) => expect((i < 80 ? L.birds : null) ?? L.refill ?? null, L.name).toBeNull());
    expect(CAMPAIGN_LEVELS.filter((L) => L.seal).map((L) => L.id)).toEqual(['second-wind']);
    for (const L of CAMPAIGN_LEVELS.slice(0, 100)) expect(L.rows.flat().some((t) => t.t === 'channel'), L.name).toBe(false);
  });
});

describe('kinds of bird (REQ-110)', () => {
  const top = ['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '. . . . . . . . . . . . . . .'];
  const world = (kind: string | undefined, rows = top, o: object = {}) => {
    const w = createWorld(parseLevel(json(rows, { lowestRow: 14, birds: [{ row: 9, col: 7, ...(kind ? { kind } : {}) }], ...o })).level!);
    w.phase = 'flying';
    w.balls.push(makeBall(w, 1e9)); // a queued ball keeps the shot running
    return w;
  };
  const ball = (w: World, x: number, y: number, vx: number, vy: number) => w.balls.push({ ...makeBall(w, 1), state: 'flying', x, y, vx, vy });
  it('a hawk leaves its lane to catch a ball that a plain bird never gets near', () => {
    const caught = (kind?: string) => {
      const w = world(kind), d = w.birds![0];
      ball(w, d.x - 120, d.y + 80, 30, -1499); // behind it, going straight up and back down
      let n = 0;
      run(w, 240, (ev) => { n += ev.filter((e) => e.type === 'birdCatch').length; });
      return n;
    };
    expect(caught()).toBe(0);
    expect(caught('hawk')).toBeGreaterThan(0);
  });
  it('birds pass a ball on at most four times before it hits a block', () => {
    // Two hawks and one ball with no block in reach: caught once, passed on four times, then left alone.
    const play = (reset: boolean) => {
      const w = world(undefined, ['# # #', '# 9 #', '# # #'], { birds: [{ row: 9, col: 5, kind: 'hawk' }, { row: 9, col: 9, kind: 'hawk', dir: 'left' }] });
      ball(w, w.birds![0].x + 60, w.birds![0].y, 0, 1);
      const b = w.balls[w.balls.length - 1];
      b.caught = 0;
      let n = 0;
      run(w, 240 * 20, (ev) => {
        n += ev.filter((e) => e.type === 'birdCatch').length;
        for (const o of w.balls) { o.idle = 0; if (o === b && o.state === 'flying' && o.y > 1000) { o.y = 500; o.vy = -Math.abs(o.vy); } } // keep it in the air
        if (reset) delete b.caught; // as a block hit does
      });
      return n;
    };
    expect(play(false)).toBe(1 + MAX_PASSES);
    expect(play(true)).toBeGreaterThan(1 + MAX_PASSES);
  });
  it('a block hit lets birds catch a ball again', () => {
    const w = world(undefined, ['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9']);
    ball(w, cellX(3) + CELL / 2, cellY(14) + CELL + 40, 0, -1500);
    const b = w.balls[w.balls.length - 1];
    b.caught = 1 + MAX_PASSES;
    run(w, 60);
    expect(b.caught).toBeUndefined();
  });
  it('a crow throws in any direction, without a strike or homing', () => {
    const up: boolean[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const w = world('crow', top, { seed }), d = w.birds![0];
      ball(w, d.x, d.y, 0, -1500);
      let done = false;
      run(w, 240 * 2, (ev) => {
        if (done || !ev.some((e) => e.type === 'birdRelease')) return;
        done = true;
        const b = w.balls.find((o) => o.thrown)!;
        expect(b.talon ?? false).toBe(false);
        expect(b.homing ?? 0).toBe(0);
        up.push(b.vy < 0);
      });
    }
    expect(up.length).toBe(12);
    expect(new Set(up).size).toBe(2); // some up, some down
  });
  it('a dove moves away from a ball that comes near, and catches one a shot at most', () => {
    const w = world('dove'), d = w.birds![0];
    let n = 0;
    for (let i = 0; i < 5; i++) {
      ball(w, d.x, d.y, 0, -1500);
      run(w, 240 * 2, (ev) => { n += ev.filter((e) => e.type === 'birdCatch').length; });
    }
    expect(n).toBe(1);
    const gap = (kind?: string) => {
      const v = world(kind), b = v.birds![0];
      b.dir = 1;
      for (let i = 0; i < 60; i++) { v.balls = v.balls.filter((o) => o.state === 'queued'); ball(v, b.x + 60, b.y + 10, 0, 1500); step(v); }
      return b.x;
    };
    expect(gap('dove')).toBeLessThan(gap());
  });
  it('a shrike hurts spiders, and never catches a ball', () => {
    const w = world('shrike', top, { lowestRow: 10 }), d = w.birds![0], lane = 12;
    w.spiders.push({ id: 9999, type: 'small', col: 3, x: X(3), y: cellY(lane) + CELL - 15, state: 'crawling', webHp: 4, capture: 1, webId: null, lane, dir: 1, hp: 1, curl: 0 });
    let fell = 0, caught = 0, paid = 0;
    ball(w, d.x, d.y, 0, -1500);
    run(w, 240 * 3, (ev) => { for (const e of ev) { if (e.type === 'spiderFall') { fell++; if (e.pays) paid++; } if (e.type === 'birdCatch') caught++; } });
    expect(fell).toBe(1);
    expect(paid).toBe(0); // only a ball's knockdown pays (REQ-116)
    expect(caught).toBe(0);
  });
  it('every shot waits for the peck of a magpie whose switch the rows have carried far below its lane, unless the player recalls', () => {
    const play = (called: boolean): { on: boolean; phase: string } => {
      const w = createWorld(parseLevel(json(['9 9 9', ...Array<string>(9).fill('.'), '. . . . . . . . . . # S1 # . .', '. D@1 . . . . . . . . # # # . .'], { lowestRow: 2, birds: [{ row: 12, col: 0, kind: 'magpie' }] })).level!);
      fire(w, UP);
      w.balls = []; // every ball is home before the magpie has even set out
      run(w, 120);
      expect(w.phase).toBe('flying');
      if (called) { w.canRecall = true; recall(w); }
      run(w, 240 * 20);
      return { on: !!w.channels?.['1'], phase: w.phase };
    };
    expect(play(false)).toEqual({ on: true, phase: 'aiming' });
    expect(play(true)).toEqual({ on: false, phase: 'aiming' });
  });
  it('a magpie pecks one switch a shot, even behind steel, and the door it opens stays open', () => {
    const w = world('magpie', ['9 9 9 . . . . . . . . . . . .', '. D@1 . . . . . . . . . . . . .', '. . . # S1 # . . . # S1 # . . .'], { lowestRow: 12 });
    let hits = 0;
    run(w, 240 * 6, (ev) => { hits += ev.filter((e) => e.type === 'switch').length; });
    expect(hits).toBe(1);
    expect(w.channels?.['1']).toBe(true);
    const f = world('magpie', ['9 9 9', '. . . # F #'], { back: ['9', '.'].map(full) });
    run(f, 240 * 5);
    expect(f.flipped ?? false).toBe(false); // never the switch that turns the boards
  });
  it('they play the same from a copy of the world, and an unknown kind is an error (REQ-036)', () => {
    for (const kind of ['hawk', 'crow', 'dove', 'shrike', 'magpie']) {
      const w = world(kind, ['9 9 9 9 9 9 9 D@1 9', '. . . . S1']);
      for (let i = 0; i < 4; i++) ball(w, X(2 + 3 * i), cellY(6), 400 + 90 * i, -1400);
      run(w, 100);
      const c = cloneWorld(w);
      run(w, 600); run(c, 600);
      expect(hashWorld(c), kind).toBe(hashWorld(w));
    }
    expect(parseLevel(json(['9'], { birds: [{ row: 12, col: 3, kind: 'dodo' }] })).errors[0].path).toBe('birds[0]');
  });
  it('come in with chapter 14, all five of them', () => {
    const kinds = (from: number, to: number) => [...new Set(CAMPAIGN_LEVELS.slice(from, to).flatMap((L) => (L.birds ?? []).flatMap((b) => (b.kind ? [b.kind as string] : []))))].sort();
    expect(kinds(0, 130)).toEqual([]);
    expect(kinds(130, 140)).toEqual(['crow', 'dove', 'hawk', 'magpie', 'shrike']);
  });
});

describe('cages, torn webs, and levels that start in trouble (REQ-111..REQ-113)', () => {
  const lvlOf = (rows: string[], o: object = {}) => parseLevel(json(rows, o));
  const make = (rows: string[], o: object = {}) => createWorld(lvlOf(rows, o).level!);
  const hold = (w: World) => { w.phase = 'flying'; w.balls.push(makeBall(w, 1e9)); return w; };
  const board = ['9 9 9 9 9', '. . . K@1', '. . . . . . . . S1'];
  const bird = (kind?: string) => ({ row: 9, col: 3, caged: true, ...(kind ? { kind } : {}) });

  it('a caged bird stays put and catches nothing until its switch is hit; then it flies, and stays out when the cage shuts again', () => {
    const w = hold(make(board, { birds: [bird()] })), d = w.birds![0], at = [d.x, d.y];
    w.balls.push({ ...makeBall(w, 1), state: 'flying', x: d.x, y: d.y + CELL, vx: 0, vy: -1500 }); // bounces off the bars
    let caught = 0, out = 0;
    run(w, 480, (ev) => { caught += ev.filter((e) => e.type === 'birdCatch').length; });
    expect([d.x, d.y]).toEqual(at);
    expect(caught).toBe(0);
    toggleChannel(w, '1', []);
    run(w, 60, (ev) => { out += ev.filter((e) => e.type === 'uncage').length; });
    expect(out).toBe(1);
    expect([d.x, d.y]).not.toEqual(at);
    toggleChannel(w, '1', []);
    const cage = w.grid[9][3];
    expect(cage?.t === 'door' && cage.open).toBe(false);
    run(w, 240, (ev) => { out += ev.filter((e) => e.type === 'uncage').length; });
    expect(out).toBe(1);
    expect(d.cage).toBeUndefined();
    expect([d.x, d.y]).not.toEqual(at);
  });
  it('a caged bird rides down with its cage, and is free once the cage leaves the board', () => {
    const w = make(['9 9 9 9 9', '. . . . . .', '. . . . . .', '. . . K@1 . . . . S1'], { lowestRow: 2, birds: [{ row: 2, col: 3, caged: true }] }), d = w.birds![0], y = d.y;
    const shot = () => { fire(w, UP); run(w, 240 * 20); };
    shot();
    expect(d.cage).toBeDefined();
    expect(d.y).toBe(y + CELL);
    shot();
    expect(w.phase).toBe('aiming');
    expect(d.cage).toBeUndefined();
  });
  it('a shot waits for a bird let out during it, and no longer once the player recalls', () => {
    const rows = ['9 9 9 9 9', '# # # K@1', '# S2 # . . . . . S1', '# # # . . . . . D@2'];
    const play = (called: boolean) => {
      const w = make(rows, { birds: [{ row: 10, col: 3, kind: 'magpie', caged: true }] });
      fire(w, UP);
      peckSwitch(w, 9, 8, []); // as if the ball had hit S1
      w.balls = []; // every ball is home
      run(w, 120);
      expect(w.phase).toBe('flying');
      if (called) { w.canRecall = true; recall(w); }
      run(w, 240 * 30);
      expect(w.phase).toBe('aiming');
      return !!w.channels?.['2'];
    };
    expect(play(false)).toBe(true);
    expect(play(true)).toBe(false);
  });
  it('a shrike tears a web apart, and its balls come free', () => {
    const w = hold(make(['9 9 9 9 9', '9 9 9 . 9'], { volley: 5, lowestRow: 12, webs: [{ row: 12, col: 3, balls: 4 }], birds: [{ row: 8, col: 7, kind: 'shrike' }] }));
    expect(w.captured).toBe(4);
    let tears = 0, fell = 0, freed = 0;
    run(w, 240 * 5, (ev) => { for (const e of ev) { if (e.type === 'webTear') tears++; if (e.type === 'spiderFall') fell++; if (e.type === 'release') freed += e.n; } });
    expect([tears, fell, freed]).toEqual([2, 1, 4]); // 8 HP, 4 a peck
    expect(w.captured).toBe(0);
    expect(w.webs.length).toBe(0);
  });
  it('a heavy ball tears through a web instead of being caught (REQ-122)', () => {
    const play = (heavy: boolean) => {
      const w = make(['# # # # #', '9 9 9 . 9'], { volley: 1, lowestRow: 12, webs: [{ row: 12, col: 3 }] });
      w.launcherX = X(3);
      fire(w, UP);
      while (w.balls[0].state !== 'flying') step(w);
      if (heavy) { w.balls[0].mutation = 'heavy'; w.balls[0].pierce = 3; }
      let tears = 0, caught = 0;
      run(w, 240 * 2, (ev) => { for (const e of ev) { if (e.type === 'webTear') tears++; if (e.type === 'capture') caught++; } });
      return { tears, caught, hp: w.webs[0]?.hp };
    };
    expect(play(false)).toEqual({ tears: 0, caught: 1, hp: 7 });
    // Up through the web, off the steel just above, and back out: one pass, one tear of 4.
    expect(play(true)).toEqual({ tears: 1, caught: 0, hp: 4 });
  });
  it('shrikes go for different spiders while there are enough', () => {
    const w = hold(make(['9 9 9 9 9 9 9 9 9 9', '9 9 9 . 9 . 9 9 9 9'], { volley: 5, lowestRow: 12, webs: [{ row: 12, col: 3 }, { row: 12, col: 5 }], birds: [{ row: 8, col: 3, kind: 'shrike' }, { row: 7, col: 3, kind: 'shrike' }] }));
    run(w, 10);
    expect(new Set(w.birds!.map((d) => d.mark)).size).toBe(2);
  });
  it('a level can start with webs that hold balls, but never all of them', () => {
    const webs = [{ row: 8, col: 3, balls: 4 }, { row: 8, col: 5, type: 'small', balls: 2 }];
    const w = make(['9 9 9 9 9', '9 9 9 . 9'], { volley: 7, webs });
    fire(w, UP);
    expect(w.balls.length).toBe(1);
    const bad = (o: object, rows = ['9 9 9 9 9', '9 9 9 . 9']) => lvlOf(rows, o).errors[0]?.path;
    expect(bad({ volley: 6, webs })).toBe('webs');
    expect(bad({ volley: 9, webs: [{ row: 8, col: 3, balls: 5 }] })).toBe('webs[0]');
    expect(bad({ volley: 9, webs: [{ row: 8, col: 2 }] })).toBe('webs[0]');
    expect(bad({ birds: [{ row: 8, col: 3, caged: true }] })).toBe('birds[0]');
    expect(parseToken('K@1')).toEqual({ t: 'door', ch: '1', open: false, cage: true });
    expect(parseToken('K')).toBeNull();
  });
  it('Jailbreak tells its story in order, in one shot, and plays the same from a copy (REQ-036)', () => {
    const w = VIEWER.find((v) => v.id === 'jailbreak')!.stage().world, log: string[] = [];
    expect(w.balls.length).toBe(1);
    const c = cloneWorld(w);
    run(w, 240 * 16, (ev) => { for (const e of ev) if (['switch', 'uncage', 'webTear', 'release'].includes(e.type) && log[log.length - 1] !== e.type) log.push(e.type); });
    expect(log.slice(0, 6)).toEqual(['switch', 'uncage', 'switch', 'uncage', 'webTear', 'release']);
    expect(w.captured).toBe(0);
    expect(w.shot).toBe(2);
    run(c, 240 * 16);
    expect(hashWorld(c)).toBe(hashWorld(w));
  });
  it('no campaign level starts with webs before chapter 11, or has a cage before chapter 14', () => {
    CAMPAIGN_LEVELS.forEach((L, i) => expect((i < 100 && !!L.webs) || (i < 130 && (L.birds ?? []).some((b) => b.caged)), L.name).toBe(false));
  });
});

describe('channels (REQ-104)', () => {
  // A channel at row 10, column 3, with a block far off so the shot goes on.
  const board = (tok: string, extra: string[] = []) => {
    const w = createWorld(lvl(['. . . . . . . . . . . . . . 9', '.', `. . . ${tok}`, ...extra], { volley: 1, lowestRow: 12 - 2 - extra.length }));
    fire(w, UP);
    step(w);
    w.balls = [makeBall(w, 1e9)]; // a queued ball keeps the shot running
    return w;
  };
  const cx = X(3), cy = cellY(10) + CELL / 2;
  /** Sends a ball from (x, y) along (vx, vy) and returns it as it leaves the channel, with the events seen. */
  function through(tok: string, x: number, y: number, vx: number, vy: number) {
    const w = board(tok);
    const b = { ...makeBall(w, 0), state: 'flying' as const, x, y, vx: vx * 1500, vy: vy * 1500 };
    w.balls.push(b);
    let at: { x: number; y: number; vx: number; vy: number } | null = null, n = 0;
    run(w, 240 * 0.6, (ev) => { for (const e of ev) if (e.type === 'channel') { n++; at ??= { x: b.x, y: b.y, vx: b.vx, vy: b.vy }; } });
    return { at: at!, n };
  }
  it('parses the eight directions, and a switch wire', () => {
    expect(['Cn', 'Cne', 'Ce', 'Cse', 'Cs', 'Csw', 'Cw', 'Cnw'].map((t) => (parseToken(t) as { dir: number }).dir)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(parseToken('Cne@2')).toEqual({ t: 'channel', dir: 1, ch: '2' });
    expect(parseToken('Cx')).toBeNull();
  });
  it('a splitter channel sends balls its two ways by turns (REQ-135)', () => {
    expect(parseToken('Cn/e')).toEqual({ t: 'channel', dir: 0, alt: 2 });
    expect(parseToken('Cn/n')).toBeNull();
    const w = board('Cn/e');
    const balls = [0, 1, 2, 3].map((i) => ({ ...makeBall(w, 0), state: 'flying' as const, x: cx, y: cy + CELL * (1 + 1.4 * i), vx: 0, vy: -1500 }));
    w.balls.push(...balls);
    const out = new Map<number, string>();
    run(w, 240 * 0.8, () => { for (const b of balls) if (!out.has(b.id) && Math.hypot(b.x - cx, b.y - cy) > CELL * 0.8 && b.y < cy + CELL * 0.4) out.set(b.id, b.vx > 0 && Math.abs(b.vy) < Math.abs(b.vx) ? 'right' : b.vy < 0 ? 'up' : '?'); });
    expect(balls.map((b) => out.get(b.id))).toEqual(['up', 'right', 'up', 'right']);
  });
  it('balls coming in three different ways all leave an up-right channel the same way, on its center line, once each', () => {
    const runs = [through('Cne', cx - CELL, cy + 6, 1, -0.2), through('Cne', cx + 10, cy + CELL, -0.2, -1), through('Cne', cx + CELL, cy - 9, -1, 0.15)];
    for (const { at, n } of runs) {
      expect(n).toBe(1);
      expect(at.vx).toBeCloseTo(runs[0].at.vx, 6);
      expect(at.vy).toBeCloseTo(runs[0].at.vy, 6);
      expect(at.vx).toBeGreaterThan(0);
      expect(at.vy).toBeLessThan(0);
      // On the line through the center: no offset across the direction (1, −1)/√2.
      expect(Math.abs((at.x - cx) + (at.y - cy)) / Math.SQRT2).toBeLessThan(1e-6);
    }
  });
  it('a right channel sends balls right and up, 5° off level', () => {
    const { at } = through('Ce', cx - 10, cy + CELL, 0.3, -1);
    expect(at.vx).toBeGreaterThan(0);
    expect((Math.atan2(-at.vy, at.vx) * 180) / Math.PI).toBeCloseTo(5, 3);
  });
  it('a switch turns a wired channel 45° clockwise', () => {
    const w = board('Ce@1', ['. . . . . . . S1']);
    const ch = w.grid.flat().find((c) => c?.t === 'channel') as { dir: number };
    toggleChannel(w, '1', []);
    expect(ch.dir).toBe(3);
    toggleChannel(w, '1', []);
    expect(ch.dir).toBe(4);
  });
});

describe('light sources (REQ-100, REQ-101)', () => {
  it('a firefly jar is a block that says so when it breaks', () => {
    expect(parseToken('j3')).toMatchObject({ t: 'block', kind: 'jar', hp: 3 });
    const w = createWorld(lvl(['. . . j1 . . .'], { volley: 1, lowestRow: 10 }));
    w.launcherX = X(3);
    fire(w, UP);
    const ev: GameEvent[] = [];
    run(w, 240 * 3, (e) => ev.push(...e));
    expect(ev.some((e) => e.type === 'jar')).toBe(true);
  });
  it('a ball that touches a moon block carries moonlight until it comes home (REQ-106)', () => {
    expect(parseToken('o3')).toMatchObject({ t: 'block', kind: 'moon', hp: 3 });
    const row = (s: string) => [...s.split(' '), ...Array(15).fill('.')].slice(0, 15).join(' ');
    const level = (tok: string) => parseLevel({ id: 'x', name: 'x', seed: 1, volley: 1, stars: { three: 1, two: 2 }, lowestRow: 9,
      rows: [Array(15).fill('99').join(' '), row('.'), row('.'), row('.'), row(`. . . . . . . ${tok}`)] }).level!;
    const shoot = (tok: string) => {
      const w = createWorld(level(tok)), ev: GameEvent[] = [];
      // It strikes the block's right side and flies on up to the row of 99s.
      w.balls.push({ ...makeBall(w, 1), x: X(8), y: cellY(9) + 50, vx: -750, vy: -1299 });
      w.phase = 'flying';
      run(w, 240 * 10, (e) => { ev.push(...e); });
      return { w, ev };
    };
    const { w, ev } = shoot('o9');
    expect(ev.filter((e) => e.type === 'moon')).toHaveLength(1); // once per ball
    const lit = new Set(ev.flatMap((e) => (e.type === 'moonlit' ? [e.id] : [])));
    expect(lit.size).toBeGreaterThan(1); // the moon block and what the ball hit after it
    expect(w.balls.some((b) => b.moon)).toBe(false); // the next volley is plain
    const plain = shoot('9');
    expect(plain.ev.some((e) => e.type === 'moon' || e.type === 'moonlit')).toBe(false);
    // Light only: the shot is the same with an ordinary block.
    expect(ev.filter((e) => e.type === 'hit').length).toBe(plain.ev.filter((e) => e.type === 'hit').length);
  });
  it('a light bulb is steel on a switch channel, and one board of two can be dark (REQ-105)', () => {
    expect(parseToken('B@2')).toMatchObject({ t: 'block', kind: 'steel', lamp: '2', bulb: true });
    const row = (s: string) => [...s.split(' '), ...Array(15).fill('.')].slice(0, 15).join(' ');
    const json = { id: 'x', name: 'x', seed: 1, volley: 1, stars: { three: 1, two: 2 }, lowestRow: 9, rows: [row('5 S1')], back: [row('. . B@1')] };
    expect(parseLevel({ ...json, midnight: 'B' }).level!.midnight).toBe('B');
    expect(parseLevel({ ...json, midnight: 'C' }).errors[0].path).toBe('midnight');
    expect(parseLevel({ ...json, rows: [row('5 S1 B@1')], back: undefined, midnight: 'B' }).errors.map((e) => e.path)).toContain('midnight');
    const w = createWorld(parseLevel({ ...json, midnight: 'B' }).level!);
    expect(w.back!.grid[9][2]).toMatchObject({ kind: 'steel', lamp: '1', bulb: true });
  });
  it('a spotlight is steel on a switch channel, and counts as a target of that switch', () => {
    expect(parseToken('L@2')).toMatchObject({ t: 'block', kind: 'steel', lamp: '2' });
    const ok = parseLevel(json(['# # # L@1 # # #', '.', '. . S1 . . . .', '9 9 9 9 9 9 9'], { lowestRow: 8 }));
    expect(ok.errors).toEqual([]);
    expect(ok.level!.rows[0][3]).toMatchObject({ lamp: '1' });
  });
});

describe('Moonlight madness (REQ-102)', () => {
  it('needs a Midnight level, alone or paired', () => {
    expect(parseLevel(json(['9'], { madness: 'moonlight' })).errors.map((e) => e.message).join()).toMatch(/midnight/);
    expect(parseLevel(json(['9'], { madness: 'moonlight', midnight: true })).errors).toEqual([]);
    expect(parseLevel(json(['9'], { madness: ['magma', 'moonlight'], midnight: true })).errors).toEqual([]);
  });
  it('marks the volley and changes nothing else in the game', () => {
    const mk = () => createWorld(lvl(['5 5 5 5 5 5 5', '5 5 5 5 5 5 5'], { volley: 4, lowestRow: 8, midnight: true, madness: ['magma', 'moonlight'] }));
    const a = mk(), b = mk();
    a.meters[0].ready = true; a.meters[1].ready = true;
    b.meters[0].ready = true;
    fire(a, UP); fire(b, UP);
    expect(a.madness).toEqual(['magma', 'moonlight']);
    expect(a.balls[0].mad).toContain('moonlight');
    run(a, 240 * 6, () => {}); run(b, 240 * 6, () => {});
    expect(a.grid.map((r) => r.map((c) => (c?.t === 'block' ? c.hp : 0)))).toEqual(b.grid.map((r) => r.map((c) => (c?.t === 'block' ? c.hp : 0))));
  });
});

describe('fuse lines (REQ-124)', () => {
  const make = (rows: string[], o: object = {}) => createWorld(parseLevel(json(rows, { lowestRow: 10, ...o })).level!);
  const hold = (w: World) => { w.phase = 'flying'; w.balls.push(makeBall(w, 1e9)); return w; };
  const cells = (w: World, t: string) => { const o: [number, number][] = []; w.grid.forEach((row, r) => row.forEach((x, c) => { if (x?.t === t) o.push([r, c]); })); return o; };
  it('parses as a cord laid in steel', () => {
    expect(parseToken('~')).toEqual({ t: 'fuseLine' });
    expect(make(['9 9', '~ ~']).fuses).toBe(true);
    expect(make(['9 9', '. .']).fuses).toBeUndefined();
  });
  it('a spark creeps along the line at 4 cells a second, lighting the blocks beside it', () => {
    const w = hold(make(['5 5 5 5 5', '~ ~ ~ ~ ~']));
    const [r, c] = cells(w, 'fuseLine')[0];
    new Rules(w, []).lightFuse(r, c);
    const lit = () => cells(w, 'fuseLine').filter(([a, b]) => (w.grid[a][b] as { lit?: number }).lit !== undefined).map(([, b]) => b);
    expect(lit()).toEqual([0]);
    run(w, SPARK_STEPS);
    expect(lit()).toEqual([1]);
    expect(cells(w, 'fuseLine')).toHaveLength(4);
    run(w, 3 * SPARK_STEPS);
    expect(lit()).toEqual([4]);
    run(w, SPARK_STEPS);
    expect(cells(w, 'fuseLine')).toHaveLength(0);
    // Each block above the line was set burning as the spark passed it.
    const burning = w.grid[r + 1].slice(0, 5).map((x) => (x?.t === 'block' ? x.burn > 0 : null));
    expect(burning).toEqual([true, true, true, true, true]);
  });
  it('a fire ball hitting it lights it; a plain ball just bounces off', () => {
    const play = (fireBall: boolean) => {
      const w = make(['# # # # #', '. . . 9 .', '. . . ~ .'], { volley: 1 });
      w.launcherX = X(3);
      fire(w, UP);
      while (w.balls[0].state !== 'flying') step(w);
      if (fireBall) w.balls[0].mutation = 'fire';
      let lit = 0;
      run(w, 120, (ev) => { lit += ev.filter((e) => e.type === 'fuseLit').length; });
      return lit;
    };
    expect(play(false)).toBe(0);
    expect(play(true)).toBe(1);
  });
  it('a steel fire block makes fire balls and never breaks (REQ-126)', () => {
    expect(parseToken('#f')).toEqual({ t: 'block', kind: 'fire', hp: 1, hidesSpinner: false, steel: true });
    const w = make(['9', '.', '#f'], { volley: 3 });
    w.launcherX = X(0);
    fire(w, UP);
    let fireBalls = 0;
    run(w, 240 * 5, () => { for (const b of w.balls) if (b.mutation === 'fire') fireBalls = Math.max(fireBalls, 1); });
    expect(fireBalls).toBe(1);
    const cell = cells(w, 'block').find(([r, c]) => (w.grid[r][c] as { steel?: boolean }).steel)!;
    expect(cell).toBeDefined();
    expect((w.grid[cell[0]][cell[1]] as { hp: number }).hp).toBe(1);
  });
  it('steel ice, heavy, and flare blocks give their effect on every hit and never break (REQ-133)', () => {
    expect(parseToken('#i')).toEqual({ t: 'block', kind: 'ice', hp: 1, hidesSpinner: false, steel: true });
    expect(parseToken('#w')).toEqual({ t: 'block', kind: 'heavy', hp: 1, hidesSpinner: false, steel: true });
    expect(parseToken('#l')).toEqual({ t: 'block', kind: 'flare', hp: 1, hidesSpinner: false, steel: true });
    const play = (tok: string) => {
      const w = make(['9', '.', tok], { volley: 3 });
      w.launcherX = X(0);
      fire(w, UP);
      const muts = new Set<string>();
      let flares = 0, lanterns = 0, frozen = 0;
      run(w, 240 * 5, (ev) => {
        flares += ev.filter((e) => e.type === 'flare').length;
        for (const b of w.balls) { if (b.mutation) muts.add(b.mutation); if (b.lantern) lanterns = 1; }
        for (const [r, c] of cells(w, 'block')) if ((w.grid[r][c] as { frozen: number }).frozen > 0) frozen = 1;
      });
      const steel = cells(w, 'block').filter(([r, c]) => (w.grid[r][c] as { steel?: boolean }).steel);
      return { muts: [...muts], flares, lanterns, frozen, steel: steel.length };
    };
    const ice = play('#i');
    expect(ice).toMatchObject({ muts: ['ice'], steel: 1 });
    expect(play('#w')).toMatchObject({ muts: ['heavy'], steel: 1 });
    const flare = play('#l');
    expect(flare.steel).toBe(1);
    expect(flare.flares).toBeGreaterThanOrEqual(3); // one per ball of the volley, at least
    expect(flare.lanterns).toBe(1);
  });
  it('a burning block lights the line beside it', () => {
    const w = hold(make(['5 . .', '~ ~ ~']));
    const [r, c] = cells(w, 'fuseLine')[0];
    new Rules(w, []).ignite(r + 1, c);
    let lit = 0;
    run(w, 2, (ev) => { lit += ev.filter((e) => e.type === 'fuseLit').length; });
    expect(lit).toBe(1);
  });
  it('a line still burning when the shot ends burns through at once, and its blocks take their burn', () => {
    const w = make(['3 3 3 3 3 3', '~ ~ ~ ~ ~ ~', '9'], { volley: 1 });
    w.launcherX = X(10);
    fire(w, UP);
    const [r, c] = cells(w, 'fuseLine')[0];
    new Rules(w, []).lightFuse(r, c);
    run(w, 240 * 30);
    expect(w.phase).toBe('aiming');
    expect(cells(w, 'fuseLine')).toHaveLength(0);
    expect(w.grid[r + 1].slice(0, 6).every((x) => x === null)).toBe(true);
  });
});

describe('a flare\'s light through a portal (REQ-128)', () => {
  it('a ball that touched a flare block lights the far end of the next portal it passes, once', () => {
    // A flare block over column 7; portal pair a in column 7 below it and at column 1; the ball goes up column 7, hits the flare, and comes down through the portal.
    const w = createWorld(lvl(['. . . . . . . l9', '.', '. . . . . . . .', '. Pa . . . . . Pa', '.', '.'], { lowestRow: 6 }));
    const b = makeBall(w, 0);
    Object.assign(b, { state: 'flying', x: X(7), y: cellY(9) + CELL / 2, vx: 0, vy: -BALL_SPEED });
    w.phase = 'flying';
    w.balls = [b];
    const ev: GameEvent[] = [];
    for (let i = 0; i < 400; i++) ev.push(...step(w));
    const hits = ev.filter((e) => e.type === 'flare').length;
    const lit = ev.filter((e) => e.type === 'portalFlare');
    expect(hits).toBeGreaterThan(0);
    expect(lit.length).toBe(1);
    expect(lit[0]).toMatchObject({ r: 8 });
  });
  it('a ball that never touched a flare lights nothing', () => {
    const w = createWorld(lvl(['. . . . . . . 9', '.', '. . . . . . . .', '. Pa . . . . . Pa', '.', '.'], { lowestRow: 6 }));
    const b = makeBall(w, 0);
    Object.assign(b, { state: 'flying', x: X(7), y: cellY(9) + CELL / 2, vx: 0, vy: -BALL_SPEED });
    w.phase = 'flying';
    w.balls = [b];
    const ev: GameEvent[] = [];
    for (let i = 0; i < 400; i++) ev.push(...step(w));
    expect(ev.some((e) => e.type === 'portalFlare')).toBe(false);
  });
});
