import { describe, expect, it } from 'vitest';
import { fire, runShot, step } from '../../src/sim/sim';
import { CELL, SPIDER_CURL_STEPS, SPIDER_HANG_Y, type GameEvent, type World } from '../../src/sim/types';
import { Rules, gameHandler } from '../../src/sim/rules';
import { createWorld, makeBall } from '../../src/sim/world';
import { hit, lvl, X } from './helpers';

const spiderLevel = (opts: Record<string, unknown> = {}) =>
  lvl(['. . . . . . .', '. . . . . . .', '9 9 . . . 9 9', '9 9 . . . 9 9'], {
    lowestRow: 3, volley: 3, spiders: [{ atShot: 1, col: 0, webHp: 8 }], ...opts,
  });

/** One row of blocks in columns 0–4 at row 10, a spider over column 2. */
/** A full row of blocks at row 10, a spider over column 2. */
const full = (opts: Record<string, unknown> = {}) =>
  lvl(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9'], { lowestRow: 10, volley: 3, spiders: [{ atShot: 1, col: 2, webHp: 8 }], ...opts });
const platform = (opts: Record<string, unknown> = {}) =>
  lvl(['9 9 9 9 9'], { lowestRow: 10, volley: 3, spiders: [{ atShot: 1, col: 2, webHp: 8 }], ...opts });

/** Keep the shot "in flight" without real balls, so spiders move for exactly `n` steps. */
function fly(w: World, n: number, until?: () => boolean): void {
  if (w.phase === 'aiming') {
    w.phase = 'flying';
    for (const s of w.spiders) if (s.state === 'hanging') s.state = 'descending';
  }
  w.balls = [{ ...w.balls[0], id: -99, state: 'queued', fireAt: 1e9 } as World['balls'][number]];
  for (let i = 0; i < n && !until?.(); i++) step(w);
}
const land = (w: World) => (w.balls = [], (w.phase = 'aiming'));
const col = (w: World) => Math.floor(w.spiders[0].x / CELL);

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
  it('two in the same column hang one below the other', () => {
    const w = createWorld(full({ spiders: [{ atShot: 1, col: 2 }, { atShot: 1, col: 2 }, { atShot: 1, col: 5 }] }));
    expect(w.spiders.map((s) => s.y)).toEqual([SPIDER_HANG_Y, SPIDER_HANG_Y + 36, SPIDER_HANG_Y]);
  });
  it('appears on its scheduled shot', () => {
    const w = createWorld(spiderLevel({ spiders: [{ atShot: 2, col: 0 }] }));
    expect(w.spiders).toHaveLength(0);
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.spiders).toHaveLength(1);
  });
  it('a 1-HP spider is knocked down by a ball before it arrives', () => {
    const w = createWorld(lvl(['. . . 9 . . 9'], { lowestRow: 1, volley: 1, spiders: [{ atShot: 1, col: 3 }] }));
    w.spiders[0].hp = 1;
    w.launcherX = X(0);
    // Aim from the left so the ball meets the descending spider (~y 150 after 0.45 s) above its target.
    fire(w, { x: 144, y: -859 });
    const ev = runShot(w);
    expect(ev.some((e) => e.type === 'spiderFall' && e.pays)).toBe(true); // mad money (REQ-116)
    expect(ev.some((e) => e.type === 'web')).toBe(false);
    expect(w.spiders).toHaveLength(0);
  });
  it('crawls back and forth between the side walls over a full row, making no web', () => {
    const w = createWorld(full());
    fly(w, 2000, () => w.spiders[0].state === 'crawling');
    expect(w.spiders[0]).toMatchObject({ state: 'crawling', lane: 11 });
    const seen = new Set<number>();
    for (let i = 0; i < 12000; i++) { fly(w, 1); seen.add(col(w)); }
    expect(w.spiders[0].state).toBe('crawling');
    expect(seen.size).toBe(15);
    expect(w.webs).toHaveLength(0);
  });
  it('settles at the first edge of its blocks', () => {
    const w = createWorld(platform()); // blocks in columns 0–4; it heads right
    fly(w, 2000, () => w.spiders[0].state === 'crawling');
    fly(w, 6000, () => w.webs.length > 0);
    expect(w.grid[10][5]).toMatchObject({ kind: 'web' });
  });
  it('slides along the top to the nearest column with blocks when its own column is empty', () => {
    const w = createWorld(platform({ spiders: [{ atShot: 1, col: 10 }] }));
    fly(w, 2000, () => w.spiders[0].state === 'crawling');
    expect(w.spiders[0]).toMatchObject({ state: 'crawling', col: 4, lane: 11 });
  });
  it('leaves only when the playfield is empty', () => {
    const w = createWorld(platform());
    for (let c = 0; c < 5; c++) w.grid[10][c] = null;
    fly(w, 5);
    expect(w.spiders[0].state).toBe('leaving');
  });
  it('takes 3 hits, curling up after each and ignoring hits while curled', () => {
    const w = createWorld(platform());
    fly(w, 2000, () => w.spiders[0].state === 'crawling');
    const s = w.spiders[0];
    const ev: GameEvent[] = [];
    const h = gameHandler(w, new Rules(w, ev), ev, []);
    const ball = makeBall(w, 0);
    const poke = () => h.solid('spider', { id: s.id, nx: 0, ny: 1, depth: 1, r: 0, c: 0, cell: null, wall: null, spider: s }, ball, true);
    poke();
    expect(s).toMatchObject({ hp: 2, curl: SPIDER_CURL_STEPS });
    poke(); // curled: no damage
    expect(s.hp).toBe(2);
    const x = s.x;
    fly(w, 100);
    expect(s.x).toBe(x); // curled spiders don't move
    fly(w, SPIDER_CURL_STEPS);
    poke();
    expect(s.hp).toBe(1);
    fly(w, SPIDER_CURL_STEPS + 1);
    poke();
    expect(w.spiders).toHaveLength(0);
    expect(ev.filter((e) => e.type === 'spiderHit')).toHaveLength(2);
    expect(ev.filter((e) => e.type === 'spiderFall')).toHaveLength(1);
  });
  it('moves down with the blocks when rows advance', () => {
    const w = createWorld(full());
    fly(w, 2000, () => w.spiders[0].state === 'crawling');
    land(w);
    const y = w.spiders[0].y;
    w.launcherX = X(10);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.spiders[0]).toMatchObject({ state: 'crawling', lane: 10 });
    expect(w.spiders[0].y).toBeGreaterThan(y + CELL - 1);
  });
  it('a crawling spider can be shot', () => {
    // A gap in columns 5–7 lets balls up past the blocks; they come down onto the crawling spider.
    const L = lvl(['9 9 9 9 9 . . . 9 9 9 9 9 9 9'], { lowestRow: 10, volley: 1, spiders: [{ atShot: 1, col: 2 }] });
    let killed = false;
    for (let k = 1; k <= 30 && !killed; k++) {
      const w = createWorld(L);
      w.spiders[0].hp = 1;
      fly(w, 2000, () => w.spiders[0].state === 'crawling');
      land(w);
      w.launcherX = X(6);
      fire(w, { x: -0.02 * k, y: -1 });
      killed = runShot(w).some((e) => e.type === 'spiderFall');
    }
    expect(killed).toBe(true);
  });
});

describe('spider types (REQ-017)', () => {
  it('sets HP, speed, web HP, and capture limit by type', () => {
    const L = lvl(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9'], { lowestRow: 10, volley: 1, spiders: [
      { atShot: 1, col: 2, webHp: 8, type: 'small' }, { atShot: 1, col: 7, webHp: 8 }, { atShot: 1, col: 12, webHp: 8, type: 'large' }] });
    const w = createWorld(L);
    expect(w.spiders.map((s) => [s.type, s.hp, s.webHp, s.capture])).toEqual([
      ['small', 2, 4, 2], ['standard', 3, 8, 4], ['large', 5, 12, 8]]);
    fly(w, 4000, () => w.spiders.every((s) => s.state === 'crawling'));
    const x0 = w.spiders.map((s) => s.x);
    fly(w, 24, () => false);
    const dx = w.spiders.map((s, i) => Math.abs(s.x - x0[i]));
    expect(dx[0] / dx[1]).toBeCloseTo(1.5, 5);
    expect(dx[2] / dx[1]).toBeCloseTo(0.75, 5);
  });
  it('a small web has at least 3 HP', () => {
    const w = createWorld(lvl(['9 9 9'], { lowestRow: 10, volley: 1, spiders: [{ atShot: 1, col: 1, webHp: 2, type: 'small' }] }));
    expect(w.spiders[0].webHp).toBe(3);
  });
});

describe('web blocks (REQ-018, REQ-019)', () => {
  /** Spider crawling on the platform settles into the hole left by breaking the block under it. */
  function webbed(opts: Record<string, unknown> = {}) {
    const w = createWorld(platform(opts));
    fly(w, 2000, () => w.spiders[0].state === 'crawling');
    const c = col(w);
    hit(w, 10, c, 99);
    fly(w, 2000, () => w.webs.length > 0);
    land(w);
    expect(w.webs).toHaveLength(1);
    return { w, c };
  }

  it('settles into a hole that opens under it and becomes a web block there', () => {
    const { w, c } = webbed();
    const cell = w.grid[10][c];
    expect(cell).toMatchObject({ t: 'block', kind: 'web' });
    expect(w.spiders[0]).toMatchObject({ state: 'webbing', col: c });
  });
  it('walks to a hole elsewhere on its blocks', () => {
    const w = createWorld(full());
    fly(w, 2000, () => w.spiders[0].state === 'crawling');
    hit(w, 10, 0, 99);
    fly(w, 30000, () => w.webs.length > 0);
    expect(w.grid[10][0]).toMatchObject({ kind: 'web' });
  });
  it('captures balls up to its limit, shrinking the next volley', () => {
    const { w, c } = webbed({ volley: 5 });
    w.launcherX = X(c);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(ev.filter((e) => e.type === 'capture').length).toBe(4); // a standard spider's limit
    expect(w.captured).toBe(4);
    expect(w.webs[0].hp).toBe(3); // 5 hits
    fire(w, { x: 0.0001, y: -1 });
    expect(w.balls.length).toBe(1);
  });
  it("a small spider's web holds 2 and reflects the third", () => {
    const { w, c } = webbed({ spiders: [{ atShot: 1, col: 2, webHp: 12, type: 'small' }] });
    w.launcherX = X(c);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(ev.filter((e) => e.type === 'capture').length).toBe(2);
    expect(w.webs[0].hp).toBe(3); // 6 web HP, 3 hits
  });
  it('breaking it removes the spider and sends the captured balls flying', () => {
    const { w, c } = webbed();
    w.webs[0].balls = Array.from({ length: 2 }, () => makeBall(w, 0));
    w.captured = 2;
    w.webs[0].hp = 1;
    const ev = hit(w, 10, c);
    expect(ev).toContainEqual({ type: 'release', webId: expect.any(Number), n: 2 });
    expect(w.grid[10][c]).toBeNull();
    expect(w.webs).toHaveLength(0);
    expect(w.spiders).toHaveLength(0);
    expect(ev.some((e) => e.type === 'spiderFall')).toBe(true); // it falls off its broken web (REQ-019)
    expect(ev.some((e) => e.type === 'spiderFall' && e.pays)).toBe(false); // too late for mad money (REQ-116)
    expect(w.captured).toBe(0);
    const freed = w.balls.filter((b) => b.state === 'flying');
    expect(freed).toHaveLength(2);
    for (const b of freed) expect(Math.hypot(b.x - X(c), b.y - (9 * CELL + CELL / 2))).toBeLessThan(1);
  });
  it('releases its balls evenly spread around the circle (REQ-019)', () => {
    const { w, c } = webbed();
    w.webs[0].balls = Array.from({ length: 4 }, () => makeBall(w, 0));
    w.captured = 4;
    w.webs[0].hp = 1;
    const ev = hit(w, 10, c);
    expect(ev).toContainEqual(expect.objectContaining({ type: 'webBreak', r: 10, c, held: 4 }));
    const freed = w.balls.filter((b) => b.state === 'flying');
    expect(freed).toHaveLength(4);
    const ang = freed.map((b) => Math.atan2(b.vy, b.vx)).sort((a, b) => a - b);
    for (let i = 0; i < 4; i++) {
      const gap = ((ang[(i + 1) % 4] - ang[i] + 2 * Math.PI) % (2 * Math.PI)) * 180 / Math.PI;
      expect(Math.abs(gap - 90)).toBeLessThan(11); // the shallow-angle guard may nudge a ball by up to 5°
    }
  });
  it('released balls join the shot in progress', () => {
    const { w, c } = webbed({ volley: 1 });
    w.webs[0].balls = Array.from({ length: 2 }, () => makeBall(w, 0));
    w.captured = 2;
    w.webs[0].hp = 1;
    w.launcherX = X(c);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(ev.some((e) => e.type === 'release')).toBe(true);
    expect(ev.filter((e) => e.type === 'return').length).toBe(3);
    expect(w.volley - w.captured).toBe(1);
  });
  it('a web block reaching the bottom row fails the attempt', () => {
    const { w } = webbed();
    for (let c = 0; c < 5; c++) if (w.grid[10][c]?.t === 'block' && (w.grid[10][c] as { kind: string }).kind !== 'web') w.grid[10][c] = null;
    let n = 0;
    while (w.phase === 'aiming' && n++ < 25) {
      w.launcherX = X(12);
      fire(w, { x: 0.0001, y: -1 });
      runShot(w);
    }
    expect(w.phase).toBe('failed');
    expect(w.grid[0].some((c) => c && c.t === 'block' && c.kind === 'web')).toBe(true);
  });
});
