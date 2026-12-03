// Fire spreads to spiders and webs (REQ-054, REQ-044).
import { describe, expect, it } from 'vitest';
import type { Contact } from '../../src/sim/physics';
import { Rules, gameHandler } from '../../src/sim/rules';
import { step } from '../../src/sim/sim';
import {
  BURN_STEPS, CELL, CELL_INSET, SPIDER_BURN_STEPS, SPIDER_R, cellY,
  type Ball, type GameEvent, type Spider, type World,
} from '../../src/sim/types';
import { createWorld, makeBall, newId } from '../../src/sim/world';
import { lvl, X } from './helpers';

/** A row of 9-HP blocks in columns 0–9 at row 10, in flight with a ball parked in the launcher. */
function field(): World {
  const w = createWorld(lvl(['9 9 9 9 9 9 9 9 9 9'], { lowestRow: 10, volley: 1 }));
  w.phase = 'flying';
  w.balls.push(makeBall(w, 1e9)); // keeps the shot running
  return w;
}

function crawler(w: World, col: number, burn = 0): Spider {
  const s: Spider = {
    id: newId(w), type: 'standard', col, x: X(col), y: cellY(11) + CELL + CELL_INSET - SPIDER_R, state: 'crawling',
    webHp: 8, capture: 4, webId: null, lane: 11, dir: 1, hp: 3, curl: 0, burn,
  };
  w.spiders.push(s);
  return s;
}

const magmaBall = (w: World): Ball => ({ ...makeBall(w, 0), state: 'flying', mad: ['magma'] });

function hitSpider(w: World, s: Spider, ball: Ball): GameEvent[] {
  const ev: GameEvent[] = [];
  const h = gameHandler(w, new Rules(w, ev), ev, []);
  const k: Contact = { id: s.id, nx: 0, ny: 1, depth: 1, r: -1, c: -1, cell: null, wall: null, spider: s };
  h.solid('spider', k, ball, true);
  return ev;
}

const burning = (w: World, r: number, c: number) => (w.grid[r][c] as { burn: number }).burn > 0;

describe('burning spiders (REQ-054)', () => {
  it('a Magma ball takes 1 HP, curls the spider up, and sets it on fire', () => {
    const w = field();
    const s = crawler(w, 2);
    const ev = hitSpider(w, s, magmaBall(w));
    expect(s.hp).toBe(2);
    expect(s.curl).toBeGreaterThan(0);
    expect(s.burn).toBe(SPIDER_BURN_STEPS);
    expect(ev).toContainEqual({ type: 'spiderIgnite', id: s.id });
  });
  it('a fire ball sets it on fire too; a plain ball does not', () => {
    const w = field();
    const a = crawler(w, 2), b = crawler(w, 6);
    hitSpider(w, a, { ...makeBall(w, 0), state: 'flying', mutation: 'fire' });
    hitSpider(w, b, { ...makeBall(w, 0), state: 'flying' });
    expect(a.burn).toBeGreaterThan(0);
    expect(b.burn).toBe(0);
  });
  it('a burning spider sets each block it crawls across on fire', () => {
    const w = field();
    crawler(w, 2, SPIDER_BURN_STEPS);
    // Standard crawl: 72 u/s, so three cells take 2 s.
    for (let i = 0; i < 2 * 240; i++) step(w);
    expect([2, 3, 4].every((c) => burning(w, 10, c))).toBe(true);
    expect(burning(w, 10, 7)).toBe(false);
  });
  it('stops burning after 4 s and no longer ignites blocks', () => {
    const w = field();
    const s = crawler(w, 0, SPIDER_BURN_STEPS);
    for (let i = 0; i < SPIDER_BURN_STEPS; i++) step(w);
    expect(s.burn).toBe(0);
    const at = Math.floor(s.x / CELL);
    for (let i = 0; i < 2 * 240; i++) step(w);
    const now = Math.floor(s.x / CELL);
    expect(now).toBeGreaterThan(at);
    expect(burning(w, 10, now)).toBe(false);
  });
});

describe('burning webs (REQ-044)', () => {
  function webWorld(): { w: World; webId: number } {
    const w = field();
    const webId = newId(w), spiderId = newId(w);
    w.grid[10][12] = { t: 'block', id: newId(w), kind: 'web', hp: 6, maxHp: 6, hidesSpinner: false, webId, frozen: 0, burn: 0 };
    w.webs.push({ id: webId, hp: 6, maxHp: 6, capture: 0, balls: [], spiderId });
    return { w, webId };
  }
  it('a Magma ball sets a web block burning, and it loses web HP each second', () => {
    const { w, webId } = webWorld();
    const ev: GameEvent[] = [];
    const h = gameHandler(w, new Rules(w, ev), ev, []);
    const cell = w.grid[10][12]!;
    const k: Contact = { id: cell.id, nx: 0, ny: 1, depth: 1, r: 10, c: 12, cell, wall: null, spider: null };
    h.solid('block', k, magmaBall(w), true);
    const web = w.webs.find((x) => x.id === webId)!;
    expect(web.hp).toBe(5); // the hit itself
    expect(burning(w, 10, 12)).toBe(true);
    for (let i = 0; i < BURN_STEPS; i++) step(w);
    expect(web.hp).toBe(2); // 3 more from the fire
  });
});
