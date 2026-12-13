// Chapter 7, Push and Heat (REQ-072, DES-039): each level's push blocks, magnets, doorways, and doors do what its idea says.
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS, CAMPAIGN_SOLUTIONS } from '../../src/levels/campaign';
import { playShot } from '../../src/sim/replay';
import { toggleChannel } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, cellX, cellY, type Ball, type GameEvent, type Level, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { UP, X } from '../sim/helpers';

const level = (id: string): Level => CAMPAIGN_LEVELS.find((l) => l.id === id)!;
const rowOf = (y: number) => Math.round((cellY(0) - y) / CELL);

/** A shot in flight with its own balls parked; `put` adds balls where a test wants them. */
function flying(id: string): World { const w = createWorld(level(id)); fire(w, UP); step(w); w.balls = [makeBall(w, 1e9)]; return w; }
function put(w: World, col: number, row: number, vx: number, vy: number, more: Partial<Ball> = {}): Ball {
  const b: Ball = { ...makeBall(w, 0), state: 'flying', x: cellX(col) + CELL / 2, y: cellY(row) + CELL / 2, vx: vx * BALL_SPEED, vy: vy * BALL_SPEED, ...more };
  w.balls.push(b);
  return b;
}
function pass(w: World, seconds: number): GameEvent[] { const all: GameEvent[] = []; for (let i = 0; i < seconds * 240; i++) all.push(...step(w)); return all; }

describe('chapter 7 mechanisms (REQ-072, DES-039)', () => {
  it('Put a Cork in It: charged balls shove the steel cork up out of the neck; plain balls do not', () => {
    const w = flying('put-a-cork-in-it');
    const steelAt = (r: number) => { const x = w.grid[r][3]; return x?.t === 'block' && x.kind === 'steel'; };
    expect(steelAt(16)).toBe(true);
    put(w, 3, 14, 0, -1); pass(w, 0.3);
    expect(steelAt(16)).toBe(true);
    for (const r of [17, 18]) { put(w, 3, 14, 0, -1, { charged: true }); pass(w, 0.3); expect(steelAt(r)).toBe(true); expect(steelAt(16)).toBe(false); }
  });
  it('Opposites Attract: a − ball reaches the + magnet\'s pocket on a path where a + ball is pushed away', () => {
    const inPocket = (pole: 1 | -1) => {
      const w = flying('opposites-attract'); let n = 0;
      for (const dx of [-60, -40, -20, 20, 40, 60]) { const b = put(w, 4, 13, 0, -1, { pole }); b.x += dx; let was = false; for (let i = 0; i < 60; i++) { step(w); if (Math.abs(b.x - X(4)) < 40 && b.y < cellY(15)) was = true; } if (was) n++; }
      return n;
    };
    expect(inPocket(-1)).toBeGreaterThan(inPocket(1));
  });
  it('Two to Tango: each key opens the far vault, and the middle waits for both', () => {
    const w = createWorld(level('two-to-tango'));
    const open = (c: number) => { const d = w.grid[16][c]; return d?.t === 'door' && d.open; };
    toggleChannel(w, '1', []);
    expect([open(0), open(7), open(14)]).toEqual([false, false, true]);
    toggleChannel(w, '2', []);
    expect([open(0), open(7), open(14)]).toEqual([true, true, true]);
    const keys = w.grid.flatMap((row) => row.flatMap((x, c) => (x?.t === 'block' && x.key ? [[x.key, c]] : [])));
    expect(Object.fromEntries(keys)).toEqual({ 1: 1, 2: 13 });
  });
  it('Members Only: the left doorway lets + balls through and stops the rest', () => {
    for (const [pole, through] of [[1, true], [-1, false], [undefined, false]] as const) {
      const w = flying('members-only'), b = put(w, 1, 14, 0, -1, pole ? { pole } : {});
      let top = Infinity; for (let i = 0; i < 60; i++) { step(w); top = Math.min(top, b.y); }
      expect(top < cellY(16) + CELL * 0.7, String(pole)).toBe(through);
    }
  });
  it('Strong Arm: the switch lifts the gate clear of the side rooms, and the next hit lets it fall back', () => {
    const w = flying('strong-arm'), y = () => rowOf(w.walls[0].y!);
    const start = y();
    toggleChannel(w, '1', []); pass(w, 2);
    expect(y()).toBe(start + 3);
    toggleChannel(w, '1', []); pass(w, 3);
    expect(y()).toBe(start);
  });
  it('Pressure Cooker: a ball in the pipe overloads the portals, and the burst breaks into the sealed vault', () => {
    const w = flying('pressure-cooker'), vault = () => w.grid.slice(16, 19).flat().reduce((n, x) => n + (x?.t === 'block' && x.kind !== 'steel' ? x.hp : 0), 0);
    const before = vault();
    put(w, 7, 12, 0.02, -1);
    const ev = pass(w, 5);
    expect(ev.filter((e) => e.type === 'overload')).toHaveLength(1);
    expect(w.grid.flat().some((x) => x?.t === 'portal')).toBe(false);
    expect(vault()).toBeLessThan(before);
  });
  it('Crossed Wires: the switch swaps which doorway pulls + balls', () => {
    const w = createWorld(level('crossed-wires'));
    const poles = () => w.grid.flat().flatMap((x) => (x?.t === 'well' && x.pole ? [x.pole] : []));
    expect(poles()).toEqual([-1, 1]);
    toggleChannel(w, '1', []);
    expect(poles()).toEqual([1, -1]);
  });
  it('Polar Vault: the gate stays up until the keys are broken, and the gem solution goes keys, then −, then gem', () => {
    const w = flying('polar-vault');
    pass(w, 2);
    expect(rowOf(w.walls[0].y!)).toBe(13);
    toggleChannel(w, '1', []); pass(w, 7);
    expect(w.walls.length === 0 || rowOf(w.walls[0].y!) < 5).toBe(true);
    const n = String(CAMPAIGN_LEVELS.indexOf(level('polar-vault')) + 1).padStart(3, '0'), g = createWorld(level('polar-vault')), seen: string[] = [];
    for (const s of CAMPAIGN_SOLUTIONS[n].gemShots!) playShot(g, s, 1, undefined, false, undefined, (ev) => ev.forEach((e) => {
      const k = e.type === 'polarize' ? (e.pole === -1 ? 'minus' : '') : ['keyDone', 'gem'].includes(e.type) ? e.type : '';
      if (k && !seen.includes(k)) seen.push(k);
    }));
    expect(seen).toEqual(['keyDone', 'minus', 'gem']);
  });
});
