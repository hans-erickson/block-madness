import { parseLevel } from '../../src/sim/level';
import { describe, expect, it } from 'vitest';
import { Rules } from '../../src/sim/rules';
import { fire, runShot, step } from '../../src/sim/sim';
import { BALL_R, BALL_SPEED, COMBO_WINDOW_STEPS, MADNESS_CAP, type GameEvent, type MadnessKind, type World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { X, lvl } from './helpers';

function breakAt(w: World, r: number, c: number) {
  const rules = new Rules(w, []);
  rules.damage(r, c, 99, 'ball');
  rules.drain();
}

describe('madness meter (REQ-023)', () => {
  it('does not fill from slow breaks', () => {
    const w = createWorld(lvl(['1 1 1 1 1 1 9']));
    for (let c = 0; c < 6; c++) { w.time += COMBO_WINDOW_STEPS + 1; breakAt(w, 4, c); }
    expect(w.meters[0].value).toBe(0);
  });
  it('fills faster for longer combos', () => {
    const fill = (n: number) => {
      const w = createWorld(lvl(['1 1 1 1 1 1 9']));
      for (let c = 0; c < n; c++) { w.time += 10; breakAt(w, 4, c); }
      return w.meters[0].value;
    };
    expect(fill(3)).toBe(2); // half-points (DEC-015)
    expect(fill(5)).toBe(2 * (1 + 2 + 3));
    expect(fill(5)).toBeGreaterThan(fill(3));
  });
});

describe('madness volley (REQ-024)', () => {
  it('a full meter splits each ball on its first block hit; volley size unchanged', () => {
    const w = createWorld(lvl(['9 9 9 9 9 9 9'], { volley: 10, lowestRow: 6 }));
    Object.assign(w.meters[0], { value: w.meters[0].cap, ready: true });
    w.launcherX = X(3);
    const ev = fire(w, { x: 0.2, y: -1 });
    expect(ev.some((e) => e.type === 'madness')).toBe(true);
    expect(w.meters[0].value).toBe(0);
    let splits = 0, maxBalls = 0;
    while (w.phase === 'flying') {
      for (const e of step(w)) if (e.type === 'split') splits++;
      maxBalls = Math.max(maxBalls, w.balls.length);
    }
    expect(splits).toBe(10); // every ball split exactly once
    expect(maxBalls).toBeGreaterThan(10);
    expect(w.madness).toEqual([]);
    fire(w, { x: 0.2, y: -1 });
    expect(w.balls.length).toBe(10);
  });
  it('split balls do not split again', () => {
    const w = createWorld(lvl(['9 9 9 9 9 9 9', '. . . . . . .', '9 . . . . . 9'], { volley: 1, lowestRow: 4 }));
    w.meters[0].ready = true;
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    let splits = 0;
    while (w.phase === 'flying') for (const e of step(w)) if (e.type === 'split') splits++;
    expect(splits).toBe(1);
  });
});

describe('madness types (REQ-024, DES-011)', () => {
  const ready = (w: World, kind: MadnessKind) => Object.assign(w.meters[0], { type: kind, ready: true });
  /** Fill the meters with one more combo break (the combo is already at 2). */
  const topUp = (w: World, ev: GameEvent[], col: number) => {
    w.combo = { len: 2, lastBreak: w.time };
    w.grid[4][col] = { t: 'block', id: 900 + col, kind: 'std', hp: 1, maxHp: 1, hidesSpinner: false, webId: null, frozen: 0, burn: 0 };
    const rules = new Rules(w, ev);
    rules.damage(4, col, 1, 'ball');
    rules.drain();
  };
  it('Myriad madness goes through every type in order, the meter showing the coming type (REQ-047)', () => {
    const w = createWorld(lvl(['1 1 1 1 1 1 1 1 1 1 1 1 1 1 9'], { madness: 'myriad', volley: 1, lowestRow: 10 }));
    const kinds: string[] = [];
    for (let i = 0; i < 7; i++) {
      const m = w.meters[0];
      const before = m.type;
      m.value = m.cap - 2;
      const ev: GameEvent[] = [];
      topUp(w, ev, i);
      const e = ev.find((x) => x.type === 'madnessReady');
      kinds.push(e && e.type === 'madnessReady' ? e.kind : '?');
      expect(kinds[i]).toBe(before);
      if (m.ready) { w.launcherX = X(14); fire(w, { x: 0.0001, y: -1 }); runShot(w); }
      else w.mutual.held = false; // mutual was granted at once; free it for the next round
    }
    expect(kinds).toEqual(['mitosis', 'mirror', 'mega', 'meteor', 'magma', 'mutual', 'mitosis']);
  });
  it('capacities differ per type: Meteor needs at least twice as many breaks as Mitosis (REQ-046)', () => {
    expect(MADNESS_CAP.meteor).toBeGreaterThanOrEqual(2 * MADNESS_CAP.mitosis);
    const breaksToFill = (kind: MadnessKind) => {
      const w = createWorld(lvl(['1 1 1 1 1 1 1 1 1 1 1 1 1 1 1', '1 1 1 1 1 1 1 1 1 1 1 1 1 1 1', '1 1 1 1 1 1 1 1 1 1 1 1 1 1 1'], { madness: kind }));
      let n = 0;
      for (let r = 4; r <= 6 && !w.meters[0].ready && !w.mutual.held; r++)
        for (let c = 0; c < 15 && !w.meters[0].ready && !w.mutual.held; c++) { w.time += 1; breakAt(w, r, c); n++; }
      return n;
    };
    // A long combo fills at 2·(len − 2) half-points per break, so twice the capacity needs ~1.4× the breaks;
    // REQ-046's "twice as many" is stated for equal-length combos of 3.
    expect(breaksToFill('meteor')).toBeGreaterThan(breaksToFill('mitosis'));
    const combos3 = (cap: number) => Math.ceil(cap / 2);
    expect(combos3(MADNESS_CAP.meteor)).toBeGreaterThanOrEqual(2 * combos3(MADNESS_CAP.mitosis));
  });
  it('a level can size its meters, on Myriad for every type in turn (REQ-046)', () => {
    const cap = (madness: string, meter?: number) => createWorld(lvl(['9'], { madness, ...(meter ? { meter } : {}) })).meters[0].cap;
    expect(cap('meteor')).toBe(MADNESS_CAP.meteor);
    expect(cap('meteor', 0.5)).toBe(MADNESS_CAP.meteor / 2);
    const w = createWorld(lvl(['9'], { madness: 'myriad', meter: 0.5, volley: 1, lowestRow: 10 }));
    w.meters[0].ready = true;
    fire(w, { x: 0.0001, y: -1 });
    expect(w.meters[0]).toMatchObject({ type: 'mirror', cap: MADNESS_CAP.mirror / 2 });
    expect(parseLevel({ id: 't', name: 't', seed: 1, volley: 1, stars: { three: 1, two: 2 }, lowestRow: 8, meter: 0, rows: ['9 . . . . . . . . . . . . . .'] }).errors[0].path).toBe('meter');
  });
  it('fills at half rate while a madness volley is in flight (REQ-046)', () => {
    const w = createWorld(lvl(['1 1 1 1 1 1 9'], { volley: 1, lowestRow: 10 }));
    w.madness = ['mega'];
    for (let c = 0; c < 5; c++) { w.time += 10; breakAt(w, 10, c); }
    expect(w.meters[0].value).toBe(1 + 2 + 3);
  });
  it('multi-madness: two meters; both full combine, one full applies alone (REQ-048)', () => {
    const L = lvl(['9 9 9 9 9 9 9'], { volley: 2, lowestRow: 10, madness: ['mega', 'meteor'] });
    const w = createWorld(L);
    expect(w.meters.map((m) => m.type)).toEqual(['mega', 'meteor']);
    for (let c = 0; c < 4; c++) { w.time += 10; breakAt(w, 10, c); }
    expect(w.meters[0].value).toBeGreaterThan(0);
    expect(w.meters[1].value).toBe(w.meters[0].value);
    Object.assign(w.meters[0], { value: w.meters[0].cap, ready: true });
    Object.assign(w.meters[1], { value: w.meters[1].cap, ready: true });
    w.launcherX = X(7);
    const ev = fire(w, { x: 0.0001, y: -1 });
    expect(ev).toContainEqual({ type: 'madness', kinds: ['mega', 'meteor'] });
    expect(w.balls.every((b) => b.r === 2 * BALL_R)).toBe(true);
    expect(w.meters.every((m) => m.value === 0 && !m.ready)).toBe(true);
    runShot(w);
    const w2 = createWorld(L);
    Object.assign(w2.meters[1], { value: w2.meters[1].cap, ready: true });
    w2.meters[0].value = 10;
    w2.launcherX = X(7);
    fire(w2, { x: 0.0001, y: -1 });
    expect(w2.madness).toEqual(['meteor']);
    expect(w2.meters[0].value).toBe(10);
  });
  it('mirror twins can split when Mirror and Mitosis combine', () => {
    const w = createWorld(lvl(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9'], { volley: 2, lowestRow: 10, madness: ['mirror', 'mitosis'] }));
    for (const m of w.meters) m.ready = true;
    w.launcherX = X(7);
    fire(w, { x: 0.3, y: -1 });
    let splits = 0;
    while (w.phase === 'flying') for (const e of step(w)) if (e.type === 'split') splits++;
    expect(splits).toBe(4);
  });
  it('mirror fires each ball along the aim and its mirror image; the volley is unchanged', () => {
    const w = createWorld(lvl(['9 9 9 9 9 9 9'], { volley: 5, lowestRow: 10 }));
    ready(w, 'mirror');
    w.launcherX = X(7);
    const ev = fire(w, { x: 0.6, y: -0.8 });
    expect(ev).toContainEqual({ type: 'madness', kinds: ['mirror'] });
    expect(w.balls).toHaveLength(10);
    expect(w.balls.filter((b) => b.vx > 0)).toHaveLength(5);
    expect(w.balls.filter((b) => b.vx < 0)).toHaveLength(5);
    for (const b of w.balls.filter((b) => b.vx < 0)) expect(b.vx).toBeCloseTo(-0.6 * BALL_SPEED, 6);
    // The twins are marked so they can be drawn in their own color (DES-013).
    expect(w.balls.filter((b) => b.twin).every((b) => b.vx < 0)).toBe(true);
    expect(w.balls.filter((b) => b.twin)).toHaveLength(5);
    runShot(w);
    fire(w, { x: 0.6, y: -0.8 });
    expect(w.balls).toHaveLength(5);
  });
  it('mega balls are twice the size and deal 2 damage per hit', () => {
    const w = createWorld(lvl(['. . . . . . . 5'], { volley: 1, lowestRow: 10 }));
    ready(w, 'mega');
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    expect(w.balls[0].r).toBe(2 * BALL_R);
    let hp: number | null = null;
    while (w.phase === 'flying' && hp === null) {
      for (const e of step(w)) if (e.type === 'hit') hp = (w.grid[10][7] as { hp: number }).hp;
    }
    expect(hp).toBe(3);
  });
  it('pierce balls pass through blocks during their first second, damaging each once', () => {
    // A column of three 9s straight above the launcher, reached well within 1 s.
    const w = createWorld(lvl(['. . . . . . . 9', '. . . . . . . 9', '. . . . . . . 9'], { volley: 1, lowestRow: 15 }));
    ready(w, 'meteor');
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    let hits = 0;
    for (let i = 0; i < 165; i++) for (const e of step(w)) if (e.type === 'hit') hits++; // up to just below the ceiling
    expect(hits).toBe(3);
    expect([15, 16, 17].map((r) => (w.grid[r][7] as { hp: number }).hp)).toEqual([8, 8, 8]);
    expect(w.balls[0].vy).toBeLessThan(0); // still travelling up
  });
  it('pierce ends after the first second: later contacts bounce', () => {
    const w = createWorld(lvl(['. . . . . . . 9'], { volley: 1, lowestRow: 15 }));
    ready(w, 'meteor');
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    step(w);
    w.balls[0].meteor = 0; // as if it had been flying for over a second
    let hit = false;
    for (let i = 0; i < 400 && !hit; i++) hit = step(w).some((e) => e.type === 'hit');
    expect(hit).toBe(true);
    expect(w.balls[0].vy).toBeGreaterThan(0); // bounced back down
    expect((w.grid[15][7] as { hp: number }).hp).toBe(8);
  });
});

