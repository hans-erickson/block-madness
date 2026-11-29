import { describe, expect, it } from 'vitest';
import { Rules } from '../../src/sim/rules';
import { fire, runShot, step } from '../../src/sim/sim';
import { BALL_R, BALL_SPEED, COMBO_WINDOW_STEPS, METER_MAX, type GameEvent, type World } from '../../src/sim/types';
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
    expect(w.meter.value).toBe(0);
  });
  it('fills faster for longer combos', () => {
    const fill = (n: number) => {
      const w = createWorld(lvl(['1 1 1 1 1 1 9']));
      for (let c = 0; c < n; c++) { w.time += 10; breakAt(w, 4, c); }
      return w.meter.value;
    };
    expect(fill(3)).toBe(1);
    expect(fill(5)).toBe(1 + 2 + 3);
    expect(fill(5)).toBeGreaterThan(fill(3));
  });
});

describe('madness volley (REQ-024)', () => {
  it('a full meter splits each ball on its first block hit; volley size unchanged', () => {
    const w = createWorld(lvl(['9 9 9 9 9 9 9'], { volley: 10, lowestRow: 6 }));
    w.meter.value = METER_MAX;
    w.madnessReady = true;
    w.launcherX = X(3);
    const ev = fire(w, { x: 0.2, y: -1 });
    expect(ev.some((e) => e.type === 'madness')).toBe(true);
    expect(w.meter.value).toBe(0);
    let splits = 0, maxBalls = 0;
    while (w.phase === 'flying') {
      for (const e of step(w)) if (e.type === 'split') splits++;
      maxBalls = Math.max(maxBalls, w.balls.length);
    }
    expect(splits).toBe(10); // every ball split exactly once
    expect(maxBalls).toBeGreaterThan(10);
    expect(w.madness).toBeNull();
    fire(w, { x: 0.2, y: -1 });
    expect(w.balls.length).toBe(10);
  });
  it('split balls do not split again', () => {
    const w = createWorld(lvl(['9 9 9 9 9 9 9', '. . . . . . .', '9 . . . . . 9'], { volley: 1, lowestRow: 4 }));
    w.madnessReady = true;
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    let splits = 0;
    while (w.phase === 'flying') for (const e of step(w)) if (e.type === 'split') splits++;
    expect(splits).toBe(1);
  });
});

describe('madness types (REQ-024, DES-011)', () => {
  const ready = (w: World, kind: World['madnessType']) => { w.madnessReady = true; w.madnessType = kind; };
  it('fixes the type when the meter fills; cycle goes through every type in order', () => {
    const w = createWorld(lvl(['1 1 1 1 1 1 1 1 1 1 1 1 1 1 9'], { madness: 'cycle' }));
    const kinds: string[] = [];
    for (let i = 0; i < 6; i++) {
      w.madnessReady = false;
      w.meter.value = METER_MAX - 1;
      w.meter.comboLen = 2;
      w.meter.lastBreak = w.time;
      const ev: GameEvent[] = [];
      const rules = new Rules(w, ev);
      w.grid[4][i] = { t: 'block', id: 900 + i, kind: 'std', hp: 1, maxHp: 1, hidesSpinner: false, webId: null, frozen: 0, burn: 0 };
      rules.damage(4, i, 1, 'ball');
      rules.drain();
      const e = ev.find((x) => x.type === 'madnessReady');
      kinds.push(e && e.type === 'madnessReady' ? e.kind : '?');
      w.madnessVolleys += 1;
    }
    expect(kinds).toEqual(['split', 'mirror', 'mega', 'pierce', 'inferno', 'split']);
  });
  it('mirror fires each ball along the aim and its mirror image; the volley is unchanged', () => {
    const w = createWorld(lvl(['9 9 9 9 9 9 9'], { volley: 5, lowestRow: 10 }));
    ready(w, 'mirror');
    w.launcherX = X(7);
    const ev = fire(w, { x: 0.6, y: -0.8 });
    expect(ev).toContainEqual({ type: 'madness', kind: 'mirror' });
    expect(w.balls).toHaveLength(10);
    expect(w.balls.filter((b) => b.vx > 0)).toHaveLength(5);
    expect(w.balls.filter((b) => b.vx < 0)).toHaveLength(5);
    for (const b of w.balls.filter((b) => b.vx < 0)) expect(b.vx).toBeCloseTo(-0.6 * BALL_SPEED, 6);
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
    ready(w, 'pierce');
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
    ready(w, 'pierce');
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    step(w);
    w.balls[0].fireAt = w.time - 241; // as if it had been flying for over a second
    let hit = false;
    for (let i = 0; i < 400 && !hit; i++) hit = step(w).some((e) => e.type === 'hit');
    expect(hit).toBe(true);
    expect(w.balls[0].vy).toBeGreaterThan(0); // bounced back down
    expect((w.grid[15][7] as { hp: number }).hp).toBe(8);
  });
});

