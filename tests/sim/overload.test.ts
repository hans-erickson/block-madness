import { describe, expect, it } from 'vitest';
import { hashWorld } from '../../src/sim/hash';
import { Rules, gameHandler, portalCharges } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, OVERLOAD_PASSES, type GameEvent, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { X, lvl } from './helpers';

/** Column 1: portal at row 15, portal at row 3, bumper at row 1 — a vertical ball loops forever. */
function loopLevel(volley = 2) {
  const rows: string[] = [];
  for (let r = 16; r >= 1; r--) {
    if (r === 15 || r === 3) rows.push('. Pa');
    else if (r === 1) rows.push('. O');
    else if (r === 8) rows.push('. . . . . . 9');
    else rows.push('.');
  }
  return lvl(rows, { lowestRow: 1, volley });
}

/** Fire one ball and drop it between the bumper and the lower portal, moving up. */
function startLoop(volley = 2): { w: World; ev: GameEvent[] } {
  const w = createWorld(loopLevel(volley));
  w.launcherX = X(10);
  fire(w, { x: 0.0001, y: -1 });
  const ev: GameEvent[] = [];
  while (!w.balls.some((b) => b.state === 'flying')) ev.push(...step(w));
  const b = w.balls.find((x) => x.state === 'flying')!;
  Object.assign(b, { x: X(1), y: 960 - 2 * CELL - CELL / 2 + 0, vx: 0, vy: -BALL_SPEED, contacts: [] });
  // Park the rest of the volley so only one ball loops.
  for (const o of w.balls) if (o !== b) o.state = 'returned';
  return { w, ev };
}

function runUntil(w: World, ev: GameEvent[], done: (e: GameEvent[]) => boolean, max = 60000) {
  for (let i = 0; i < max && !done(ev); i++) ev.push(...step(w));
}

describe('portal charge and Overload (REQ-052)', () => {
  it('charges from the 3rd pass, speeds the ball, and overloads on the 12th', () => {
    const { w, ev } = startLoop(2);
    const ball = w.balls.find((b) => b.state === 'flying')!;
    runUntil(w, ev, (e) => e.some((x) => x.type === 'overload'));
    const charges = ev.filter((e) => e.type === 'portalCharge') as Extract<GameEvent, { type: 'portalCharge' }>[];
    expect(charges.map((c) => c.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const ov = ev.find((e) => e.type === 'overload') as Extract<GameEvent, { type: 'overload' }>;
    expect(ov).toBeDefined();
    expect(ov.n).toBe(16); // 8 × the starting volley of 2
    const bonus = w.balls.filter((b) => b.extra && b.state === 'flying');
    expect(bonus.length).toBeGreaterThanOrEqual(15); // one may already have returned
    expect(ball.passes).toBe(0);
    expect(ball.boost).toBe(1);
  });

  it('two passes look normal; the boost rises with each charged pass', () => {
    const { w, ev } = startLoop();
    const ball = w.balls.find((b) => b.state === 'flying')!;
    const boosts: number[] = [];
    let passes = 0;
    for (let i = 0; i < 60000 && passes < 6; i++) {
      ev.push(...step(w));
      if (ball.passes !== passes) { passes = ball.passes; boosts.push(ball.boost); }
    }
    expect(boosts.slice(0, 2)).toEqual([1, 1]);
    for (let i = 2; i < boosts.length; i++) expect(boosts[i]).toBeGreaterThan(boosts[i - 1]);
    expect(portalCharges(w).get('a')).toBe(4);
  });

  it('touching a block resets the count', () => {
    const w = createWorld(loopLevel());
    const ev: GameEvent[] = [];
    const h = gameHandler(w, new Rules(w, ev), ev, []);
    const ball = makeBall(w, 0);
    Object.assign(ball, { passes: 7, boost: 1.2, lastPair: 'a', state: 'flying' });
    h.solid('block', { id: 1, nx: 0, ny: 1, depth: 1, r: 8, c: 6, cell: w.grid[8][6], wall: null, spider: null }, ball, true);
    expect(ball.passes).toBe(0);
    expect(ball.boost).toBe(1);
  });

  it('a portal loop that only bounces off steel still charges and overloads (snapshot 20261206-194701-wormholes)', () => {
    // A portal sealed above a steel shelf, its twin just below the same shelf: a vertical ball goes
    // portal → steel → portal → steel forever unless steel contacts keep the pass count.
    const rows: string[] = [];
    for (let r = 16; r >= 1; r--) {
      if (r === 13) rows.push('. . . . . Pa');
      else if (r === 11) rows.push('# # # # # # # #');
      else if (r === 9) rows.push('. Pa');
      else if (r === 4) rows.push('. . . . . . . . . . . 9');
      else rows.push('.');
    }
    const w = createWorld(lvl(rows, { lowestRow: 1, volley: 2 }));
    w.launcherX = X(10);
    fire(w, { x: 0.0001, y: -1 });
    const ev: GameEvent[] = [];
    while (!w.balls.some((b) => b.state === 'flying')) ev.push(...step(w));
    const b = w.balls.find((x) => x.state === 'flying')!;
    for (const o of w.balls) if (o !== b) o.state = 'returned';
    Object.assign(b, { x: X(1), y: 960 - 10 * CELL - CELL / 2, vx: 0, vy: -BALL_SPEED, contacts: [] });
    runUntil(w, ev, (e) => e.some((x) => x.type === 'overload'), 240 * 30);
    expect(ev.some((e) => e.type === 'overload')).toBe(true);
  });

  it('is deterministic', () => {
    const a = startLoop(), b = startLoop();
    runUntil(a.w, a.ev, (e) => e.some((x) => x.type === 'overload'));
    runUntil(b.w, b.ev, (e) => e.some((x) => x.type === 'overload'));
    for (let i = 0; i < 400; i++) { step(a.w); step(b.w); }
    expect(hashWorld(a.w)).toBe(hashWorld(b.w));
  });

  it('needs OVERLOAD_PASSES consecutive passes', () => expect(OVERLOAD_PASSES).toBe(12));
});

describe('Overloaded portals vanish (REQ-052)', () => {
  it('both portals of the pair are gone after the overload, and the loop ends', () => {
    const { w, ev } = startLoop(2);
    runUntil(w, ev, () => false, 240 * 8);
    expect(ev.filter((e) => e.type === 'overload')).toHaveLength(1);
    expect(w.grid.flat().some((c) => c && c.t === 'portal')).toBe(false);
    const ov = ev.find((e) => e.type === 'overload') as Extract<GameEvent, { type: 'overload' }>;
    expect([ov.r, ov.r2].sort((a, b) => a - b)).toEqual([3, 15]);
    expect(portalCharges(w).size).toBe(0);
  });
});
