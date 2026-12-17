// Chapter 10, Old Friends (REQ-072, DES-039, DEC-045): early pieces come back beside later ones.
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { fire, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, cellX, cellY, isBreakable, type Ball, type Block, type GameEvent, type Level, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { mechanicsOf } from '../../tools/report';
import { UP } from '../sim/helpers';

const CH10 = CAMPAIGN_LEVELS.slice(90, 100);
const level = (id: string): Level => CAMPAIGN_LEVELS.find((l) => l.id === id)!;

/** The chapter (1-based) where each mechanic first appears. */
function firstChapter(): Map<string, number> {
  const first = new Map<string, number>();
  CAMPAIGN_LEVELS.slice(0, 90).forEach((l, i) => mechanicsOf(l).forEach((m) => { if (!first.has(m)) first.set(m, Math.ceil((i + 1) / 10)); }));
  return first;
}

function flying(id: string): World { const w = createWorld(level(id)); fire(w, UP); step(w); w.balls = [makeBall(w, 1e9)]; return w; }
function put(w: World, col: number, r: number, vx: number, vy: number): Ball {
  const b: Ball = { ...makeBall(w, 0), state: 'flying', x: cellX(col) + CELL / 2, y: cellY(r) + CELL / 2, vx: vx * BALL_SPEED, vy: vy * BALL_SPEED };
  w.balls.push(b);
  return b;
}
function pass(w: World, seconds: number): GameEvent[] { const all: GameEvent[] = []; for (let i = 0; i < seconds * 240; i++) all.push(...step(w)); return all; }

describe('chapter 10 mechanisms (REQ-072, DES-039)', () => {
  it('is complete, with no new mechanic', () => {
    expect(CH10).toHaveLength(10);
    const first = firstChapter();
    for (const l of CH10) for (const m of mechanicsOf(l)) expect(first.has(m), `${l.name}: ${m}`).toBe(true);
    for (const l of CH10) expect(l.intro, l.name).toBeFalsy();
  });
  it('every level pairs a piece from chapters 1-3 with one from chapters 5-9', () => {
    const first = firstChapter();
    for (const l of CH10) {
      const chs = mechanicsOf(l).filter((m) => !m.startsWith('madness:') && m !== 'steel').map((m) => first.get(m)!);
      expect(chs.some((c) => c <= 3), `${l.name}: an old piece`).toBe(true);
      expect(chs.some((c) => c >= 5), `${l.name}: a later piece`).toBe(true);
    }
  });
  it('Myriad, Magnet, and Moonlight madness each come back twice', () => {
    for (const k of ['myriad', 'magnet', 'moonlight']) {
      expect(CH10.filter((l) => mechanicsOf(l).includes(`madness:${k}`)).length, k).toBeGreaterThanOrEqual(2);
    }
  });
  // Old Treasure's vault (CHG-102): sealed steel with a narrow chamber at its right, reached only by the portal.
  const vault = (w: World) => {
    const gr = w.grid.findIndex((row) => row.some((c) => c?.t === 'block' && c.kind === 'gem'));
    const gc = w.grid[gr].findIndex((c) => c?.t === 'block' && c.kind === 'gem');
    return { gr, gc, gem: w.grid[gr][gc] as Block, wall: gc + 2, chamber: gc + 3 };
  };
  it('Old Treasure: the gem is sealed in steel, and every block sits at or below the vault floor', () => {
    const w = createWorld(level('old-treasure'));
    const { gr, gc } = vault(w);
    const steel = (r: number, c: number) => w.grid[r][c]?.t === 'block' && (w.grid[r][c] as Block).kind === 'steel';
    for (let r = gr - 1; r <= gr + 1; r++) for (const c of [gc - 2, gc + 2]) expect(steel(r, c), `wall ${r},${c}`).toBe(true);
    for (let c = gc - 2; c <= gc + 2; c++) expect(steel(gr - 2, c) && steel(gr + 2, c), `floor and roof ${c}`).toBe(true);
    const floorTop = gr - 2;
    w.grid.forEach((row, r) => row.forEach((c) => { if (isBreakable(c)) expect(r, `a block at row ${r}`).toBeLessThanOrEqual(floorTop); }));
  });
  it('Old Treasure: a charged ball in the chamber shoves the vault wall up and opens it', () => {
    const w = flying('old-treasure');
    const { gr, wall, chamber } = vault(w);
    const b = put(w, chamber, gr - 1, -0.95, 0.3);
    b.charged = true;
    const ev = pass(w, 1);
    expect(ev.some((e) => e.type === 'push' && e.c === wall)).toBe(true);
    expect(w.grid[gr - 1][wall]).toBeNull();
  });
  it('Old Treasure: Meteor balls in the chamber melt the vault wall', () => {
    const w = flying('old-treasure');
    const { gr, chamber } = vault(w);
    for (let i = 0; i < 3; i++) {
      const b = put(w, chamber, gr - 1, -0.95, 0.3 * (i - 1));
      b.mad = ['meteor'];
      b.y += i * 7;
    }
    const ev = pass(w, 15);
    expect(ev.some((e) => e.type === 'melt')).toBe(true);
  });
});
