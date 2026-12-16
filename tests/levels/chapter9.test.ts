// Chapter 9, Midnight (REQ-072, DES-039): each level's darkness, flares, birds, and madness do what its idea says.
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS, CAMPAIGN_SOLUTIONS } from '../../src/levels/campaign';
import { playShot } from '../../src/sim/replay';
import { toggleChannel } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, MADNESS_ORDER, cellX, cellY, type Ball, type GameEvent, type Level, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { UP } from '../sim/helpers';

const level = (id: string): Level => CAMPAIGN_LEVELS.find((l) => l.id === id)!;
const row = (b: { y: number }) => (cellY(0) - b.y) / CELL + 1; // 18.x inside row 18

/** A shot in flight with its own balls parked; `put` adds balls where a test wants them. */
function flying(id: string): World { const w = createWorld(level(id)); fire(w, UP); step(w); w.balls = [makeBall(w, 1e9)]; return w; }
function put(w: World, col: number, r: number, vx: number, vy: number, more: Partial<Ball> = {}): Ball {
  const b: Ball = { ...makeBall(w, 0), state: 'flying', x: cellX(col) + CELL / 2, y: cellY(r) + CELL / 2, vx: vx * BALL_SPEED, vy: vy * BALL_SPEED, ...more };
  w.balls.push(b);
  return b;
}
function pass(w: World, seconds: number): GameEvent[] { const all: GameEvent[] = []; for (let i = 0; i < seconds * 240; i++) all.push(...step(w)); return all; }
const open = (w: World, r: number, c: number) => { const d = w.grid[r][c]; return d?.t === 'door' && d.open; };

describe('chapter 9 mechanisms (REQ-072, DES-039)', () => {
  it('light and dark levels alternate, and the dark ones that teach something have a hint', () => {
    const dark = CAMPAIGN_LEVELS.slice(80, 90).map((l) => !!l.midnight);
    expect(dark).toEqual([true, true, false, false, false, false, true, true, true, true]);
    for (const l of CAMPAIGN_LEVELS.slice(80, 90)) if (l.intro) expect(l.hint, l.name).toBeTruthy();
  });
  it('one link sets off the long chain, which fills every meter of the levels that introduce a madness', () => {
    // [level, a link's row and column, where a ball starts and which way it flies]
    for (const [id, r, c, r0, c0, vx, vy] of [['animal-magnetism', 17, 6, 17, 5, 1, 0.02], ['double-trouble', 13, 1, 10, 1, 0.02, -1]] as const) {
      const w = flying(id), link = w.grid[r][c] as { hp: number };
      expect(link.hp, 'a break does 3 damage to the rest of the chain').toBeLessThanOrEqual(3);
      for (let i = 0; i < link.hp + 3; i++) put(w, c0, r0, vx, vy);
      pass(w, 1);
      expect(w.meters.map((m) => m.ready), id).toEqual(w.meters.map(() => true));
    }
  });
  it('Myriad Madness: each madness volley is the next of the six kinds', () => {
    const w = createWorld(level('mood-swings')), kinds: string[] = [];
    expect(w.meters).toHaveLength(1);
    for (let i = 0; i < 5; i++) { kinds.push(w.meters[0].type); w.meters[0].ready = true; fire(w, UP); w.balls = []; w.phase = 'aiming'; }
    expect(kinds).toEqual(MADNESS_ORDER.slice(0, 5));
  });
  it('Carrier Pigeons: a bird over a nest throws its ball at the blocks inside', () => {
    const w = flying('carrier-pigeons'), b = put(w, 2, 12, 0, 1);
    w.balls = w.balls.filter((x) => x !== b);
    const bird = w.birds![0];
    Object.assign(bird, { x: cellX(1), dir: 1, ball: b, t: 150 });
    const ev = pass(w, 1.5);
    expect(ev.some((e) => e.type === 'birdRelease')).toBe(true);
    expect(ev.some((e) => e.type === 'hit')).toBe(true);
  });
  it('Animal Magnetism: a Magnet ball in the shaft turns into a side room', () => {
    const w = flying('animal-magnetism');
    for (let r = 16; r < 20; r++) for (let c = 6; c < 9; c++) w.grid[r][c] = null; // the chain is gone
    for (const r of [17, 18]) for (const c of [4, 10]) w.grid[r][c] = null; // and the doorway blocks
    const b = put(w, 5, 15, 0.1, -0.99, { mad: ['magnet'] });
    let deep = 99;
    for (let i = 0; i < 240 && b.state === 'flying'; i++) { step(w); if (row(b) > 17 && row(b) < 19) deep = Math.min(deep, b.x / CELL, 15 - b.x / CELL); }
    expect(deep).toBeLessThan(5);
  });
  it('Double Trouble: with both meters full, one volley is Mega and Mirror', () => {
    const w = createWorld(level('double-trouble'));
    for (const m of w.meters) m.ready = true;
    fire(w, UP);
    expect([...w.madness].sort()).toEqual(['mega', 'mirror']);
  });
  it('Night Shift: the walls move during a shot, and the switch opens the middle vault', () => {
    const w = flying('night-shift'), at = w.walls.map((m) => m.x);
    expect(open(w, 17, 7)).toBe(false);
    put(w, 3, 13, 0, -1); pass(w, 0.5);
    expect(w.walls.every((m, i) => m.x !== at[i])).toBe(true);
    expect(open(w, 17, 7)).toBe(true);
  });
  it('Diamond in the Dark: the shaft opens once all three flares are broken, and its corner leads to the gem', () => {
    const w = createWorld(level('diamond-in-the-dark'));
    const keys = w.grid.flat().filter((x) => x?.t === 'block' && x.key);
    expect(keys).toHaveLength(3);
    expect(keys.every((x) => x?.t === 'block' && x.kind === 'flare')).toBe(true);
    expect(open(w, 16, 3)).toBe(false);
    const f = flying('diamond-in-the-dark');
    toggleChannel(f, '1', []);
    put(f, 3, 14, 0, -1);
    const gem = () => f.grid.flat().find((x) => x?.t === 'block' && x.kind === 'gem') as { hp: number; maxHp: number };
    pass(f, 0.6);
    expect(gem().hp).toBeLessThan(gem().maxHp);
  });
  it('Diamond in the Dark: the gem solution breaks the flares first, then takes the gem', () => {
    const n = String(CAMPAIGN_LEVELS.indexOf(level('diamond-in-the-dark')) + 1).padStart(3, '0'), w = createWorld(level('diamond-in-the-dark')), seen: string[] = [];
    for (const s of CAMPAIGN_SOLUTIONS[n].gemShots!) playShot(w, s, 1, undefined, false, undefined, (ev) => ev.forEach((e) => {
      if (['keyDone', 'gem'].includes(e.type) && !seen.includes(e.type)) seen.push(e.type);
    }));
    expect(seen).toEqual(['keyDone', 'gem']);
  });
  it('Midnight Madness: the timer opens the middle vault for a while', () => {
    const w = flying('midnight-madness');
    put(w, 7, 12, 0, -1); pass(w, 0.3);
    expect(open(w, 15, 7)).toBe(true);
    pass(w, 4.2);
    expect(open(w, 15, 7)).toBe(false);
  });
});
