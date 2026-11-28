import { describe, expect, it } from 'vitest';
import { fire, runShot, step } from '../../src/sim/sim';
import { SPIDER_HANG_Y } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { hit, hpAt, lvl, X } from './helpers';

const spiderLevel = (opts: Record<string, unknown> = {}) =>
  lvl(['. . . . . . .', '. . . . . . .', '9 9 . . . 9 9', '9 9 . . . 9 9'], {
    lowestRow: 3, volley: 3, spiders: [{ atShot: 1, col: 0, webHp: 5, capture: 2, span: 1 }], ...opts,
  });

describe('spiders (REQ-017)', () => {
  it('is visible before the aim and only descends once the volley is fired', () => {
    const w = createWorld(spiderLevel());
    expect(w.spiders).toHaveLength(1);
    expect(w.spiders[0]).toMatchObject({ state: 'hanging', y: SPIDER_HANG_Y });
    step(w); // aiming: no-op
    expect(w.spiders[0].y).toBe(SPIDER_HANG_Y);
    w.launcherX = X(6);
    fire(w, { x: -0.0001, y: -1 });
    step(w);
    expect(w.spiders[0].state).toBe('descending');
    expect(w.spiders[0].y).toBeGreaterThan(SPIDER_HANG_Y);
  });
  it('appears on its scheduled shot', () => {
    const w = createWorld(spiderLevel({ spiders: [{ atShot: 2, col: 0 }] }));
    expect(w.spiders).toHaveLength(0);
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.spiders).toHaveLength(1);
  });
  it('is knocked down by a ball before it arrives', () => {
    const w = createWorld(lvl(['. . . 9 . . 9'], { lowestRow: 1, volley: 1, spiders: [{ atShot: 1, col: 3 }] }));
    w.launcherX = X(0);
    // Aim from the left so the ball meets the descending spider (~y 150 after 0.45 s) above its target.
    fire(w, { x: 144, y: -859 });
    const ev = runShot(w);
    expect(ev.some((e) => e.type === 'spiderFall')).toBe(true);
    expect(ev.some((e) => e.type === 'web')).toBe(false);
    expect(w.spiders).toHaveLength(0);
  });
});

describe('webs (REQ-018, REQ-019)', () => {
  const tall = (span: 1 | 2) =>
    lvl(['9 9 . . . 9 9', '9 9 . . . 9 9', '. . . . . . .', '. . . . . . .'], {
      lowestRow: 8, volley: 3, spiders: [{ atShot: 1, col: 0, webHp: 5, capture: 2, span }],
    });
  /** Fire up the right-hand column (away from the spider) until the web forms. */
  function webbed(span: 1 | 2 = 1) {
    const w = createWorld(tall(span));
    for (let i = 0; i < 8 && w.webs.length === 0; i++) {
      w.launcherX = X(6);
      fire(w, { x: -0.0001, y: -1 });
      runShot(w);
    }
    expect(w.phase).toBe('aiming');
    expect(w.webs).toHaveLength(1);
    return w;
  }
  const webbedCells = (w: ReturnType<typeof webbed>) =>
    w.grid.flatMap((row, r) => row.map((c, k) => (c && c.t === 'block' && c.webId !== null ? [r, k] : null))).filter(Boolean) as [number, number][];

  it('webs the topmost block in its column (span 1) and the neighbour (span 2)', () => {
    const one = webbedCells(webbed(1));
    expect(one).toHaveLength(1);
    expect(one[0][1]).toBe(0);
    const two = webbedCells(webbed(2));
    expect(two.map(([, c]) => c)).toEqual([0, 1]);
    expect(two[0][0]).toBe(two[1][0]);
  });
  it('a webbed block takes no damage; the web loses 1 HP per hit', () => {
    const w = webbed();
    const [[r, c]] = webbedCells(w);
    const before = hpAt(w, r, c);
    hit(w, r, c, 7);
    expect(hpAt(w, r, c)).toBe(before);
    expect(w.webs[0].hp).toBe(4);
  });
  it('captures up to its limit, shrinking the next volley', () => {
    const w = webbed();
    const [[r]] = webbedCells(w);
    // Clear the blocks below the web in column 0 so balls reach it.
    for (let rr = 0; rr < r; rr++) w.grid[rr][0] = null;
    w.launcherX = X(0);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(ev.filter((e) => e.type === 'capture').length).toBe(2);
    expect(w.captured).toBe(2);
    expect(w.webs[0].hp).toBe(2); // 3 hits
    fire(w, { x: 0.0001, y: -1 });
    expect(w.balls.length).toBe(1);
  });
  it('breaking the web frees the block and balls and kills the spider', () => {
    const w = webbed();
    const [[r, c]] = webbedCells(w);
    w.webs[0].held = 2;
    w.captured = 2;
    for (let i = 0; i < 5; i++) hit(w, r, c);
    expect(w.webs).toHaveLength(0);
    expect(w.spiders).toHaveLength(0);
    expect(w.captured).toBe(0);
    const before = hpAt(w, r, c)!;
    hit(w, r, c);
    expect(hpAt(w, r, c)).toBe(before - 1);
  });
  it('a webbed block reaching the bottom row fails the attempt', () => {
    const w = webbed();
    const [[wr]] = webbedCells(w);
    for (let r = 0; r < wr; r++) w.grid[r] = w.grid[r].map(() => null); // webbed row is now the lowest
    let n = 0;
    while (w.phase === 'aiming' && n++ < 25) {
      w.launcherX = X(3);
      fire(w, { x: 0.0001, y: -1 });
      runShot(w);
    }
    expect(w.phase).toBe('failed');
    expect(w.grid[0].some((c) => c && c.t === 'block' && c.webId !== null)).toBe(true);
  });
});
