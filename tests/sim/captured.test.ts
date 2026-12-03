// A captured ball keeps its properties until it is released (REQ-018, REQ-019, REQ-024, DEC-022).
import { describe, expect, it } from 'vitest';
import { fire, runShot, step } from '../../src/sim/sim';
import { BALL_R, CELL, cellY, type MadnessKind, type World } from '../../src/sim/types';
import { createWorld, newId } from '../../src/sim/world';
import { hit, hpAt, lvl, X } from './helpers';

/** A 20-HP block at (15, 2) and a web (8 HP, captures 4) at (10, 7), straight above the launcher. */
function world(madness: MadnessKind): World {
  const w = createWorld(lvl(['. . 20', '.', '.', '.', '.', '. . . . . . . 9'], { lowestRow: 10, volley: 1, madness }));
  const webId = newId(w), spiderId = newId(w);
  w.grid[10][7] = { t: 'block', id: newId(w), kind: 'web', hp: 8, maxHp: 8, hidesSpinner: false, webId, frozen: 0, burn: 0 };
  w.webs.push({ id: webId, hp: 8, maxHp: 8, capture: 4, balls: [], spiderId });
  w.spiders.push({ id: spiderId, type: 'standard', col: 7, x: X(7), y: cellY(10) + CELL / 2, state: 'webbing', webHp: 8, capture: 4, webId, lane: 11, dir: 1, hp: 3, curl: 0, burn: 0 });
  w.launcherX = X(7);
  Object.assign(w.meters[0], { ready: true });
  return w;
}

/** Capture the madness volley, then break the web in a plain shot; returns the released ball. */
function captureThenRelease(w: World) {
  fire(w, { x: 0.0001, y: -1 });
  runShot(w); // captured; rows advance, so the web is now at row 9 and the block at row 14
  expect(w.webs[0].balls).toHaveLength(1);
  expect(w.madness).toEqual([]);
  fire(w, { x: -0.3, y: -1 }); // a plain shot (the meter was spent)
  expect(w.madness).toEqual([]);
  w.balls = [];
  for (let i = 0; i < 20 && w.webs.length; i++) hit(w, 9, 7);
  const freed = w.balls.filter((b) => b.state === 'flying');
  expect(freed).toHaveLength(1);
  return freed[0];
}

/** Send the ball straight up into the block at (14, 2) and step until it hits. */
function hitBlock(w: World, b: World['balls'][number]): void {
  Object.assign(b, { x: X(2), y: cellY(14) + CELL * 2.5, vx: 0, vy: -1500, contacts: [] });
  w.balls = [b];
  for (let i = 0; i < 200 && hpAt(w, 14, 2) === 20; i++) step(w);
}

describe('captured balls keep their properties', () => {
  it('a Mega ball is still big and deals 2 damage after release in a plain shot', () => {
    const w = world('mega');
    const b = captureThenRelease(w);
    expect(b.r).toBe(2 * BALL_R);
    expect(b.mad).toEqual(['mega']);
    expect(b.extra).toBe(false);
    hitBlock(w, b);
    expect(hpAt(w, 14, 2)).toBe(18);
  });
  it('a Magma ball still sets blocks on fire after release', () => {
    const w = world('magma');
    const b = captureThenRelease(w);
    expect(b.mad).toEqual(['magma']);
    hitBlock(w, b);
    expect(hpAt(w, 14, 2)).toBe(19);
    expect((w.grid[14][2] as { burn: number }).burn).toBeGreaterThan(0);
  });
  it('a Meteor ball keeps the rest of its pass-through time while held', () => {
    const w = world('meteor');
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    const held = w.webs[0].balls[0];
    expect(held.meteor).toBeGreaterThan(0);
    const left = held.meteor;
    fire(w, { x: -0.3, y: -1 });
    for (let i = 0; i < 300; i++) step(w); // time passes while it is held
    expect(held.meteor).toBe(left);
  });
  it('balls of a later plain shot get no madness', () => {
    const w = world('mega');
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    fire(w, { x: -0.3, y: -1 });
    step(w); step(w);
    for (const b of w.balls) {
      expect(b.mad).toEqual([]);
      expect(b.r).toBe(BALL_R);
    }
  });
});
