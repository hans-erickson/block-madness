// Steel heat and steel blast (REQ-055, REQ-016, DES-023).
import { describe, expect, it } from 'vitest';
import { hashWorld } from '../../src/sim/hash';
import { Rules, gameHandler, steelHeat } from '../../src/sim/rules';
import { step } from '../../src/sim/sim';
import { CELL, STEEL_BLAST, STEEL_HEAT_FROM, cellY, type GameEvent, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { X, lvl } from './helpers';

/** Steel at (10, 1) and (6, 1); one ball between them moving straight up loops forever. */
function steelLoop(): World {
  const w = createWorld(lvl(['. # . . . . . . . . 6', '.', '.', '.', '. #'], { lowestRow: 6, volley: 2 }));
  w.phase = 'flying';
  w.balls.push({ ...makeBall(w, 0), state: 'flying', x: X(1), y: cellY(8) + CELL / 2, vx: 0, vy: -1500 });
  return w;
}

function run(w: World, until: (ev: GameEvent[]) => boolean, max = 240 * 10): GameEvent[] {
  const ev: GameEvent[] = [];
  for (let i = 0; i < max && !until(ev); i++) ev.push(...step(w));
  return ev;
}

const steelHits = (w: World, ev: GameEvent[]) => {
  const ids = new Set<number>();
  for (const row of w.grid) for (const c of row) if (c && c.t === 'block' && c.kind === 'steel') ids.add(c.id);
  return ev.filter((e) => e.type === 'hit' && ids.has(e.id)).length;
};

describe('steel loop (REQ-055)', () => {
  it('looks and sounds normal for the first 7 hits', () => {
    const w = steelLoop();
    const ev = run(w, (e) => steelHits(w, e) >= STEEL_HEAT_FROM - 1);
    expect(ev.some((e) => e.type === 'steelHeat')).toBe(false);
    expect(steelHeat(w).size).toBe(0);
    expect(w.balls[0].boost).toBe(1);
  });
  it('heats from the 8th hit, hotter and faster with each, then blasts on the 24th', () => {
    const w = steelLoop();
    const ball = w.balls[0];
    const boosts: number[] = [];
    const ev: GameEvent[] = [];
    for (let i = 0; i < 240 * 10 && !ev.some((e) => e.type === 'steelBlast'); i++) {
      const e = step(w);
      if (e.some((x) => x.type === 'steelHeat')) boosts.push(ball.boost);
      ev.push(...e);
    }
    const heat = ev.filter((e) => e.type === 'steelHeat') as Extract<GameEvent, { type: 'steelHeat' }>[];
    expect(heat.map((h) => h.level)).toEqual(Array.from({ length: STEEL_BLAST - STEEL_HEAT_FROM }, (_, i) => i + 1));
    for (let i = 1; i < boosts.length; i++) expect(boosts[i]).toBeGreaterThan(boosts[i - 1]);
    const blast = ev.find((e) => e.type === 'steelBlast') as Extract<GameEvent, { type: 'steelBlast' }>;
    expect(blast).toBeDefined();
    expect(blast.n).toBe(16); // 8 × the starting volley of 2
    expect(w.grid[blast.r][blast.c]).toBeNull();
    expect(w.balls.filter((b) => b.extra).length).toBe(16);
    expect(ball.steel).toBe(0);
    expect(ball.boost).toBe(1);
  });
  it('both steel blocks of the loop glow while it heats', () => {
    const w = steelLoop();
    run(w, (e) => e.filter((x) => x.type === 'steelHeat').length >= 3);
    expect([...steelHeat(w).values()]).toEqual([3, 3]);
  });
  it('touching any other block resets the run', () => {
    const w = steelLoop();
    const ev: GameEvent[] = [];
    const h = gameHandler(w, new Rules(w, ev), ev, []);
    const ball = w.balls[0];
    Object.assign(ball, { steel: 15, steelIds: [1, 2], boost: 1.16 });
    const cell = w.grid[10][10]!;
    h.solid('block', { id: cell.id, nx: 0, ny: 1, depth: 1, r: 10, c: 10, cell, wall: null, spider: null }, ball, true);
    expect(ball.steel).toBe(0);
    expect(ball.steelIds).toEqual([]);
    expect(ball.boost).toBe(1);
  });
  it('is deterministic', () => {
    const a = steelLoop(), b = steelLoop();
    run(a, (e) => e.some((x) => x.type === 'steelBlast'));
    run(b, (e) => e.some((x) => x.type === 'steelBlast'));
    for (let i = 0; i < 400; i++) { step(a); step(b); }
    expect(hashWorld(a)).toBe(hashWorld(b));
  });
});
