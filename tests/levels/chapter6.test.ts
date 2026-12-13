// Chapter 6, Spiders (REQ-072, DES-039): each level's webs, keys, gates, and trap doors do what its idea says.
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS, CAMPAIGN_SOLUTIONS } from '../../src/levels/campaign';
import { playShot } from '../../src/sim/replay';
import { toggleChannel } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import { cellY, type GameEvent, type Level, type World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { UP } from '../sim/helpers';

const level = (id: string): Level => CAMPAIGN_LEVELS.find((l) => l.id === id)!;

/** Let time pass: one ball runs from side to side below the board while spiders and walls move. */
function pass(w: World, seconds: number, each: (ev: GameEvent[]) => void = () => {}): void {
  if (w.phase === 'aiming') { fire(w, UP); each(step(w)); w.balls.length = 1; }
  for (let i = 0; i < seconds * 240; i++) {
    const b = w.balls[0];
    b.y = cellY(6); b.vy = 0; b.vx = b.vx < 0 ? -1500 : 1500; b.idle = 0;
    each(step(w));
  }
}
const webs = (w: World) => w.grid.flatMap((row, r) => row.flatMap((x, c) => (x?.t === 'block' && x.kind === 'web' ? [[r, c]] : [])));

describe('chapter 6 mechanisms (REQ-072, DES-039)', () => {
  it('introduces the spiders by size: standard, then small, then large', () => {
    const types = (id: string) => [...new Set(level(id).spiders.map((s) => s.type))];
    expect(types('itsy-bitsy')).toEqual(['standard']);
    expect(types('small-fry')).toEqual(['small']);
    expect(types('eight-ball')).toEqual(['large']);
    for (const L of CAMPAIGN_LEVELS.slice(0, 50)) expect(L.spiders, L.name).toHaveLength(0);
    for (const L of CAMPAIGN_LEVELS.slice(50, 60)) expect(L.spiders.length, L.name).toBeGreaterThan(0);
  });
  it('Itsy Bitsy: an untouched spider webs a gap in the roof on its first shot', () => {
    const w = createWorld(level('itsy-bitsy'));
    pass(w, 8);
    expect(webs(w)).toEqual([[17, 5]]);
  });
  it('Loose Threads: the spider keeps walking until a block breaks under it', () => {
    const w = createWorld(level('loose-threads'));
    pass(w, 20);
    expect(webs(w)).toEqual([]);
    const c = w.spiders[0].col, to = c < 7 ? c + 2 : c - 2;
    w.grid[17][to] = null;
    pass(w, 20);
    expect(webs(w)).toEqual([[17, to]]);
  });
  it('Counterweight: one gate is up and the other down, and the switch trades them', () => {
    const w = createWorld(level('counterweight'));
    const rows = () => w.walls.map((m) => Math.round((cellY(0) - m.y) / 48));
    pass(w, 1);
    expect(rows()).toEqual([15, 12]);
    toggleChannel(w, '1', []);
    pass(w, 4);
    expect(rows()).toEqual([12, 15]);
  });
  it('Inside Job: the first spider webs the shaft over the slot', () => {
    const w = createWorld(level('inside-job'));
    pass(w, 10);
    expect(webs(w).map(([, c]) => c)).toEqual([7]);
  });
  it('Tangled Web: the keys draw the gate off the switch, and the gem solution uses all three steps in order', () => {
    const w = createWorld(level('tangled-web'));
    pass(w, 2);
    expect(Math.round((cellY(0) - w.walls[0].y) / 48)).toBe(12);
    toggleChannel(w, '1', []);
    pass(w, 8);
    expect(w.walls.length === 0 || w.walls[0].y > cellY(8)).toBe(true);
    const seen: string[] = [], key = String(CAMPAIGN_LEVELS.indexOf(level('tangled-web')) + 1).padStart(3, '0');
    const g = createWorld(level('tangled-web'));
    for (const shot of CAMPAIGN_SOLUTIONS[key].gemShots!) playShot(g, shot, 1, undefined, false, undefined, (ev) => ev.forEach((e) => { if (['keyDone', 'paddle', 'gem'].includes(e.type) && !seen.includes(e.type)) seen.push(e.type); }));
    expect(seen).toEqual(['keyDone', 'paddle', 'gem']);
  });
  it('Arachnophobia: each key opens the vault on the other side, and only that one', () => {
    const L = level('arachnophobia'), w = createWorld(L);
    const cells = w.grid.flatMap((row) => row.map((x, c) => ({ x, c })));
    const keys = cells.flatMap(({ x, c }) => (x?.t === 'block' && x.key ? [{ c, ch: x.key }] : []));
    expect(keys.map((k) => k.c).sort((a, b) => a - b)).toEqual([0, 14]);
    for (const k of keys) {
      const doors = cells.flatMap(({ x, c }) => (x?.t === 'door' && x.ch === k.ch ? [c] : []));
      expect(doors).toEqual(k.c === 0 ? [12, 13] : [1, 2]);
    }
    expect(keys[0].ch).not.toBe(keys[1].ch);
  });
});
