import { describe, expect, it } from 'vitest';
import { Rules } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import { COMBO_WINDOW_STEPS, METER_MAX, type World } from '../../src/sim/types';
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
    expect(w.madness).toBe(false);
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
