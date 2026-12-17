// Chapter 10, Old Friends (REQ-072, DES-039, DEC-045): early pieces come back beside later ones.
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { fire, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, cellX, cellY, type Ball, type GameEvent, type Level, type World } from '../../src/sim/types';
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
  it('Old Treasure: with the turnstile gone, a ball sent up the shaft turns at the corner into the gem', () => {
    const w = flying('old-treasure');
    const rotor = w.grid.findIndex((row) => row[9]?.t === 'block' && row[9].kind === 'rotor');
    expect(rotor).toBeGreaterThan(0);
    w.grid[rotor][9] = null;
    const gemRow = w.grid.findIndex((row) => row[7]?.t === 'block' && row[7].kind === 'gem');
    const gem = w.grid[gemRow][7] as Extract<NonNullable<World['grid'][number][number]>, { t: 'block' }>;
    const hp = gem.hp;
    put(w, 9, rotor, 0, -1);
    pass(w, 1);
    expect(gem.hp).toBeLessThan(hp);
  });
});
